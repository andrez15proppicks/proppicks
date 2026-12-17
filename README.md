# NBA Prop Lab
Dashboard plus a daily GitHub Actions job that rebuilds nba_data.json from NBA game logs and publishes both to GitHub Pages.
Setup: Settings > Pages > Source: GitHub Actions. Optional secret ODDS_API_KEY for sportsbook reference lines.


## SportsGameOdds reference view
Add the API key as the GitHub Actions repository secret SPORTSGAMEODDS_API_KEY. Never put it in a source file. Scheduled snapshots occur at 18:00, 21:30, 23:13 and 01:13 UTC, plus manual/push builds. The script checks monthly usage, caps each pull to 15 events reserves 100 of the free plan's 2,500 monthly objects, and limits daily event usage to 80. Additional 25–75 minute checks are made near today's upcoming games when the schedule and budget permit; other builds reuse the last same-day view. The in-browser reference layer reads the existing rendered view and merges active pregame player/stat lines into dashboard research without saving provider data to personal backups. Only rendered reference-line display and summary status are published; the raw response and account information are not published or cached. This view contains pregame full-game consensus lines, not PrizePicks or live markets. Terms: https://sportsgameodds.com/terms

