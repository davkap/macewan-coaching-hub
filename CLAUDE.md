# MacEwan Griffins Coaching Hub: notes for Claude

This repo is the MacEwan Griffins men's basketball coaching website
(https://macewan-coaching-hub.netlify.app), owned by HC David Kapinga (GitHub: davkap).
Several assistant coaches work on it, each with their own Claude. Most of them are
coaches, not programmers: explain changes in plain basketball-staff language, not jargon.

## How changes go live

- `main` is the live site. Netlify builds and deploys every push to `main`.
- **Never push to `main` directly.** Work on a branch, open a pull request, and let
  David (or whoever he names) approve it. Netlify posts a deploy-preview link on each
  pull request. Put that link in your summary so the coach can check the change on a real page.
- Keep each pull request to one topic ("fix shot tracker export", "add Calgary scout notes").

## How the site is built

Netlify runs `npm run update-stats` on every build (see `netlify.toml`):

1. `scripts/update_usports_data.js` scrapes all 17 Canada West teams from usportshoops.ca
   (`scripts/lib/usports-scraper.js`) into `data/usports-rosters-stats.json`, writes
   `data/stats-meta.json` (the "Stats last refreshed" label), rewrites `my-team/roster.md`,
   and regenerates opponent `profile.md` / `scouts/2026-27-scout.md` files
   (`scripts/generate_season_reports.js`). A team that fails to load keeps its previous data.
   It also writes every game's box score (both teams' totals) and each player's game log to
   `data/games/<slug>.json` (kept out of the main data file).
   Then `scripts/build_cw_stats.js` writes `data/cw-stats.json` (team stats + Canada West ranks,
   player season/advanced stats + ranks) and `data/players/<slug>.json` (splits, season highs).
2. `build_scout_cards.js` regenerates every `opponents/*/scout-cards.html` from the data JSON.
3. `build_canadawest_hub.js` generates `canadawest-scout-2026-27.html` (the big scouting hub
   page) from the opponent markdown files, the data JSON and `data/*-concepts.json`.
4. `scripts/build_library_pages.js` generates `systems/index.html` and `templates/index.html`.

The build's output is deployed but **not** committed back to git, so files in the repo can
be older than the live site. That is expected.

## Generated files: don't hand-edit

Edit the source, then regenerate. Hand edits to these get wiped on the next build:

| Generated file | Edit this instead |
|---|---|
| `canadawest-scout-2026-27.html` | `build_canadawest_hub.js`, then run `node build_canadawest_hub.js` |
| `data/usports-rosters-stats.json`, `data/stats-meta.json` | `scripts/update_usports_data.js` / `scripts/lib/usports-scraper.js` |
| `my-team/roster.md`, `opponents/*/profile.md`, `opponents/*/scouts/2026-27-scout.md` | `scripts/update_usports_data.js`, `scripts/generate_season_reports.js` (a "Coach's Note" section in a profile is preserved) |
| `opponents/*/scout-cards.html` | `build_scout_cards.js` |
| `data/games/*.json`, `data/cw-stats.json`, `data/players/*.json` | `scripts/lib/usports-scraper.js` (`addBoxScoreStats`), `scripts/build_cw_stats.js` |
| `systems/index.html`, `templates/index.html` | `scripts/build_library_pages.js` |
| `lineup-logger.html` | `scripts/build_lineup_logger.js` |

**Exception: `lineup-tracker.html` (the MacEwan Database) is edited by hand.** Its generator
`scripts/build_lineup_tracker.js` is out of date (it predates the Shot Tracker connection) and
refuses to run without `--force`. Never regenerate the Database from it.

`build_canadawest_hub.js` uses Windows (CRLF) line endings. Keep them that way when editing.

## Logins and secrets

- `auth-lock.js` is the login screen loaded on every page. Coach/Admin passwords are checked
  server-side by `netlify/functions/verify-access.js` against Netlify environment variables
  `HUB_COACH_PASSWORD` and `HUB_ADMIN_PASSWORD`. **Never put a password, PIN or build hook
  URL in any file in this repo.** Every file here is publicly downloadable from the site.
