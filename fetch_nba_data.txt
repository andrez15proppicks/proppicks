#!/usr/bin/env python3
"""
NBA Prop Lab - data builder
===========================
Builds nba_data.json for the NBA Prop Lab dashboard page.

Quick start
  1. pip install nba_api pandas requests
  2. python fetch_nba_data.py
  3. Upload the nba_data.json it writes on the dashboard's Data tab.

Run it again whenever you want fresh stats (once a day before games is plenty).

What it pulls (every source is listed, with a timestamp, inside the file):
  * Player game logs ........ NBA Stats via the nba_api package (one request for the whole season)
  * Today's games ........... NBA Stats scoreboard, falling back to NBA live scoreboard, then ESPN
  * Injury report ........... ESPN's public injury feed (unofficial, can change without notice)
  * Opponent defense ........ computed from the game logs (what each team allows per game)
  * With/without splits ..... computed from the game logs (how teammates play when a star is out)
  * Sportsbook prop lines ... OPTIONAL, The Odds API (needs a free key; these are NOT PrizePicks lines)

Optional sportsbook reference lines
  Get a free key at https://the-odds-api.com, then either
     ODDS_API_KEY=yourkey python fetch_nba_data.py          (Mac / Linux)
     set ODDS_API_KEY=yourkey && python fetch_nba_data.py   (Windows cmd)
  or paste the key between the quotes on the ODDS_API_KEY line below.
  Each game costs one credit per market (5 markets by default), so a full slate
  is roughly 40 credits. The free plan includes 500 credits a month.

Google Colab (works in a phone browser if you request the desktop site)
  cell 1:  !pip -q install nba_api pandas requests
  cell 2:  paste this whole file and run it; the JSON downloads when it finishes.
  NBA's stats servers sometimes refuse cloud addresses. If it times out on Colab,
  run it on your own computer instead.

Nothing here places bets or logs in anywhere. It only reads public data.
"""
from __future__ import annotations

import argparse
import datetime as dt
import inspect
import json
import math
import os
import re
import sys
import time
import unicodedata
from collections import defaultdict

try:
    import pandas as pd
except ImportError:  # pragma: no cover
    sys.exit("pandas is required:  pip install pandas nba_api requests")

ODDS_API_KEY = os.environ.get("ODDS_API_KEY", "")  # or paste it here: "abc123..."

# Odds API market key -> dashboard stat key
ODDS_MARKETS = {
    "player_points": "PTS",
    "player_rebounds": "REB",
    "player_assists": "AST",
    "player_threes": "FG3M",
    "player_points_rebounds_assists": "PRA",
}
# Add more (each costs one extra credit per game):
#   "player_points_rebounds": "PR", "player_points_assists": "PA", "player_rebounds_assists": "RA",
#   "player_blocks": "BLK", "player_steals": "STL", "player_turnovers": "TOV"

COLS = ["MIN", "PTS", "REB", "AST", "FG3M", "STL", "BLK", "TOV",
        "FGA", "FGM", "FTA", "FTM", "FG3A", "OREB", "DREB"]
SCHEMA = 1
ESPN_ALIASES = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "WSH": "WAS", "UTAH": "UTA", "PHO": "PHX"}


# --------------------------------------------------------------------------- helpers
def log(msg: str) -> None:
    print(msg.replace(ODDS_API_KEY, "[redacted]") if ODDS_API_KEY else msg, flush=True)


