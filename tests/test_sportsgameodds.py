import datetime as dt
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sportsgameodds as sgo

DAY=dt.date(2026,12,16)
META={"cols":["MIN","PTS","REB","AST","FG3M","BLK","STL","TOV"],"slate_date":str(DAY)}
DATA={"meta":META,"players":{"42":{"name":"Sample Player","team":"ATL","logs":[
    ["2026-12-15","PHX",True,30,22,7,4,2,1,1,1],
    ["2026-12-14","BOS",True,29,18,5,6,1,0,1,2],
    ["2026-12-16","BOS",True,30,99,99,99,99,99,99,99]
]}}}

def event():
    key="points-SAMPLE_PLAYER_1_NBA-game-ou-"
    def side(label,other):
        return {"statID":"points","statEntityID":"SAMPLE_PLAYER_1_NBA","periodID":"game",
                "betTypeID":"ou","sideID":label,"opposingOddID":key+other,"bookOddsAvailable":True,
                "bookOverUnder":"19.5","openBookOverUnder":"18.5",
                "byBookmaker":{"draftkings":{"available":True,"overUnder":"19.5","lastUpdatedAt":"2026-12-16T21:04:00Z"}}}
    return {"eventID":"fixture","leagueID":"NBA","status":{"startsAt":"2026-12-17T00:00:00Z","started":False},
            "teams":{"home":{"names":{"short":"ATL"}},"away":{"names":{"short":"PHX"}}},
            "players":{"SAMPLE_PLAYER_1_NBA":{"name":"Sample Player"}},
            "odds":{key+"over":side("over","under"),key+"under":side("under","over")}}

class TestFeed(unittest.TestCase):
    def test_pair_and_stats(self):
        rows, unmatched = sgo.extract([event()], DATA, DAY)
        self.assertEqual(len(rows),1)
        self.assertEqual(unmatched,0)
        self.assertEqual(rows[0]["line"],19.5)
        self.assertEqual(rows[0]["opening"],18.5)
        self.assertEqual(rows[0]["last5"],20.0)
        self.assertEqual(rows[0]["season"],20.0)
        self.assertEqual(rows[0]["source_time"],"2026-12-16T21:04:00Z")
        self.assertEqual(rows[0]["books"],1)

    def test_mismatched_and_in_play(self):
        x=event()
        x["odds"]["points-SAMPLE_PLAYER_1_NBA-game-ou-under"]["bookOverUnder"]="20.5"
        self.assertEqual(sgo.extract([x],DATA,DAY)[0],[])
        x=event(); x["status"]["started"]=True
        self.assertEqual(sgo.extract([x],DATA,DAY)[0],[])

    def test_missing_timestamp(self):
        x=event()
        del x["odds"]["points-SAMPLE_PLAYER_1_NBA-game-ou-under"]["byBookmaker"]["draftkings"]["lastUpdatedAt"]
        rows,_=sgo.extract([x],DATA,DAY)
        self.assertIsNone(rows[0]["source_time"])

    def test_usage_guard(self):
        def usage(current,maximum=2500):
            return {"data":{"isActive":True,"rateLimits":{"per-month":{"current-entities":current,"max-entities":maximum}}}}
        self.assertEqual(sgo.available_budget(usage(100)),15)
        self.assertEqual(sgo.available_budget(usage(2394)),6)
        self.assertEqual(sgo.available_budget(usage(2499)),0)
        self.assertEqual(sgo.available_budget(usage(2499,"unlimited")),0)
        with self.assertRaises(sgo.FeedError):sgo.available_budget({"data":{}})

    def test_daily_budget_and_opportunistic_schedule(self):
        response={"data":{"isActive":True,"rateLimits":{"per-month":{"current-entities":100,"max-entities":2500},"per-day":{"current-entities":75}}}}
        self.assertEqual(sgo.available_budget(response),5)
        self.assertEqual(sgo.available_budget(response,79),1)
        self.assertEqual(sgo.available_budget(response,80),0)
        dataset={"meta":{"slate_date":str(DAY)},"games":[{"tip_utc":"2026-12-17T00:00:00Z"}]}
        near=dt.datetime.fromisoformat("2026-12-16T22:00:00+00:00")
        self.assertTrue(sgo.auto_due(dataset,{},{"objects":0},near))
        self.assertFalse(sgo.auto_due(dataset,{},{"objects":80},near))
        self.assertFalse(sgo.auto_due(dataset,{},{"objects":0,"last_attempt":"2026-12-16T21:50:00Z"},near))
        self.assertFalse(sgo.auto_due(dataset,{},{"objects":0},near-dt.timedelta(hours=10)))

    def test_display_html_escapes_provider_values(self):
        rows,_=sgo.extract([event()],DATA,DAY)
        rows[0]["name"]="<script>evil()</script>"
        html=sgo.render_rows(rows)
        self.assertIn("&lt;script&gt;",html)
        self.assertNotIn("<script>evil()",html)
        self.assertNotIn("SAMPLE_PLAYER_1_NBA",html)
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"sportsbook.html"
            sgo.write_page(p,html,{"detail":"No raw feed","fetched_at":"2026-12-16T21:00:00Z"})
            self.assertIn("Observed at:",p.read_text())
            self.assertIn("data-stat",html)
            self.assertIn("data-tip",html)
            self.assertIn("No raw feed",p.read_text())