- The repo is public so every coach's commits build on Netlify's free plan (it blocks
  unrecognized contributors only on private repos). Never commit anything private.
- Player PINs are checked by `netlify/functions/player-login.js` and stored only as salted
  scrypt hashes in the Blobs store `player-auth`. Each player's first login after Oct 2026 checks
  his old Google Sheet PIN once (Apps Script `verifyPlayerPin`): 1234 means he must pick his own
  PIN before going in, any other PIN is copied over. 8 wrong PINs lock that name for 15 minutes.
  Coaches reset a forgotten PIN in the Roster Manager (`players.html`, staff pass needed): he then
  logs in with 1234 and picks a new one. Nobody can see a PIN.
- The Google Sheet script still returns every Sheet PIN to anyone who adds `&isAdmin=true` to its
  `getRoster` address. Those Sheet PINs no longer log anyone in, but David should remove the
  `pin` field from that response in the Apps Script (it isn't in this repo).
- The login screen only hides pages in the browser. It is not real security: anyone who knows
  a page's address can still load it directly. Don't add anything truly confidential.

## Stats refresh button

`stats-refresh.js` (shared by `index.html`, `players.html` and the hub page) calls
`netlify/functions/weekly-update.js`, which triggers a Netlify build through the
`STATS_BUILD_HOOK_URL` environment variable (5-minute cooldown). New stats appear about
2-3 minutes later. usportshoops.ca itself can lag a day behind box scores.

## Scout card edits

When a coach edits a team's scout cards, `scout-cards-editor.js` saves a snapshot of the cards
to Netlify Blobs and shows it to everyone. On load it puts the freshly built "U Sports" stats
row back into the snapshot (and the "Last 5 Games" row, unless a coach typed it by hand: the
built Last 5 numbers are remembered on the row as `data-auto-last5`; a row that still matches them,
or a snapshot saved before Nov 2026 without the marker, is refreshed).
Don't bump `data-template-version` in `build_scout_cards.js`: that discards every saved edit.
Players who join the roster after a team's cards were saved (back from injury, late arrivals) get their
built card added under Starters/Bench (`addMissingPlayers`); a saved version remembers its roster
(`data-roster-order`), so a card a coach deleted stays deleted. Saved cards are matched to today's roster
by full name, then jersey number + surname, then a unique surname (`freshKeyFor`: "Nate" vs "Nathaniel").
Headshots in `data/player-photos.json` (team slug → lower-case name → URL) win over the roster's own photo links.

The build fills every card from stats using the staff's rules (`closeoutFor` / `renderCard`
in `build_scout_cards.js`):

- Hand: R for everyone. C/O by 3PT%: under 20% Shaq, 20-32% Rose, 33-38% Book, over 38%
  Klay. Book and Klay need 2+ threes a game; a good % on fewer attempts is Rose.
- Book/Klay: DTRAN Locate, PNR and PIN/DHO Over/Switch. Everyone else: those left blank.
- REBOUND: "Box out", or "MUST BOX OUT" at 6+ RPG.
- The note (`writeNote`) is written from stats by rules, not by an AI service, and ends with
  "(Auto-written from stats)".
- Starters = players who started more than half of the games whose box score marks starters.
  The scraper reads each game's box score on usportshoops.ca (`addBoxScoreStats` in
  `scripts/lib/usports-scraper.js`) for starts and the real "Last 5 Games" row. Without box
  scores it falls back to the top 5 in minutes.