def now_utc() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def iso(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def et_tz():
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo("America/New_York")
    except Exception:  # no tz database (some Windows installs): fixed offset is fine for a slate date
        return dt.timezone(dt.timedelta(hours=-5))


def norm_name(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return " ".join(p for p in s.split() if p not in ("jr", "sr", "ii", "iii", "iv"))


def season_for(d: dt.date) -> str:
    y = d.year if d.month >= 10 else d.year - 1
    return f"{y}-{str(y + 1)[-2:]}"


def prev_season(s: str) -> str:
    y = int(s[:4]) - 1
    return f"{y}-{str(y + 1)[-2:]}"


def retry(fn, what: str, tries: int = 3, wait: float = 4.0):
    last = None
    for i in range(tries):
        try:
            return fn()
        except Exception as e:  # noqa: BLE001 - we report and retry any failure
            last = e
            log(f"  {what}: attempt {i + 1}/{tries} failed ({type(e).__name__}: {str(e)[:140]})")
            if i < tries - 1:
                time.sleep(wait * (i + 1))
    raise last  # type: ignore[misc]


def num(x):
    x = float(x)
    return int(x) if x == int(x) else round(x, 1)


def parse_min(x) -> float:
    if x is None:
        return 0.0
    if isinstance(x, (int, float)):
        return 0.0 if (isinstance(x, float) and math.isnan(x)) else float(x)
    s = str(x)
    # NBA CDN expresses playing time as ISO-8601 durations, e.g. PT25M30.00S.
    m_iso = re.fullmatch(r"PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+(?:\\.\\d+)?)S)?", s)
    if m_iso:
        return int(m_iso.group(1) or 0) * 60 + int(m_iso.group(2) or 0) + float(m_iso.group(3) or 0) / 60
    if ":" in s:
        m, sec = (s.split(":") + ["0"])[:2]
        try:
            return int(m) + int(sec) / 60
        except ValueError:
            return 0.0
    try:
        return float(s)
    except ValueError:
        return 0.0


def get_json(url: str, params=None, headers=None, timeout: int = 30):
    import requests
    h = {"User-Agent": "Mozilla/5.0 (NBA Prop Lab data builder)"}
    h.update(headers or {})
    r = requests.get(url, params=params, headers=h, timeout=timeout)
    r.raise_for_status()
    return r.json()


# --------------------------------------------------------------------------- fetchers
def fetch_logs(season: str):
    """Collect completed regular-season box scores from ESPN."""
    from concurrent.futures import ThreadPoolExecutor
    base = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
    year = int(season[:4])
    day = dt.date(year, 10, 1)
    stop = min(dt.datetime.now(et_tz()).date(), dt.date(year + 1, 4, 30))
    dates = []
    while day <= stop:
        dates.append(day)
        day += dt.timedelta(days=1)

    # Historical daily event lists are stable after the games are complete.
    # Always re-query the last three days, and never cache an incomplete slate.
    board_dir = os.path.join(".nba-cache", "scoreboards", season)
    os.makedirs(board_dir, exist_ok=True)
    cutoff = dt.datetime.now(et_tz()).date() - dt.timedelta(days=3)

    def events(d):
        path = os.path.join(board_dir, d.isoformat() + ".json")
        if d < cutoff:
            try:
                with open(path, encoding="utf-8") as f:
                    cached = json.load(f)
                if isinstance(cached, list):
                    return [(d, e) for e in cached]
            except (OSError, ValueError, TypeError):
                pass
        j = retry(lambda: get_json(base + "/scoreboard", {"dates": d.strftime("%Y%m%d"), "limit": 100}, timeout=20), str(d), tries=2)
        if not isinstance(j.get("events"), list):
            raise ValueError("Invalid ESPN scoreboard response")
        regular = [e for e in j["events"] if e.get("season", {}).get("type") == 2]
        completed = [e for e in regular if e.get("status", {}).get("type", {}).get("completed")]
        if d < cutoff and len(regular) == len(completed):
            # Only retain fields required for completed-game box-score collection.
            compact = [{"id": e["id"], "competitions": [{"competitors": e["competitions"][0]["competitors"]}]} for e in completed]
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                json.dump(compact, f, separators=(",", ":"))
            os.replace(path + ".tmp", path)
        return [(d, e) for e in completed]

    with ThreadPoolExecutor(max_workers=6) as pool:
        games = {str(e["id"]): (d, e) for batch in pool.map(events, dates) for d, e in batch}
    if not games:
        raise ValueError("ESPN returned no completed regular-season games")

    cache_dir = os.path.join('.nba-cache', season)
    os.makedirs(cache_dir, exist_ok=True)

    def box(item):
        gid, (d, event) = item
        cache_path = os.path.join(cache_dir, gid + '.json')
        try:
            with open(cache_path, encoding='utf-8') as f:
                cached = json.load(f)
            if len({r['TEAM_ABBREVIATION'] for r in cached}) == 2:
                return cached
        except (OSError, ValueError, TypeError, KeyError):
            pass
        comp = event["competitions"][0]["competitors"]
        sides = {str(c["team"]["id"]): c for c in comp}
        j = retry(lambda: get_json(base + "/summary", {"event": gid}, timeout=25), gid, tries=2)
        rows = []
        for group in j.get("boxscore", {}).get("players", []):
            team = group["team"]
            tid = str(team["id"])
            own = sides[tid]
            other = next(c for k, c in sides.items() if k != tid)
            abbr = ESPN_ALIASES.get(team["abbreviation"], team["abbreviation"])
            opp = other["team"]["abbreviation"]
            opp = ESPN_ALIASES.get(opp, opp)
            for table in group.get("statistics", []):
                labels = table.get("labels") or table.get("names") or []
                for p in table.get("athletes", []):
                    if p.get("didNotPlay") or not p.get("stats"):
                        continue
                    a = p["athlete"]
                    v = dict(zip(labels, p["stats"]))
                    if not all(k in v for k in ("MIN", "PTS", "REB", "AST", "FG", "3PT", "FT", "OREB", "DREB", "STL", "BLK", "TO")):
                        continue
                    if parse_min(v["MIN"]) <= 0:
                        continue
                    fg, fga = map(int, v["FG"].split("-"))
                    th, tha = map(int, v["3PT"].split("-"))
                    ft, fta = map(int, v["FT"].split("-"))
                    rows.append(dict(PLAYER_ID=int(a["id"]), PLAYER_NAME=a["displayName"],
                        TEAM_ABBREVIATION=abbr, TEAM_NAME=team.get("displayName", abbr),
                        GAME_ID=gid, GAME_DATE=d.isoformat(),
                        MATCHUP=abbr + (" vs. " if own["homeAway"] == "home" else " @ ") + opp,
                        MIN=parse_min(v["MIN"]), PTS=int(v["PTS"]), REB=int(v["REB"]),
                        AST=int(v["AST"]), FG3M=th, STL=int(v["STL"]), BLK=int(v["BLK"]),
                        TOV=int(v["TO"]), FGA=fga, FGM=fg, FTA=fta, FTM=ft,
                        FG3A=tha, OREB=int(v["OREB"]), DREB=int(v["DREB"])))
        if len({r["TEAM_ABBREVIATION"] for r in rows}) != 2:
            raise ValueError("Incomplete ESPN box score " + gid)
        with open(cache_path + '.tmp', 'w', encoding='utf-8') as f:
            json.dump(rows, f, separators=(',', ':'))
        os.replace(cache_path + '.tmp', cache_path)
        return rows

    log(f"  ESPN: fetching {len(games)} completed games")
    with ThreadPoolExecutor(max_workers=6) as pool:
        rows = [r for batch in pool.map(box, games.items()) for r in batch]
    log(f"  ESPN: loaded {len(rows)} player game records")
    return pd.DataFrame(rows)


def tip_from_status(day: dt.date, status: str):
    m = re.search(r"(\d{1,2}):(\d{2})\s*(am|pm)", status or "", re.I)
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), m.group(3).lower()
    h = h % 12 + (12 if ap == "pm" else 0)
    t = dt.datetime(day.year, day.month, day.day, h, mi, tzinfo=et_tz())
    return iso(t)


def fetch_schedule(day: dt.date):
    """Get the game slate without depending on stats.nba.com."""
    errors = []
    try:
        j = get_json("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
                     params={"dates": day.strftime("%Y%m%d")}, timeout=15)
        out = []
        for ev in j.get("events", []):
            comp = ev["competitions"][0]
            side = {c["homeAway"]: ESPN_ALIASES.get(c["team"]["abbreviation"], c["team"]["abbreviation"])
                    for c in comp["competitors"]}
            out.append({"id": str(ev["id"]), "away": side.get("away"), "home": side.get("home"),
                        "tip_utc": ev.get("date"),
                        "status": ev.get("status", {}).get("type", {}).get("shortDetail", "")})
        return [g for g in out if g["home"] and g["away"]], "ESPN scoreboard (unofficial)"
    except Exception as e:
        errors.append(f"ESPN scoreboard: {type(e).__name__}: {e}")
    try:
        from nba_api.live.nba.endpoints import scoreboard
        sb = scoreboard.ScoreBoard(timeout=15).get_dict()["scoreboard"]
        if sb.get("gameDate") == day.isoformat():
            out = [{"id": g["gameId"], "away": g["awayTeam"]["teamTricode"],
                    "home": g["homeTeam"]["teamTricode"],
                    "tip_utc": g.get("gameTimeUTC"), "status": g.get("gameStatusText", "")}
                   for g in sb["games"]]
            return out, "NBA CDN live scoreboard"
        errors.append("NBA live scoreboard has another date")
    except Exception as e:
        errors.append(f"NBA live scoreboard: {type(e).__name__}: {e}")
    raise RuntimeError("; ".join(errors))



def team_abbr_by_name():
    try:
        from nba_api.stats.static import teams as static_teams
        return {t["full_name"].lower(): t["abbreviation"] for t in static_teams.get_teams()}
    except Exception:  # noqa: BLE001
        return {}


def canon_status(s) -> str:
    s = (s or "").lower()
    if s.startswith("out"):
        return "OUT"
    if "doubt" in s:
        return "DOUBTFUL"
    if "quest" in s:
        return "QUESTIONABLE"
    if "day" in s:
        return "DAY-TO-DAY"
    if "prob" in s:
        return "PROBABLE"
    return s.upper() or "UNKNOWN"


def fetch_injuries():
    j = retry(lambda: get_json("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries"), "injuries")
    abbr = team_abbr_by_name()
    out = []
    for team in j.get("injuries", []):
        t = abbr.get(str(team.get("displayName", "")).lower())
        for it in team.get("injuries", []):
            a = it.get("athlete") or {}
            d = it.get("details") or {}
            out.append({"name": a.get("displayName"), "team": t, "status": it.get("status"),
                        "note": (it.get("shortComment") or "")[:240], "date": it.get("date"),
                        "return": d.get("returnDate"), "kind": d.get("type")})
    return [x for x in out if x["name"]]


def american_to_prob(p: float) -> float:
    return 100 / (p + 100) if p > 0 else -p / (-p + 100)


def fetch_odds(api_key: str, day: dt.date):
    """Consensus sportsbook player-prop lines for games on `day` (ET). Reference only."""
    base = "https://api.the-odds-api.com/v4/sports/basketball_nba"
    events = retry(lambda: get_json(f"{base}/events", {"apiKey": api_key}), "odds events")
    et = et_tz()
    keep = []
    for e in events:
        t = dt.datetime.fromisoformat(e["commence_time"].replace("Z", "+00:00")).astimezone(et)
        if t.date() == day:
            keep.append(e)
    rows = []
    for e in keep:
        j = retry(lambda: get_json(f"{base}/events/{e['id']}/odds", {
            "apiKey": api_key, "regions": "us", "markets": ",".join(ODDS_MARKETS), "oddsFormat": "american"}),
            f"odds {e.get('away_team')} @ {e.get('home_team')}")
        agg = defaultdict(lambda: defaultdict(list))  # (player, stat) -> point -> [(p_over_devig, over, under)]
        for bk in j.get("bookmakers", []):
            for m in bk.get("markets", []):
                stat = ODDS_MARKETS.get(m.get("key"))
                if not stat:
                    continue
                pairs = defaultdict(dict)
                for o in m.get("outcomes", []):
                    if o.get("description") is None or o.get("point") is None:
                        continue
                    pairs[(o["description"], o["point"])][o["name"]] = o["price"]
                for (player, point), px in pairs.items():
                    if "Over" in px and "Under" in px:
                        po, pu = american_to_prob(px["Over"]), american_to_prob(px["Under"])
                        agg[(player, stat)][point].append((po / (po + pu), px["Over"], px["Under"]))
        for (player, stat), by_point in agg.items():
            point = max(by_point, key=lambda p: (len(by_point[p]), -abs(p)))
            ent = by_point[point]
            rows.append({"player": player, "stat": stat, "line": point, "books": len(ent),
                         "p_over": round(sum(x[0] for x in ent) / len(ent), 4),
                         "over_odds": ent[0][1], "under_odds": ent[0][2],
                         "game": f"{e.get('away_team')} @ {e.get('home_team')}"})
    return rows, len(keep)


# --------------------------------------------------------------------------- compute
def prep(df):
    df = df.copy()
    df["MIN"] = df["MIN"].map(parse_min)
    for c in COLS[1:]:
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0)
    df["DATE"] = pd.to_datetime(df["GAME_DATE"]).dt.strftime("%Y-%m-%d")
    df["HOME"] = (~df["MATCHUP"].str.contains("@", regex=False)).astype(int)
    df["OPP"] = df["MATCHUP"].str.split().str[-1]
    df["GAME_ID"] = df["GAME_ID"].astype(str)
    return df[df["MIN"] > 0].reset_index(drop=True)


