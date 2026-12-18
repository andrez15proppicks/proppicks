# NBA Prop Lab
Dashboard plus a daily GitHub Actions job that rebuilds nba_data.json from NBA game logs and publishes both to GitHub Pages.
Setup: Settings > Pages > Source: GitHub Actions. Optional secret ODDS_API_KEY for sportsbook reference lines.


## SportsGameOdds reference view
Add the API key as the GitHub Actions repository secret SPORTSGAMEODDS_API_KEY. Never put it in a source file. Scheduled snapshots occur at 11:05 PM Central (midnight Eastern slate rollover; daylight-saving aware), 18:00, 21:30, 23:13 and 01:13 UTC, plus manual/push builds. The rollover check still respects the existing quota and may return no lines if bookmakers have not posted them. The script checks monthly usage, caps each pull to 15 events reserves 100 of the free plan's 2,500 monthly objects, and limits daily event usage to 80. Additional 25–75 minute checks are made near today's upcoming games when the schedule and budget permit; other builds reuse the last same-day view. The in-browser reference layer reads the existing rendered view and merges active pregame player/stat lines into dashboard research without saving provider data to personal backups. Only rendered reference-line display and summary status are published; the raw response and account information are not published or cached. This view contains pregame full-game consensus lines, not PrizePicks or live markets. Terms: https://sportsgameodds.com/terms


## Daily Top 5 history

Top 5 reuses the homepage's live ranking and original 1–100 model score. The build records the first qualifying fresh pregame snapshot for each Eastern-date slate, with up to five distinct players from the auto-loaded SportsGameOdds reference view only. The recorded slate is frozen: later live ratings or personal saved lines do not rewrite it. Completed player-game logs are matched to the exact date, player, opponent and venue; missing or ambiguous results remain pending. The model's hit rate excludes pushes and pending results. No prior dates are retroactively fabricated. The dedicated `top5-history` branch retains only rendered daily analysis records (not raw provider responses or keys), and `top5-history.html` is published with the dashboard. The workflow requires repository contents-write permission to persist the archive branch.