On a saved (coach-edited) version, the editor updates each tag item (Hand, C/O, DTRAN, PNR,
PIN/DHO, REBOUND) and the note only while it still holds the automatic value (remembered in
`data-auto-fields` / `data-auto`), so every stats refresh re-applies the rules to items no
coach has changed, and re-sorts Starters/Bench only if
the saved order is the automatic one (or no coach has written any tags/notes on that team yet).
Anything a coach typed, and any order a coach set on cards they wrote on, is kept.
In Edit mode the Starter/Bench button puts a starter moved to the bench at the top of the Bench, and a
bench player moved up at the end of the Starters (David, Dec 2026); ▲▼ reorder within a section.

## Shot Tracker → MacEwan Database

The staff tracks games with `shot-tracker.html` (both ends) and `lineup-logger.html`. The old
Offense/Defense Loggers were removed in Oct 2026; their saved events still load in the Database
(Blobs keys `game_offense_events` / `game_defense_events`), and their old addresses redirect
to the Shot Tracker. After every logged play the tracker saves a report for its phone under the Blobs key
`st_report_<gameId>__<trackerId>` (pending reports retry until the server confirms them).
`lineup-tracker.html` loads them through `netlify/functions/list-reports.js` and combines the
phones per game. The bridge (`bridgeToMacEwanDatabase` in `shot-tracker.html`) converts plays
into the Database's event format (the format the old loggers used) so every view works:

- zones: R rim, P paint, J mid-range, C catch-and-shoot 3, D off-the-dribble 3
- offence outcomes: open/contested make/miss, and_1, turnover, foul_made_ft, foul_no_ft
- defence outcomes: stop_open/contested_miss, opp_open/contested_make, forced_to,
  foul_committed, foul_committed_fts
- play types map to the Database triggers (PNR BH/SC → PnR, OFB → OBS, ORB → OR, CUT → Cut,
  TRANS → Tran, ISO → Iso); the original type is kept in `playType`
- defence is credited to the player marked as guarding the shot (or who got the steal),
  otherwise to "Team Defense"

If you change either side, keep these names in sync or the Database will count plays wrong.

