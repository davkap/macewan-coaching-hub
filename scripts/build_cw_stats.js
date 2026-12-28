// Canada West team stats, rankings and player stats (David, Nov 2026).
//
// Reads the usportshoops.ca data written by update_usports_data.js:
//   data/usports-rosters-stats.json   rosters + official season lines
//   data/games/<slug>.json            every box score (both teams' totals) + each player's game log
// and writes data/cw-stats.json, which team-stats.html and player.html read.
//
// Team numbers come from the box scores (so opponent stats, pace and ratings can be
// worked out); player season lines are the official usportshoops.ca totals.
// Everything here is public U Sports data. Synergy numbers are NEVER written here:
// they're added in the browser only, for logged-in users (synergy-view.js).
//
//   node scripts/build_cw_stats.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data', 'usports-rosters-stats.json');
const GAMES = path.join(ROOT, 'data', 'games');
const OUT = path.join(ROOT, 'data', 'cw-stats.json');
const PLAYERS_DIR = path.join(ROOT, 'data', 'players');   // splits / highs per team, read by player.html

const NAMES = {
  'macewan': 'MacEwan Griffins', 'alberta-golden-bears': 'Alberta Golden Bears', 'brandon-bobcats': 'Brandon Bobcats',
  'calgary-dinos': 'Calgary Dinos', 'fraser-valley-cascades': 'UFV Cascades', 'lethbridge-pronghorns': 'Lethbridge Pronghorns',
  'manitoba-bisons': 'Manitoba Bisons', 'mount-royal-cougars': 'Mount Royal Cougars', 'regina-cougars': 'Regina Cougars',
  'saskatchewan-huskies': 'Saskatchewan Huskies', 'thompson-rivers-wolfpack': 'Thompson Rivers WolfPack',
  'trinity-western-spartans': 'Trinity Western Spartans', 'ubc-thunderbirds': 'UBC Thunderbirds', 'ubco-heat': 'UBC Okanagan Heat',
  'unbc-timberwolves': 'UNBC Timberwolves', 'victoria-vikes': 'Victoria Vikes', 'winnipeg-wesmen': 'Winnipeg Wesmen'
};

// The formulas live in cw-calc.js so team-stats.html can work out any weekend the same way.
const C = require('../cw-calc.js');
const { n, ma, r3, possOf, teamLine, rankAll, PCT_MIN } = C;
const wl = s => { const m = String(s || '').match(/(\d+)\s*-\s*(\d+)/); return m ? [+m[1], +m[2]] : [0, 0]; };
const TEAM_METRICS = C.TEAM_METRICS, PLAYER_METRICS = C.PLAYER_METRICS;
const TEAM_LOWER = new Set(C.TEAM_LOWER), TEAM_NEUTRAL = new Set(C.TEAM_NEUTRAL);
const PLAYER_LOWER = new Set(C.PLAYER_LOWER), PLAYER_NEUTRAL = new Set(C.PLAYER_NEUTRAL);
const r1 = C.r1, pct = C.pct;