def log_rows(g):
    return [[d, o, int(h)] + [num(x) for x in v]
            for d, o, h, v in zip(g["DATE"], g["OPP"], g["HOME"], g[COLS].to_numpy())]


def compute_with_without(cur, players, inj_rows, slate_teams, min_games=3):
    """How each teammate's stats change in games a listed-injured player missed."""
    played = {k: set(g["PLAYER_ID"]) for k, g in cur.groupby(["GAME_ID", "TEAM_ABBREVIATION"])}
    team_games = defaultdict(list)
    for (gid, team), d in cur.groupby(["GAME_ID", "TEAM_ABBREVIATION"])["DATE"].first().items():
        team_games[team].append((d, gid))
    rows = {(pid, gid): vec for pid, gid, vec in zip(cur["PLAYER_ID"], cur["GAME_ID"], cur[COLS].to_numpy())}
    avg_min = cur.groupby("PLAYER_ID")["MIN"].mean().to_dict()
    roster = defaultdict(list)
    for pid, p in players.items():
        if avg_min.get(int(pid), 0) >= 10:
            roster[p["team"]].append(int(pid))
    out = defaultdict(list)
    for it in inj_rows:
        q, team = it.get("pid"), it.get("team")
        if q is None or team not in slate_teams or it["status"] not in ("OUT", "DOUBTFUL", "QUESTIONABLE", "DAY-TO-DAY"):
            continue
        q = int(q)
        if avg_min.get(q, 0) < 12:
            continue
        first = cur[(cur["PLAYER_ID"] == q) & (cur["TEAM_ABBREVIATION"] == team)]["DATE"].min()
        if not isinstance(first, str):
            continue
        games = sorted(g for g in team_games[team] if g[0] >= first)
        out_g = [g for d, g in games if q not in played.get((g, team), set())]
        in_g = [g for d, g in games if q in played.get((g, team), set())]
        for p in roster[team]:
            if p == q:
                continue
            o = [rows[(p, g)] for g in out_g if (p, g) in rows]
            i = [rows[(p, g)] for g in in_g if (p, g) in rows]
            if len(o) >= min_games and len(i) >= min_games:
                mean = lambda arr: [round(float(sum(col) / len(col)), 2) for col in zip(*arr)]  # noqa: E731
                out[str(p)].append({"q": it["name"], "qid": q, "n_out": len(o), "n_in": len(i),
                                    "out": mean(o), "in": mean(i)})
    return dict(out)