Deleting a game (Dec 2026): the Database's 🗑 Delete Game button is shown to the Admin login only and calls
`netlify/functions/delete-game.js` (admin staff pass in `X-Staff-Token`). It removes the game from
`macewan_lineup_games`, `game_offense_events` / `game_defense_events` and every `st_report_<gameId>__*`, and
adds it to the deleted list (Blobs store `hub-deletions`). The Database hides any copy saved before the
deletion (other devices' local copies, the Lineup Logger re-sending its list); a game tracked again later shows.
The built-in sample plays (Oct 15 "Sample Opponent") are no longer loaded.

Lineup +/- from the play-by-play (Dec 2026): every game's 5-man stints were built from the official
play-by-play (canadawest.org for conference games, macewangriffins.ca for preseason; both PrestoSports
`/sports/mbkb/2026-27/boxscores/<id>.xml?view=plays`, with "enters the game"/"goes to the bench" rows and the
running score) and saved in `macewan_lineup_games` with `source: 'pbp'` (each checked against the final score and
the box score minutes; missing check-ins/outs the scorer didn't log are listed in the entry's `fixes`). A game
the Shot Tracker also has uses the tracker's gameId: the Database keeps the play-by-play stints and the phones'
shots (`game.pbp`). Once a day has a play-by-play lineup, other hand-logged lineups for that day are hidden.
Backup of the list before the import: Blobs key `macewan_lineup_games_backup_20261210`.
canadawest.org rate-limits automated requests and then answers 202 with an empty page (a bot check: don't try to
get around it); macewangriffins.ca serves the same box score files under the same ids. When building stints,
a substitution takes effect exactly where the log lists it, even at the same clock time as a basket or free
throw (waiting for the clock to move credited those points to the players who had just left). Rebuilt that
way on Dec 10 2026 (backup of the earlier version: Blobs key `macewan_lineup_games_backup_20261210b`).

Database research tools (David, Dec 2026): "🎯 Pick games / weeks" opens a picker (any games, whole weeks
grouped Monday–Sunday, Conference only, Preseason / other, Last 2 weekends); `activeGameId` is then 'ALL', one
gameId, or 'SET' (`selectedGames`). Every table header sorts on click (high→low, then low→high; Rank renumbers;
`sortState` survives re-renders). 5-Man / Player / Duos / Trios show Min and Per 40 (from play-by-play stints'
`secs` only), with a "Rank by: Raw +/- | Per 40 min" switch (raw is the default) and a minimum-minutes filter;
Player adds On/Off (team net per 40 with him on minus off). Under 10 minutes is greyed out as a small sample.
Q1–Q4 pills also filter stints by `quarter`. Each view has a "📖 How to read this" note explaining its columns.
Phones (David, Dec 2026): each Database table scrolls sideways only (up/down moves the page: a box that scrolled both
ways trapped thumbs on phones). The first column (Rank/#) and the names column stay put sideways (`setupFrozenColumns`,
CSS `.fz-tbl` / `.fz-nN`), and once the header row leaves the screen a copy is pinned to the top (`updateFloatHead`,
`.float-head`; tapping it sorts the real table). On phones and landscape phones lineups are plain surnames joined by ·
(`pillName`, `.pill-fn`). "📊 Make chart" on every view
(`openChart` / `drawChart`) turns the table as shown (games picked, quarter, minimum minutes, search, sort) into a
bar chart picture to download, share or show full screen to players; it reads the drawn rows, so new views get it free.
Shot Profile tab (David, Dec 2026): what each lineup takes ("Our shots") and allows ("Shots we allow") from the official
Sidearm play-by-play, for the games ticked in the picker: rim (LAYUP/DUNK/TIPIN), other paint (scorer's "in the paint"),
mid, 3PT and untyped shots with FG%, eFG%, FT rate, TO%, OREB%, 2nd-chance / fast-break / off-turnover points per 100.
"Show" buttons pick the group: On / off for 1–2 players (default Igbinyemi + Ampofo), or a lineup size (Players, Duos,
Trios, 4-man, 5-man: every group of that size that shared the floor); "Must include" player chips keep only groups with all
ticked players. Rank is only the row order (minutes by default; header taps re-rank), explained above the table. `pbp-shots.js`
(`GriffinShots.compute`, pure, works on `GriffinPBP.parseDoc` output) credits free throws to the five on the floor when
the FOUL was called (subs before/between free throws don't move the points). Links per game: `SHOT_LINKS` in
`lineup-tracker.html` (by date), overridden by Blobs key `pbp_links`; pages are read through `pbp-fetch`, or a saved page
can be uploaded; results are shared in Blobs key `pbp_shot_data` (by url; bump `GriffinShots.VERSION` to re-read).

### Play-by-play import and film review (Nov 2026)

Setup → "Import play-by-play" builds a whole game from a school's Sidearm box score page
(macewangriffins.ca, mrucougars.com, … the page with the Play-By-Play tab): from a link through
`netlify/functions/pbp-fetch.js` (only addresses containing "boxscore"; some school sites block
servers), or from the page saved with Ctrl+S and uploaded. `pbp-import.js` (`GriffinPBP`) reads it:
- the team for each play comes from its column (left = visitors, right = home), players are
  matched to rosters through the box score (numbers, two-word surnames, scorer typos), Q1
  starters from the box score's GS `*`, later quarters from who plays before being subbed in.
- every shot, FT trip (shooting foul vs bonus), and-1, turnover (steal = live ball, own foul =
  offensive foul), rebound, foul, sub (one swap per moment) and timeout becomes a normal event.
  Fast-break plays get trigger TRANS, tip-ins/putbacks ORB.
- checked on both MRU games (Oct 30-31 2026): final score, every player's points and every
  player's minutes match the box score. `build()` warns when points don't add up.
- a shot written without a type ("GOOD by WILMES,DAVID", Winnipeg's scorer, Nov 2026) counts as a
  two-point field goal of unknown type (`pbp.shot` "FG", placed at mid-range until film review).

What only film shows is marked `pbp.todo` on the event. The Track tab then shows a "Film
review" banner for the end picked by Our/Their offence: tap the spot (or "At the rim", "No
spot" for turnovers, "Not a shot" for bonus FTs) and the usual sheet asks only the missing
questions (C&S/OTD, contest, who was guarding, trigger). "Who was guarding?" lists the five on
the floor at that play (`onFloor` uses `D.meta[id].lineup` during review). Unplaced imported
plays aren't drawn on the Track court. Until a play is reviewed its contest is blank, which the
Database bridge counts as contested.

## Pages, navigation and phones

- Every page loads `/site-responsive.css` (shared phone/tablet fixes: no sideways scrolling
  with the slide-out menu, 44px tap targets on touch). Add it to any new page, next to a
  `<meta name="viewport" content="width=device-width, initial-scale=1">` tag.
- Every page needs a visible way back to `index.html` (the Coaching Hub).
- Never link to a raw `.md` file: link to `/doc.html?f=<path>.md`, which shows it as a page
  (phones otherwise download or show raw text). `.skill/` isn't served by Netlify at all.
- Before publishing a layout change, check it at phone (390px), tablet (820px) and laptop
  (1366px) widths.

## Griffin Quizzes (`quiz.html`)

Graded quizzes for players. Each quiz is built in the browser from random questions:
- **Scouting report quiz (per opponent):** the scout cards as players see them, loaded from the real
  `opponents/<slug>/scout-cards.html` in a hidden frame so coaches' saved edits count (the page sets
  `window.__scoutCardsReady` when its saved version has loaded). Also the team scouting report
  (Blobs key `scout_scout_<slug>`, falling back to `scouts/2026-27-scout.md`; `[FILL…]` / TBD parts
  are skipped) and team stat leaders from `data/usports-rosters-stats.json`.
- **Griffin Concepts quiz:** terms, mottos and beliefs from `griffin-concepts.html` (plus the saved
  edit in Blobs key `griffin_basketball_concepts_v3`). Bold labels inside a term (`<strong>Hang:</strong> …`)
  are options: each becomes its own question ("what is Hang?", "which option is this?"; player labels such
  as Big/Dhandler/LOW ask "whose job is this?"). Beliefs written "call = meaning" (or ➔ / :) become
  "what does this call mean?" questions.

- **Question bank:** starter questions in `data/quiz-bank-seed.json` (ids `c-…`, game-situation questions written from
  David's Oct 23 2026 concept PDFs; the older `s-…` set was retired) plus coaches' questions and edits, saved by `netlify/functions/quiz-bank.js`
  (Blobs store `quiz-bank`; an edit of a starter question is saved under the same id and wins, a
  deleted starter is saved as `{ id, deleted: true }`). Every question has tags (`offence`,
  `pnr`, `transition`…); a team slug tag (e.g. `calgary-dinos`) puts it in that team's scouting
  quiz. "Concepts & topics" quizzes pick by tag from the bank plus automatic Concepts questions
  (`offence`/`defence` narrow the pick, other tags add together: defence + pnr = PNR defence).
  Staff can edit or hide any question while previewing a quiz; editing an automatic question
  saves a copy to the bank and hides the automatic one (hidden keys: `h_<key>` in `quiz-bank`).
- Shared quiz code (loading cards/reports/concepts/bank, building questions) is in `quiz-data.js`,
  used by `quiz.html` and `game-week.html`.
- `game-week.html`: this week's opponent at a glance (keys to victory, how we attack/defend,
  starters' C/O and coverages, stat leaders) from the same sources. Coaches set it on the page
  (Blobs key `game_week`), optionally assigning that team's quiz at the same time.

Players' results go to `netlify/functions/quiz-results.js` (its own Blobs store, `quiz-results`).
Only staff can list or delete them: `verify-access.js` now returns a signed staff pass
(`netlify/functions/lib/staff-token.js`, 14 days, signed with a key derived from the two passwords),
kept in `sessionStorage.griffin_staff_token` and sent as the `X-Staff-Token` header. Coaches who
logged in before this existed are asked for their password once on the Grades tab. The team's
assigned quiz is saved under Blobs key `quiz_assignment`.

## S&C app login

The S&C app (`offseason-sc-app/`) has no login of its own: a player logged into the Hub is logged
in there (auth-lock.js sets `hoops-offseason:current-player`), and staff see the general program.
The Profile tab only sets goal and injuries. The S&C program itself is paused for 2026-27 (new
S&C coach): don't change it unless David asks.

## Griffin Concepts page (`griffin-concepts.html`)

Offense and Defense tabs of concept cards (content from David's Griffin_Off_Concepts.pdf and
Griffin_Def_Concepts.pdf, Oct 23 2026). Admins edit in place (Edit Mode); edits save 2 seconds after
typing stops, on leaving a box, and on "Lock Layout", to Blobs key `griffin_basketball_concepts_v3`
(`…_v2` and `…_v1` are old backups). Editing a downloaded copy of the page on a computer saves nothing:
always edit on the live site. In term descriptions, write options as bold "Label:" lines (see quizzes).
Search looks through both tabs, matching from the start of words, and shows only the matching
terms/beliefs; concept chips filter the open tab; `?q=word` opens the page with a search.
Search/filter state is stripped before saving. The automatic quiz questions read this same saved
version, so changing a term changes its questions.

## Canada West stats, rankings and player pages (Nov 2026)

- `team-stats.html`: every Canada West team's stats with a rank chip (1st = best; pace and 3PA rate
  are ranked most-to-least without good/bad colours), all games or conference games only, plus a
  sortable player table (per game, shooting, advanced, per 40). Team numbers come from the box
  scores (so opponent stats, pace and Off/Def rating per 100 possessions are possible); win % uses
  the official records. Player season lines are the official usportshoops.ca totals.
- `player.html?team=<slug>&p=<name>`: one player's full page (season averages, advanced, CW ranks,
  splits, season highs, game log). For logged-in users it adds his Synergy play types, shot types
  and rule-written "scout reads" (`synergy-view.js` `byPlayer`), in the browser only.
- Column order (David, Nov 2026): made, attempts and % side by side (FGM FGA FG%, 3PM 3PA 3P%), OREB and
  DREB right after REB, AST next to TO. Attempts (FGA, 3PA) are ranked most-to-least without good/bad colours.
- Tables (David, Nov 2026): MacEwan maroon on every other row, gold tint on every other column, name column
  and header row frozen (each table scrolls inside its own box, max 78% of the screen tall, so the header can stick).
- Weekends (David, Dec 2026): tick boxes on `team-stats.html`, one per weekend with games, by its dates, newest
  first (tick one or several; none ticked or "Whole season" = the season; weeks Monday–Sunday as in the Database; David asked
  for dated tick boxes, not "last weekend" or a menu) plus "Games" (all / Canada West only) apply to
  both tabs. Picked weekends are worked out in the browser from `data/games/<slug>.json` with `cw-calc.js`
  (`GriffinCWCalc.compute`): the same formulas the build uses for the season (`scripts/build_cw_stats.js` requires
  `cw-calc.js`, so change formulas there only). In weekends, W-L and ranks come from those games' box scores and a
  player qualifies with half his team's games in them and 10+ minutes a game. Whole season keeps the official records'
  win % and the official player totals (Canada West only adds player lines up from the box scores).
- Qualified for player ranks: half his team's games and 10+ minutes a game; shooting % ranks also
  need volume (`PCT_MIN` in `scripts/build_cw_stats.js`).
- `cw-stats.js` (`GriffinCW`) is shared: it draws the "Canada West team stats & ranks" panel above
  the Synergy panel on `opponent-scout.html`, and adds a "Full stats & Synergy" link to every scout
  card (`.cw-link`, stripped by `scout-cards-editor.js` before a coach's edit is saved).
- The data file calls MacEwan `macewan`; opponents folder and Synergy use `macewan-griffins`
  (`GriffinCW.canon` / `GriffinCW.folder`).

## Synergy numbers (`synergy.html`, `synergy-view.js`)

MacEwan's licensed Synergy data (team play types offence/defence, situations, shot types,
and each opponent player's play types and shot types). **Never commit Synergy numbers to this
public repo.** They live only in the Blobs store `synergy` behind `netlify/functions/synergy.js`,
readable with a Hub pass: a staff pass, or the player "member pass" that `player-login.js` now
returns (`sessionStorage.griffin_member_token`).

- Pulling: Synergy needs David's login, so the build can't fetch it. Claude (on request, or the
  weekly scheduled task) loads `scripts/synergy/extract.js` into a logged-in Synergy tab in the
  Claude app's browser (`<script src="https://macewan-coaching-hub.netlify.app/scripts/synergy/extract.js">`),
  runs `GriffinSynergy.teams([[slug, synergyId], …])` (IDs in `scripts/synergy/teams.json`;
  ~90 s a team; results in `window.__syn`), then uploads each team from a Hub tab on
  `synergy.html` with `GriffinSynergyImport.put(slug, data)`. That tab needs a staff pass: a coach
  approves the browser once on `synergy.html` (120-day pass in `localStorage.griffin_synergy_token`).
  extract.js only reads the pages a coach can see; it doesn't call Synergy's private API.
  If the newest pull is 8+ days old, `index.html` shows staff a reminder to ask Claude for an update.
- Display: `synergy-view.js` draws the team panel on `opponent-scout.html` (profile and scout views) and
  Game Week, and a Synergy line under each player's stats on the scout cards (matched by jersey
  number + surname/initial; `.synergy-box` is stripped before a scout-card edit is saved).

## Opponent pages

- Home-page team tiles open the team's scouting report (`opponent-scout.html?team=<slug>&type=scout`);
  the report and the scout cards link to each other. The Profile Summary is still reachable from the
  report's document switcher.
- Scouting report section order (David, Oct 2026): overview, Synergy panel, 1. Keys to victory,
  Offense, Defense, How we attack their D, How we defend their O, Special situations, Practice points,
  Personnel, Completed Games, Upcoming Schedule, Sources. `scripts/generate_season_reports.js` writes
  it; `reorderScout` in `opponent-scout.html` applies it to coach-saved versions too.
  `build_canadawest_hub.js` matches report sections to its tabs by title, not number.
- Keys to victory, Offense, Defense, How we attack their D, How we defend their O, Special
  situations and Practice points are written from this season's public stats on every build by
  `scripts/lib/scout-writer.js` (rules only, in Griffin Concepts language: closeout tags from
  `scripts/lib/closeouts.js`, the same rules as the scout cards; coverages; BEN; Hit-Find-Get…), as
  bullet / numbered lists. Last season's "Carried over from 2025-26" notes were retired (Oct 2026).
  Synergy reads are added under those sections in the browser only (`reportBullets` in
  `synergy-view.js`), for logged-in users, never written into the report.
- Every automatic section has a `<!-- auto -->` line. `scout-report-merge.js` (used by
  `opponent-scout.html`, `quiz.html`, `game-week.html`) swaps the fresh version into a coach-saved
  report for every section that still has the mark; the editor drops the mark from any section
  the coach changes, so coach-written sections are kept.

## Basketball Pulse (`pulse.html`, `netlify/functions/pulse.js`)

Scores, top performers, starters, team stats, standings and injuries for U Sports, NCAA D1 men
and the NBA (David, Oct 2026; EuroLeague to come: add an adapter in `pulse.js`).
- NBA / NCAA: ESPN's public site API (`site.api.espn.com` scoreboard, summary, injuries,
  rankings; `apis/v2/.../standings`). cdn.nba.com blocks outside requests, so it isn't used.
- U Sports: usportshoops.ca season games list + box scores (`parseBoxScore` from
  `scripts/lib/usports-scraper.js`). The U Sports table is built from every score (conference =
  games marked *). U Sports has no injury reports.
- Answers are cached (memory + Blobs store `pulse`): live scoreboards 45 s, box scores 60 s,
  U Sports box scores a day; a stale copy is shown if a source is down. Canada West games are
  highlighted and listed first. Synergy isn't used here yet (it needs David's login).