function playerLine(ps, team, log, fields, games) {
  // Season line from the official usportshoops.ca totals.
  const [fgm, fga] = ma(ps.fg), [fg3m, fg3a] = ma(ps.fg3), [ftm, fta] = ma(ps.ft), [oreb, dreb] = ma(ps.orebDreb);
  const s = { gp: n(ps.gp), gs: n(ps.gs), min: n(ps.mins), fgm, fga, fg3m, fg3a, ftm, fta, oreb, dreb,
    reb: n(ps.reb), a: n(ps.a), to: n(ps.to), stl: n(ps.stl), blk: n(ps.blk), pf: n(ps.pf), pts: n(ps.pts) };
  const tt = team.teamTotals || {};
  const [tFgm, tFga] = ma(tt.fg);
  const out = C.playerTotalsLine(s, { mins: n(tt.mins), fgm: tFgm, fga: tFga, fta: ma(tt.ft)[1], to: n(tt.to) });

  // From the box-score game log: rebound / steal / block rates, splits and highs.
  if (log && log.length && fields && fields.length) {
    const rows = log.map(r => Object.fromEntries(fields.map((f, i) => [f, r[i]])));
    const played = rows.filter(r => r.mins > 0);
    const sum = (list, k) => list.reduce((t, r) => t + (r[k] || 0), 0);
    Object.assign(out, C.playerRates(played, games));
    const split = list => {
      const k = list.length;
      if (!k) return null;
      const s = key => sum(list, key);
      return {
        g: k, mpg: r1(s('mins') / k), ppg: r1(s('pts') / k), rpg: r1(s('reb') / k), apg: r1(s('a') / k), topg: r1(s('to') / k),
        spg: r1(s('stl') / k), bpg: r1(s('blk') / k), fgPct: r1(pct(s('fgm'), s('fga'))), fg3Pct: r1(pct(s('fg3m'), s('fg3a'))),
        ftPct: r1(pct(s('ftm'), s('fta'))), ts: r1(pct(s('pts'), 2 * (s('fga') + 0.44 * s('fta'))))
      };
    };
    const isConf = r => /league/i.test((games[r.g] || {}).type || '');
    const both = r => { const g = games[r.g]; return !!(g && g.us && g.them && g.them.pts != null); };
    const won = r => both(r) && games[r.g].us.pts > games[r.g].them.pts;
    out.splits = {
      last5: split(played.slice(-5)), conf: split(played.filter(isConf)),
      home: split(played.filter(r => (games[r.g] || {}).home === true)), away: split(played.filter(r => (games[r.g] || {}).home === false)),
      wins: split(played.filter(won)), losses: split(played.filter(r => both(r) && !won(r))),
      starter: split(played.filter(r => r.starter)), bench: split(played.filter(r => !r.starter))
    };
    const high = k => played.reduce((b, r) => (r[k] > (b ? b[k] : -1) ? r : b), null);
    out.highs = {};
    ['pts', 'reb', 'a', 'stl', 'blk', 'fg3m'].forEach(k => {
      const r = high(k);
      if (r && r[k] > 0) { const g = games[r.g] || {}; out.highs[k] = { v: r[k], opp: g.opp || '', date: g.date || '' }; }
    });
    out.doubleDoubles = played.filter(r => [r.pts, r.reb, r.a, r.stl, r.blk].filter(v => v >= 10).length >= 2).length;
  }
  return out;
}

