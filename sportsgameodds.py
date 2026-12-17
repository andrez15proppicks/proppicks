"""Render SportsGameOdds reference lines inside the NBA analytics site.

The key stays in the build environment. Do not publish an API response, quote
JSON, provider IDs, account details, or a downloadable provider data feed.
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import math
import os
import re
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo

BASE = "https://api.sportsgameodds.com/v2"
ET = ZoneInfo("America/New_York")
MAX_EVENTS = 15
MAX_MONTHLY_OBJECTS = 2500
MAX_DAILY_OBJECTS = 80
RESERVE = 100
CACHE = Path(".nba-cache/sgo-view")
STATS = {
    "points": ("PTS", "Points", ("PTS",)),
    "rebounds": ("REB", "Rebounds", ("REB",)),
    "assists": ("AST", "Assists", ("AST",)),
    "threePointersMade": ("FG3M", "3-pointers", ("FG3M",)),
    "points+rebounds+assists": ("PRA", "Points + rebounds + assists", ("PTS", "REB", "AST")),
    "points+rebounds": ("PR", "Points + rebounds", ("PTS", "REB")),
    "points+assists": ("PA", "Points + assists", ("PTS", "AST")),
    "rebounds+assists": ("RA", "Rebounds + assists", ("REB", "AST")),
    "blocks": ("BLK", "Blocks", ("BLK",)),
    "steals": ("STL", "Steals", ("STL",)),
    "turnovers": ("TOV", "Turnovers", ("TOV",)),
}
TEAM_ALIASES = {"GS":"GSW","NY":"NYK","SA":"SAS","NO":"NOP","WSH":"WAS","UTAH":"UTA","PHO":"PHX","BRK":"BKN"}

class FeedError(Exception):
    """An intentionally sanitized error appropriate for build logs and the UI."""

def utc_now():
    return dt.datetime.now(dt.timezone.utc)

def iso(t):
    return t.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

def parse_time(t):
    try:
        value = dt.datetime.fromisoformat(str(t).replace("Z", "+00:00"))
        return value.astimezone(dt.timezone.utc) if value.tzinfo else None
    except (ValueError, TypeError):
        return None

def number(v):
    if isinstance(v, bool):
        return None
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (ValueError, TypeError):
        return None

def norm(v):
    s = unicodedata.normalize("NFKD", str(v or "")).encode("ascii", "ignore").decode().lower()
    return " ".join(x for x in re.sub(r"[^a-z0-9 ]", " ", s).split() if x not in ("jr", "sr", "ii", "iii", "iv"))

def esc(v):
    return html.escape(str(v if v is not None else "—"), quote=True)

def get(key, path, params=None):
    url = BASE + path + ("?" + urlencode(params) if params else "")
    req = Request(url, headers={"x-api-key":key,"Accept":"application/json","User-Agent":"AndrezPicks reference dashboard"})
    try:
        with urlopen(req, timeout=35) as r:
            payload = r.read(30_000_001)
    except HTTPError as exc:
        raise FeedError({
            401: "API authentication failed",
            403: "Endpoint blocked by subscription permissions",
            429: "Provider rate or usage limit reached",
        }.get(exc.code, f"Provider HTTP {exc.code}")) from None
    except (URLError, TimeoutError, OSError):
        raise FeedError("Connection unavailable") from None
    if len(payload) > 30_000_000:
        raise FeedError("Provider response exceeded the bounded response size")
    try:
        value = json.loads(payload)
    except (ValueError, UnicodeError):
        raise FeedError("Provider returned invalid JSON") from None
    if not isinstance(value, dict) or value.get("success") is not True:
        raise FeedError("Provider did not report a successful response")
    return value

def available_budget(response, local_used=0):
    """Fail closed if usage cannot be verified; never print the account response."""
    try:
        d = response["data"]
        if d.get("isActive") is False:
            raise FeedError("API account is inactive")
        limits = d["rateLimits"]
        month = limits["per-month"]
        used = number(month.get("current-entities", month.get("currentIntervalEntities")))
        max_entities = month.get("max-entities", month.get("maxEntitiesPerInterval"))
        maximum = MAX_MONTHLY_OBJECTS if max_entities == "unlimited" else number(max_entities)
        if used is None or maximum is None or used < 0 or maximum < 0:
            raise ValueError
        remaining = min(maximum, MAX_MONTHLY_OBJECTS) - used - RESERVE
        daily = limits.get("per-day") or {}
        reported = number(daily.get("current-entities", daily.get("currentIntervalEntities")))
        day_remaining = MAX_DAILY_OBJECTS - max(local_used, reported or 0)
        return max(0, min(MAX_EVENTS, int(remaining), int(day_remaining)))
    except (KeyError, TypeError, ValueError, OverflowError):
        raise FeedError("Could not verify remaining free-tier budget") from None

def retrieve(key, day, local_used=0, expected=0):
    budget = available_budget(get(key, "/account/usage"), local_used)
    if budget < 1 or (expected and budget < min(expected, MAX_EVENTS)):
        raise FeedError("Free-tier daily or monthly reserve reached; refresh paused")
    start = dt.datetime.combine(day, dt.time.min, ET)
    end = start + dt.timedelta(days=1)
    params = {"leagueID":"NBA","type":"match","oddsAvailable":"true","started":"false",
              "cancelled":"false","startsAfter":iso(start),"startsBefore":iso(end),
              "includeAltLines":"false","includeOpenCloseOdds":"true","limit":budget}
    response = get(key, "/events", params)
    data = response.get("data")
    if not isinstance(data, list) or len(data) > budget:
        raise FeedError("Unexpected event response; stopped")
    return data, bool(response.get("nextCursor")), bool(response.get("notice")), iso(utc_now())

def player_name(player):
    name = player.get("name")
    if isinstance(name, str):
        return name
    if isinstance(name, dict):
        for key in ("display", "full", "long"):
            if isinstance(name.get(key), str):
                return name[key]
    names = player.get("names") or {}
    for key in ("display", "full", "long"):
        if isinstance(names.get(key), str):
            return names[key]
    return " ".join(str(player.get(k) or "") for k in ("firstName", "lastName")).strip()

def team_code(value):
    code = str((value.get("names") or {}).get("short") or "").upper()
    return TEAM_ALIASES.get(code, code)

def historical_avg(raw_player, cols, parts, window=None, before=None):
    indexes = [cols.index(x)+3 for x in parts if x in cols]
    if len(indexes) != len(parts):
        return None
    values = []
    for log in raw_player.get("logs", []):
        if before and (not log or not isinstance(log[0], str) or log[0] >= before):
            continue
        try:
            nums = [number(log[i]) for i in indexes]
        except (IndexError, TypeError):
            continue
        if all(x is not None for x in nums):
            values.append(sum(nums))
        if window and len(values) >= window:
            break
    return sum(values)/len(values) if values else None

def extract(events, dataset, day):
    """Only available two-sided full-game player lines with a unique NBA match."""
    all_players = dataset.get("players") or {}
    by_name = {}
    for pid, player in all_players.items():
        by_name.setdefault(norm(player.get("name")), []).append((pid,player))
    cols = dataset.get("meta", {}).get("cols", [])
    output = {}
    unmatched = 0
    for event in events:
        if not isinstance(event, dict) or event.get("leagueID") != "NBA":
            continue
        status = event.get("status") or {}
        start = parse_time(status.get("startsAt"))
        if not start or start.astimezone(ET).date() != day or status.get("started") is True or status.get("cancelled") is True:
            continue
        teams = event.get("teams") or {}
        home, away = (team_code(teams.get(side) or {}) for side in ("home","away"))
        if not home or not away:
            continue
        event_players = event.get("players") or {}
        markets = event.get("odds") or {}
        if not isinstance(event_players, dict) or not isinstance(markets, dict):
            continue
        for over in markets.values():
            if not isinstance(over, dict) or over.get("periodID") != "game" or over.get("betTypeID") != "ou" or over.get("sideID") != "over":
                continue
            stat = STATS.get(over.get("statID"))
            entity = over.get("playerID") or over.get("statEntityID")
            if not stat or not entity or entity not in event_players:
                continue
            under = markets.get(over.get("opposingOddID")) or {}
            if not isinstance(under, dict) or under.get("sideID") != "under" or under.get("statEntityID") != over.get("statEntityID") or under.get("statID") != over.get("statID") or under.get("periodID") != "game" or under.get("betTypeID") != "ou":
                continue
            if any(x.get("bookOddsAvailable") is not True or x.get("started") is True or x.get("ended") is True or x.get("cancelled") is True for x in (over,under)):
                continue
            line = number(over.get("bookOverUnder"))
            if line is None or number(under.get("bookOverUnder")) != line:
                continue
            player = event_players[entity]
            if not isinstance(player, dict):
                continue
            candidates = [(pid,p) for pid,p in by_name.get(norm(player_name(player)),[]) if p.get("team") in (home,away)]
            if len(candidates) != 1:
                unmatched += 1
                continue
            pid, p = candidates[0]
            # Count only books with both sides at the exact same reference line.
            left, right = over.get("byBookmaker") or {}, under.get("byBookmaker") or {}
            if not isinstance(left, dict) or not isinstance(right, dict):
                continue
            books, stamps = 0, []
            all_timed = True
            for book in left.keys() & right.keys():
                a,b = left[book], right[book]
                if not isinstance(a,dict) or not isinstance(b,dict):
                    continue
                if all(q.get("available") is True and number(q.get("overUnder")) == line for q in (a,b)):
                    books += 1
                    times = [parse_time(q.get("lastUpdatedAt")) for q in (a,b)]
                    if all(times):
                        stamps.extend(times)
                    else:
                        all_timed = False
            # Consensus is still a provider value even if a plan omits book details.
            source_time = iso(min(stamps)) if stamps and all_timed else None
            opening = number(over.get("openBookOverUnder"))
            if opening != number(under.get("openBookOverUnder")):
                opening = None
            row = {"pid":pid,"name":p["name"],"team":p["team"],"game":away+" @ "+home,
                   "start":iso(start),"stat":stat[0],"label":stat[1],"line":line,"opening":opening,
                   "books":books if books else None,"source_time":source_time,
                   "last5":historical_avg(p,cols,stat[2],5,day.isoformat()),
                   "season":historical_avg(p,cols,stat[2],None,day.isoformat())}
            key = (str(event.get("eventID") or ""),pid,stat[0])
            if key not in output or (row["books"] or 0) > (output[key]["books"] or 0):
                output[key] = row
    return sorted(output.values(), key=lambda x:(x["start"],x["game"],x["name"],x["label"])), unmatched

def fmt(v):
    return "—" if v is None else f"{v:.1f}"

def render_rows(rows):
    def cell(v):
        return "<td>" + esc(v) + "</td>"
    out = []
    for r in rows:
        url = "index.html?player=" + quote(str(r["pid"]),safe="") + "#players"
        start = parse_time(r["start"])
        tip = start.astimezone(ET).strftime("%I:%M %p ET").lstrip("0") if start else "—"
        out.append('<tr data-player="'+esc(r["pid"])+'" data-stat="'+esc(r["stat"])+'" data-tip="'+esc(r["start"])+'"><td><b><a target="_top" href="'+esc(url)+'">'+esc(r["name"])+'</a></b><small class="muted"> '+esc(r["team"])+'</small></td>'+
                   cell(r["game"]+" · "+tip)+cell(r["label"])+
                   '<td class="num line-value">'+esc(fmt(r["line"]))+'</td>'+
                   cell(fmt(r["opening"]))+cell(fmt(r["last5"]))+cell(fmt(r["season"]))+
                   cell(r["books"])+cell(r["source_time"] or "Unknown")+'</tr>')
    return "".join(out)

def write_page(path, body, meta):
    stamp = meta.get("fetched_at") or "Not observed"
    detail = meta.get("detail") or meta.get("error") or "No reference snapshot."
    page = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NBA sportsbook reference | AndrezPicks</title><link rel="stylesheet" href="app.css"><style>
body{margin:0;padding:12px;background:transparent}.sgo-heading{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}.sgo-controls{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0}.sgo-controls input,.sgo-controls select{flex:1 1 160px}.t td:first-child,.t th:first-child{text-align:left}.t td:nth-child(2){min-width:140px}.t td:last-child{white-space:nowrap;font-size:11px;color:var(--ink2)}.line-value{font-size:17px;font-weight:750;color:var(--blue)}a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}.sgo-summary{font-size:12px;color:var(--ink2)}.sgo-table{overflow:auto;max-height:65vh}.sgo-table th{position:sticky;top:0;background:var(--s2);z-index:1}.sgo-table td{white-space:nowrap}.sgo-table tr[hidden]{display:none}
</style></head><body><section class="card" id="sgoSnapshot" data-slate='"""+esc(meta.get("slate_date") or "")+"""' data-observed='"""+esc(stamp)+"""'><div class="sgo-heading"><div><h2>NBA pregame reference lines</h2><p class="sgo-summary">SportsGameOdds · snapshot, not a live feed</p></div><span class="chip">Full game · NBA</span></div><p class="sgo-summary">Observed at: """+esc(stamp)+"""</p><p>"""+esc(detail)+"""</p><p class="small muted">Opening and consensus line values supplied by SportsGameOdds. Last-five and season averages use earlier NBA game logs from AndrezPicks. A missing field remains unknown. Quote time is the oldest available timestamp among matching two-sided books; it may be older than the snapshot. Lines can change or close after tipoff. Not PrizePicks lines.</p></section>"""
    if body:
        page += '<div class="sgo-controls"><input type="search" id="search" placeholder="Search player, team or matchup" aria-label="Search player, team or matchup"><select id="stat" aria-label="Statistic"><option value="">All statistics</option>'+''.join('<option>'+esc(v[1])+'</option>' for v in STATS.values())+'</select><span class="small muted" id="count" aria-live="polite"></span></div><div class="card sgo-table"><table class="t"><thead><tr><th>Player</th><th>Matchup / tip</th><th>Stat</th><th>Consensus line</th><th>Opening</th><th>Last 5 avg</th><th>Season avg</th><th>Matching books</th><th>Oldest quote (UTC)</th></tr></thead><tbody id="rows">'+body+'</tbody></table></div>'
        page += """<script>const search=document.getElementById('search'),stat=document.getElementById('stat'),rows=[...document.querySelectorAll('#rows tr')];function filter(){const q=search.value.toLowerCase().trim();let n=0;for(const r of rows){r.hidden=!r.textContent.toLowerCase().includes(q)||(stat.value!==''&&r.cells[2].textContent!==stat.value);if(!r.hidden)n++}document.getElementById('count').textContent=n+' displayed'}search.addEventListener('input',filter);stat.addEventListener('change',filter);filter()</script>"""
    else:
        page += '<div class="card mt"><p class="muted">No matched pregame reference lines to display for this slate.</p></div>'
    path.write_text(page+"</body></html>",encoding="utf-8")