## Downloads (PDF)

Downloads are PDFs (David, Oct 2026), made in the browser by `pdf-export.js` with pdf-lib
(`vendor/pdf-lib.min.js`, MIT, kept on the site so it works offline): the scouting report and profile
(`opponent-scout.html`), the scout cards (`scout-cards-editor.js`), the Database views
(`lineup-tracker.html`) and the Shot Tracker chances list. The Database and Shot Tracker also keep a
"CSV (Excel)" button; drill files stay JSON.
- The scouting report's "Download PDF (report + scout cards)" makes ONE PDF: the report, then the
  team's player scout cards on new pages (read from `opponents/<slug>/scout-cards.html` in a hidden
  frame through `window.GriffinScoutCardsPDF.blocks()` in `scout-cards-editor.js`, so coaches' saved
  card edits count). The profile download is the profile only.
- Synergy in PDFs (David, Nov 2026, reversing the Oct rule): for a logged-in user the report PDF has
  the Synergy play-type / situation / shot tables after the overview (`GriffinSynergyView.pdfBlocks`)
  and the Synergy reads under their sections; scout card PDFs have each player's Synergy line. The
  Synergy part carries a "don't share outside the team" line. Logged out, PDFs simply have no Synergy.
The built-in PDF fonts only cover Western characters, so `GriffinPDF.clean` swaps arrows/emoji.