def build_dataset(cur_raw, prev_raw, games, injuries, odds_rows, day, season, sources, min_games=3):
    cur = prep(cur_raw)
    if cur.empty:
        raise ValueError("The game-log table is empty. Has the season started?")
    stat_cols = COLS[1:]

    # what each team allows per game (sum of opposing players' stats per game, averaged)
    tg = cur.groupby(["GAME_ID", "TEAM_ABBREVIATION", "OPP"], as_index=False)[stat_cols].sum()
    allowed = tg.groupby("OPP")[stat_cols].mean()
    gp = tg.groupby("OPP").size()
    league = tg[stat_cols].mean()
    names = cur.drop_duplicates("TEAM_ABBREVIATION").set_index("TEAM_ABBREVIATION")["TEAM_NAME"].to_dict()
    teams = {t: {"name": names.get(t, t), "gp": int(gp[t]),
                 "allowed": {c: round(float(allowed.loc[t, c]), 2) for c in stat_cols}} for t in allowed.index}

    # players, most recent game first
    players = {}
    ordered = cur.sort_values(["DATE", "GAME_ID"], ascending=[False, False])
    for pid, g in ordered.groupby("PLAYER_ID", sort=False):
        if len(g) < min_games or g["MIN"].mean() < 6:
            continue
        latest = g.iloc[0]
        players[str(int(pid))] = {"name": latest["PLAYER_NAME"], "team": latest["TEAM_ABBREVIATION"],
                                  "logs": log_rows(g)}

    # Full previous regular season for current players.
    slate_opp = {}
    for gm in games:
        slate_opp[gm["home"]], slate_opp[gm["away"]] = gm["away"], gm["home"]
    if prev_raw is not None:
        pv = prep(prev_raw).sort_values(["DATE", "GAME_ID"], ascending=[False, False])
        for pid, g in pv.groupby("PLAYER_ID"):
            p = players.get(str(int(pid)))
            if p is not None:
                p["prev"] = log_rows(g)

    # injuries matched to player ids
    by_norm = defaultdict(list)
    for pid, p in players.items():
        by_norm[norm_name(p["name"])].append(pid)
    inj_rows = []
    for it in injuries:
        cands = by_norm.get(norm_name(it["name"]), [])
        pid = next((c for c in cands if players[c]["team"] == it.get("team")), cands[0] if cands else None)
        inj_rows.append({"pid": pid, "name": it["name"], "team": players[pid]["team"] if pid else it.get("team"),
                         "status": canon_status(it["status"]), "raw": it["status"], "note": it.get("note", ""),
                         "date": it.get("date"), "return": it.get("return"), "kind": it.get("kind")})

    slate_teams = set(slate_opp)
    ww = {}
    try:
        ww = compute_with_without(cur, players, inj_rows, slate_teams)
        sources["with_without"] = {"name": "Computed from the game logs above", "ok": True,
                                   "fetched_at": iso(now_utc()), "detail": f"{len(ww)} players with usable splits"}
    except Exception as e:  # noqa: BLE001
        sources["with_without"] = {"name": "Computed from the game logs above", "ok": False,
                                   "fetched_at": iso(now_utc()), "error": f"{type(e).__name__}: {e}"}

    # attach player ids to sportsbook rows
    for r in odds_rows:
        c = by_norm.get(norm_name(r["player"]), [])
        r["pid"] = c[0] if c else None

    sources["opp_defense"] = {"name": "Computed from the game logs above (stats allowed per game)", "ok": True,
                              "fetched_at": iso(now_utc()), "detail": f"{len(teams)} teams"}
    return {
        "schema": SCHEMA,
        "meta": {"generated_at": iso(now_utc()), "slate_date": day.isoformat(), "season": season,
                 "last_game_date": cur["DATE"].max(), "cols": COLS, "sources": sources, "synthetic": False},
        "teams": teams,
        "league_allowed": {c: round(float(league[c]), 2) for c in stat_cols},
        "games": games, "players": players, "injuries": inj_rows, "with_without": ww, "odds": odds_rows,
    }