def write_atomic(path, text):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp = path.with_suffix(path.suffix+".tmp")
    temp.write_text(text,encoding="utf-8")
    temp.replace(path)

def upcoming_tips(dataset, now):
    result = []
    for game in dataset.get("games", []):
        t = parse_time(game.get("tip_utc"))
        if t and t > now and t.astimezone(ET).date().isoformat() == dataset["meta"]["slate_date"]:
            result.append(t)
    return sorted(result)

def auto_due(dataset, source, ledger, now):
    tips = upcoming_tips(dataset, now)
    if not tips or (tips[0] - now).total_seconds() > 8 * 3600:
        return False
    if MAX_DAILY_OBJECTS - ledger.get("objects", 0) < min(len(tips), MAX_EVENTS):
        return False
    # Keep budget for the hours surrounding tip-off. Don't query from browser visits.
    minutes = 25 if (tips[0]-now).total_seconds() <= 3*3600 else 75
    last = parse_time(ledger.get("last_attempt"))
    observed = parse_time(source.get("fetched_at"))
    latest = max((t for t in (last, observed) if t), default=None)
    return latest is None or (now - latest).total_seconds() >= minutes*60

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--page", required=True)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--auto", action="store_true", help="refresh only near tip-off when budget allows")
    args = parser.parse_args()
    path = Path(args.dataset)
    dataset = json.loads(path.read_text(encoding="utf-8"))
    day = dt.date.fromisoformat(dataset["meta"]["slate_date"])
    source = {"name":"SportsGameOdds NBA player reference view","ok":False,"detail":"Waiting for a scheduled sportsbook snapshot"}
    body = ""
    cache_meta = CACHE / "meta.json"
    cache_body = CACHE / "rows.html"
    try:
        old = json.loads(cache_meta.read_text(encoding="utf-8"))
        if old.get("slate_date") == day.isoformat() and old.get("fetched_at"):
            body = cache_body.read_text(encoding="utf-8")
            source = dict(old, cached=True)
            source["detail"] = old["detail"]+" · retained snapshot; not refreshed by the stats-only run."
    except (OSError, ValueError, TypeError, KeyError):
        pass
    today = utc_now()
    ledger_path = CACHE / "daily-budget.json"
    ledger = {"day":day.isoformat(),"objects":0,"last_attempt":None}
    try:
        previous = json.loads(ledger_path.read_text(encoding="utf-8"))
        if previous.get("day") == ledger["day"] and isinstance(previous.get("objects"),int) and previous["objects"] >= 0:
            ledger = previous
    except (OSError, ValueError, TypeError):
        pass
    due = args.refresh or (args.auto and auto_due(dataset, source, ledger, today))
    if due:
        key = os.environ.get("SPORTSGAMEODDS_API_KEY","").strip()
        try:
            if not key:
                raise FeedError("Repository secret SPORTSGAMEODDS_API_KEY is missing")
            ledger["last_attempt"] = iso(today)
            write_atomic(ledger_path,json.dumps(ledger))
            events, partial, restricted, observed = retrieve(key, day, ledger["objects"], len(upcoming_tips(dataset,today)))
            ledger["objects"] += len(events)
            write_atomic(ledger_path,json.dumps(ledger))
            rows, unmatched = extract(events,dataset,day)
            body = render_rows(rows)
            detail = f"{len(rows)} matched full-game lines across {len(events)} returned NBA events for {day.isoformat()}"
            if unmatched:
                detail += f" · {unmatched} markets skipped because player matching was uncertain"
            if partial or restricted:
                detail += " · bounded or provider-limited response; coverage may be incomplete"
            if not rows:
                detail += " · no usable matched lines returned"
            source = {"name":"SportsGameOdds NBA player reference view","ok":True,"empty":not bool(rows),"fetched_at":observed,"detail":detail,"slate_date":day.isoformat(),"rows":len(rows),"events":len(events)}
            # Only the rendered user interface and non-sensitive summary are retained.
            write_atomic(cache_body,body)
            write_atomic(cache_meta,json.dumps(source))
            print(f"SportsGameOdds check: {len(events)} events, {len(rows)} matched display rows, slate {day}, observed_at {observed}",flush=True)
        except FeedError as exc:
            message = str(exc)
            source = dict(source, ok=False, error=message, detail=(source.get("detail","")+" · "+message).strip(" ·"))
            if body:
                source["cached"] = True
            print("SportsGameOdds check unavailable: "+message,flush=True)
        except Exception:
            source = dict(source,ok=False,error="Reference view build failed",detail="Reference refresh failed; no new data claimed.")
            if body:
                source["cached"] = True
            print("SportsGameOdds check unavailable: reference view build failed",flush=True)
    dataset["meta"].setdefault("sources",{})["sportsbook_display"]=source
    write_page(Path(args.page),body,source)
    write_atomic(path,json.dumps(dataset,separators=(",",":")))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