## Content saved from the site

Scout notes and other edits made in the site's editors are saved to Netlify Blobs through
`netlify/functions/save-content.js` / `get-content.js`, not to this repo. Coaches don't need
GitHub to update that content.

## Other notes

- `.skill/SKILL.md` is the "Griffin" assistant-coach spec for basketball work (scouts,
  practice plans). Follow it for basketball content.
- Practice Plan Builder (`practice-plans/index.html`), Dec 2026: "📥 Upload a plan" reads a plan written elsewhere
  (Word .docx, PDF with text, Excel/Sheets/CSV, text, pasted text, or the builder's own JSON) with
  `practice-plans/plan-import.js` (`GriffinPlanImport`, rules only; pdf.js / mammoth / SheetJS load from cdnjs only
  for those file types). It finds the date, start time, objective, news, D/O terms and one activity per line or table
  row (minutes from a "Min" column, "10 min …", "… (10 mins)", or the gap between start times; a closing "5:25 End" is
  the finish time). The builder's own printout (Print Plan → PDF) has its own reader (`parseBuilderPrint`: header boxes, centred
  roster/team labels matched by position, two key-term columns, 3-line times) and also sets the roster (available / out /
  teams A-C, "Also set the roster" tick box). The coach checks and fixes rows in a preview, then "Fill the builder" (replaces activities and the
  header; roster kept; Ctrl+Z undoes) or "Add to the end". Photos/scans can't be read.
- The builder's Drill Bank is shared by the staff (Blobs key `practice_drill_bank` through save-content/get-content;
  localStorage `mbb_custom_drills` is only an offline copy; drills saved on one device before Dec 2026 were added once).
  ⭐ on any activity row fills the Add Drill form from it (Objective / Coaching Points / Video lines are split back out).
  The Animated Drill Bank (`drills.html`, Google Sheet) is a separate thing.
- The one-off `inspect_*` / `scrape_*` / `test_*` / `check_*` helpers from the original build were
  removed in Oct 2026 (they're still in git history). `scripts/build_practice_plans.js` rebuilds
  `practice-plans/list.json` from `practice-plans/plans/*.json`.