# --------------------------------------------------------------------------- main
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Build nba_data.json for the NBA Prop Lab dashboard")
    ap.add_argument("--date", help="slate date YYYY-MM-DD (default: today, US Eastern)")
    ap.add_argument("--out", default="nba_data.json")
    ap.add_argument("--skip-odds", action="store_true", help="do not call The Odds API even if a key is set")
    ap.add_argument("--reuse-odds-cache", action="store_true", help="retain today's last observed reference snapshot without querying the provider")
    ap.add_argument("--min-games", type=int, default=3, help="drop players with fewer games this season")
    args, _ = ap.parse_known_args(argv)  # parse_known_args: harmless inside notebooks

    day = dt.date.fromisoformat(args.date) if args.date else dt.datetime.now(et_tz()).date()
    season = season_for(day)
    sources: dict = {}
    log(f"Slate date {day}  |  season {season}")

    try:
        import nba_api  # noqa: F401
    except ImportError:
        log("nba_api is not installed.  Run:  pip install nba_api pandas requests")
        return 1

    def load_season_with_backup(target):
        try:
            frame = fetch_logs(target)
            if frame.empty:
                raise ValueError("Empty game logs")
            return frame, {"name": "ESPN completed-game box scores", "ok": True,
                           "fetched_at": iso(now_utc()), "detail": f"{len(frame)} player-game records, {target}"}
        except Exception as exc:
            import glob
            rows = []
            for path in glob.glob(os.path.join(".nba-cache", target, "*.json")):
                try:
                    with open(path, encoding="utf-8") as f:
                        batch = json.load(f)
                    if len({r["TEAM_ABBREVIATION"] for r in batch}) == 2:
                        rows.extend(batch)
                except (OSError, ValueError, TypeError, KeyError):
                    continue
            if not rows:
                raise
            frame = pd.DataFrame(rows)
            return frame, {"name": "Cached ESPN box scores", "ok": False, "cached": True,
                           "detail": f"{len(frame)} cached player-game records, {target}",
                           "error": f"Live refresh failed; cached records may be incomplete: {exc}"}

    log("1/5 Game logs...")
    try:
        cur, sources["game_logs"] = load_season_with_backup(season)
    except Exception as e:
        log(f"Game logs unavailable and no usable cache: {e}")
        return 1
    prev = None
    try:
        prev, sources["previous_season"] = load_season_with_backup(prev_season(season))
    except Exception as e:
        sources["previous_season"] = {"name": "ESPN completed-game box scores", "ok": False, "error": str(e)}
        log(f"Previous season unavailable: {e}")

    log("2/5 Today's games...")
    games = []
    try:
        games, src = fetch_schedule(day)
        sources["schedule"] = {"name": src, "ok": True, "fetched_at": iso(now_utc()), "detail": f"{len(games)} games"}
    except Exception as e:  # noqa: BLE001
        sources["schedule"] = {"name": "NBA/ESPN scoreboards", "ok": False, "fetched_at": iso(now_utc()), "error": str(e)}
        log(f"  schedule unavailable: {e}")

    tomorrow = day + dt.timedelta(days=1)
    tomorrow_games = []
    try:
        tomorrow_games, src = fetch_schedule(tomorrow)
        sources["tomorrow_schedule"] = {"name": src, "ok": True, "fetched_at": iso(now_utc()), "detail": f"{len(tomorrow_games)} games"}
    except Exception as e:
        sources["tomorrow_schedule"] = {"name": "ESPN scoreboard", "ok": False, "error": str(e)}
        log(f"  tomorrow schedule unavailable: {e}")

    log("3/5 Injury report...")
    injuries = []
    try:
        injuries = fetch_injuries()
        sources["injuries"] = {"name": "ESPN public injury feed (unofficial)", "ok": True,
                               "fetched_at": iso(now_utc()), "detail": f"{len(injuries)} players listed"}
    except Exception as e:  # noqa: BLE001
        sources["injuries"] = {"name": "ESPN public injury feed (unofficial)", "ok": False,
                               "fetched_at": iso(now_utc()), "error": f"{type(e).__name__}: {e}"}
        log(f"  injuries unavailable: {e}")

    log("4/5 Sportsbook reference lines...")
    odds_rows = []
    odds_cache = os.path.join(".nba-cache", "reference", day.isoformat() + ".json")
    if ODDS_API_KEY and not args.skip_odds:
        try:
            odds_rows, n_events = fetch_odds(ODDS_API_KEY, day)
            sources["odds"] = {"name": "The Odds API: US sportsbook player props (reference only, not PrizePicks)",
                               "ok": True, "fetched_at": iso(now_utc()),
                               "detail": f"{len(odds_rows)} lines across {n_events} games"}
            try:
                os.makedirs(os.path.dirname(odds_cache), exist_ok=True)
                with open(odds_cache + ".tmp", "w", encoding="utf-8") as f:
                    json.dump({"rows": odds_rows, "source": sources["odds"]}, f, separators=(",", ":"))
                os.replace(odds_cache + ".tmp", odds_cache)
            except OSError:
                log("  Reference snapshot cache unavailable")
        except Exception as e:  # noqa: BLE001
            sources["odds"] = {"name": "The Odds API", "ok": False, "fetched_at": iso(now_utc()),
                               "error": f"{type(e).__name__}: reference request failed"}
            log(f"  odds unavailable: {type(e).__name__}")
    elif args.reuse_odds_cache:
        try:
            with open(odds_cache, encoding="utf-8") as f:
                snapshot = json.load(f)
            if not isinstance(snapshot.get("rows"), list) or not snapshot.get("source", {}).get("fetched_at"):
                raise ValueError("Invalid reference cache")
            odds_rows = snapshot["rows"]
            sources["odds"] = {**snapshot["source"], "cached": True,
                               "detail": "Previously observed reference data; not refreshed in this stats-only run"}
        except (OSError, ValueError, TypeError, KeyError):
            log("  No same-day cached reference data; stats-only refresh")
    else:
        log("  skipped (no ODDS_API_KEY set)")

    log("5/5 Building the dataset...")
    data = build_dataset(cur, prev, games, injuries, odds_rows, day, season, sources, args.min_games)
    data["tomorrow_games"] = tomorrow_games
    data["tomorrow_date"] = tomorrow.isoformat()
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    kb = os.path.getsize(args.out) / 1024
    log(f"\nWrote {args.out} ({kb:,.0f} KB): {len(data['players'])} players, {len(games)} games today.")
    log("Upload that file on the dashboard's Data tab.")
    if "google.colab" in sys.modules:
        try:
            from google.colab import files  # type: ignore
            files.download(args.out)
        except Exception:  # noqa: BLE001
            pass
    return 0


if __name__ == "__main__":
    code = main()
    if code and "ipykernel" not in sys.modules:
        sys.exit(code)