function run() {
  let data;
  try { data = JSON.parse(fs.readFileSync(DATA, 'utf-8')); } catch (e) { console.warn('build_cw_stats: no data file, skipped.'); return; }
  const teams = {};
  const players = [];

  for (const [slug, team] of Object.entries(data)) {
    if (!team || !Array.isArray(team.playerStats)) continue;
    let g = null;
    try { g = JSON.parse(fs.readFileSync(path.join(GAMES, slug + '.json'), 'utf-8')); } catch (e) {}
    const games = (g && g.games) || [];
    const confGames = games.filter(x => /league/i.test(x.type || ''));
    const twoSided = games.filter(x => x.us && x.them && x.them.fga);
    const [cw, cl] = wl(team.recordSummary && team.recordSummary.conf);
    const [ow, ol] = wl(team.recordSummary && team.recordSummary.overall);
    const all = teamLine(games);
    const conf = teamLine(confGames);
    // Win % uses the official records (games without a box score still count).
    if (all) all.winPct = ow + ol ? r3(ow / (ow + ol)) : all.winPct;
    if (conf) conf.winPct = cw + cl ? r3(cw / (cw + cl)) : conf.winPct;
    teams[slug] = {
      name: NAMES[slug] || team.usportsName, short: team.usportsName, coach: team.headCoach || '',
      conf: `${cw}-${cl}`, overall: `${ow}-${ol}`, boxGames: twoSided.length, confBoxGames: confGames.filter(x => x.them && x.them.fga).length,
      scope: { all, conf }
    };
    const rosterBy = new Map((team.roster || []).map(p => [String(p.name).toLowerCase().trim(), p]));
    for (const ps of team.playerStats) {
      const ro = rosterBy.get(String(ps.name).toLowerCase().trim()) || {};
      const log = g && g.logs ? g.logs[ps.name] : null;
      players.push(Object.assign({
        team: slug, name: ps.name, num: ro.number || '', pos: ro.pos || '', ht: ro.ht || '', elig: ro.elig || '',
        hometown: ro.hometown || '', school: ro.school || ''
      }, playerLine(ps, team, log, g && g.fields, games)));
    }
  }

  // Team ranks (all games and conference games), 1 = best in Canada West.
  for (const sc of ['all', 'conf']) {
    const items = Object.entries(teams).filter(([, t]) => t.scope[sc]).map(([id, t]) => ({ id, v: t.scope[sc] }));
    for (const key of Object.keys(TEAM_METRICS)) {
      const { ranks, count } = rankAll(items, key, TEAM_LOWER.has(key));
      items.forEach(it => {
        const t = teams[it.id].scope[sc];
        (t.ranks = t.ranks || {})[key] = ranks[it.id] || null;
        t.rankOf = count;
      });
    }
  }

  // Player ranks among qualified players: played half his team's games, 10+ minutes a game.
  const teamGp = slug => { const t = data[slug] && data[slug].teamTotals; return n(t && t.gp) || Math.max(0, ...data[slug].playerStats.map(p => n(p.gp))); };
  players.forEach(p => { p.qualified = p.gp >= Math.max(1, Math.ceil(teamGp(p.team) / 2)) && (p.mpg || 0) >= 10; });
  const qual = players.filter(p => p.qualified);
  for (const key of Object.keys(PLAYER_METRICS)) {
    const pool = qual.filter(p => !PCT_MIN[key] || (p.gp && p[PCT_MIN[key][0]] / p.gp >= PCT_MIN[key][1]));
    const items = pool.map(p => ({ id: p.team + '|' + p.name, v: p }));
    const { ranks, count } = rankAll(items, key, PLAYER_LOWER.has(key));
    pool.forEach(p => { (p.ranks = p.ranks || {})[key] = [ranks[p.team + '|' + p.name], count]; });
  }
  // Team rank (within his own roster) for the main counting stats.
  for (const slug of Object.keys(teams)) {
    const mine = players.filter(p => p.team === slug && p.gp > 0);
    ['ppg', 'rpg', 'apg', 'spg', 'bpg', 'mpg'].forEach(key => {
      const { ranks } = rankAll(mine.map(p => ({ id: p.name, v: p })), key, false);
      mine.forEach(p => { (p.teamRanks = p.teamRanks || {})[key] = ranks[p.name] || null; });
    });
  }

  // Splits and season highs are only needed on the player page: one small file per team.
  if (!fs.existsSync(PLAYERS_DIR)) fs.mkdirSync(PLAYERS_DIR, { recursive: true });
  for (const slug of Object.keys(teams)) {
    const detail = {};
    players.filter(p => p.team === slug).forEach(p => {
      if (p.splits || p.highs) detail[p.name] = { splits: p.splits, highs: p.highs, doubleDoubles: p.doubleDoubles || 0 };
      delete p.splits; delete p.highs;
    });
    fs.writeFileSync(path.join(PLAYERS_DIR, slug + '.json'), JSON.stringify(detail), 'utf-8');
  }

  const out = {
    updatedAt: new Date().toISOString(),
    season: (data.macewan && data.macewan.season) || '2026-27',
    qualifier: 'Qualified players: played at least half of his team\'s games and 10+ minutes a game. Shooting % ranks also need 3+ FG, 1.5+ 3PT or 1.5+ FT attempts a game.',
    teamMetrics: TEAM_METRICS, teamLower: [...TEAM_LOWER], teamNeutral: [...TEAM_NEUTRAL],
    playerMetrics: PLAYER_METRICS, playerLower: [...PLAYER_LOWER], playerNeutral: [...PLAYER_NEUTRAL],
    teams, players
  };
  fs.writeFileSync(OUT, JSON.stringify(out), 'utf-8');
  console.log(`✅ Wrote ${OUT}: ${Object.keys(teams).length} teams, ${players.length} players (${qual.length} qualified)`);
}

if (require.main === module) run();
module.exports = { run, teamLine, playerLine };
