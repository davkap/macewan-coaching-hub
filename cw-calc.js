// Canada West stats formulas, shared by the build (scripts/build_cw_stats.js, season numbers)
// and the browser (team-stats.html, any weekend or set of weekends) so both always agree.
// Works in Node (require) and in the page (window.GriffinCWCalc). Public U Sports box-score
// data only: never Synergy.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GriffinCWCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')); return isNaN(x) ? 0 : x; };
  const ma = s => { const m = String(s || '').match(/(\d+)\s*-\s*(\d+)/); return m ? [+m[1], +m[2]] : [0, 0]; };
  const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
  const r3 = x => (x == null || !isFinite(x) ? null : Math.round(x * 1000) / 1000);
  const pct = (m, a) => (a ? 100 * m / a : null);

  // ---- Team metrics (higher is better unless in TEAM_LOWER) ----
  const TEAM_METRICS = {
    winPct: 'Win %', ppg: 'Points', oppPpg: 'Opp points', margin: 'Point margin',
    fgmPg: 'FG made', fgaPg: 'FG attempts', fgPct: 'FG%', fg3mPg: '3P made', fg3aPg: '3P attempts', fg3Pct: '3P%', ftPct: 'FT%',
    efg: 'eFG%', ts: 'TS%', fg3aRate: '3PA rate', ftRate: 'FT rate',
    rpg: 'Rebounds', orpg: 'Off reb', drpg: 'Def reb', orebPct: 'OREB%', drebPct: 'DREB%',
    apg: 'Assists', astRate: 'AST% (of FGM)', topg: 'Turnovers', tovPct: 'TOV%', astTo: 'AST/TO',
    spg: 'Steals', bpg: 'Blocks', pfpg: 'Fouls',
    pace: 'Pace (poss/40)', ortg: 'Off rating', drtg: 'Def rating', net: 'Net rating',
    oppFgPct: 'Opp FG%', oppFg3Pct: 'Opp 3P%', oppEfg: 'Opp eFG%', oppTovPct: 'Forced TOV%', oppFtRate: 'Opp FT rate', oppFg3aRate: 'Opp 3PA rate'
  };
  const TEAM_LOWER = ['oppPpg', 'topg', 'tovPct', 'pfpg', 'drtg', 'oppFgPct', 'oppFg3Pct', 'oppEfg', 'oppFtRate'];
  // Ranked most-to-least, but not "good" or "bad".
  const TEAM_NEUTRAL = ['pace', 'fg3aRate', 'oppFg3aRate', 'fgaPg', 'fg3aPg'];

  const KEYS = ['mins', 'fgm', 'fga', 'fg3m', 'fg3a', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'a', 'to', 'stl', 'blk', 'pf', 'pts'];
  function sumGames(games, side) {
    const t = {};
    KEYS.forEach(k => { t[k] = 0; });
    games.forEach(g => KEYS.forEach(k => { t[k] += (g[side] && g[side][k]) || 0; }));
    return t;
  }
  const possOf = t => t.fga - t.oreb + t.to + 0.44 * t.fta;
  // Only games with both teams' box scores (exhibitions vs NCAA / other teams have one side only).
  const twoSided = g => !!(g && g.us && g.them && g.them.fga);

  function teamLine(allGames) {
    const games = allGames.filter(twoSided);
    const gp = games.length;
    if (!gp) return null;
    const us = sumGames(games, 'us'), th = sumGames(games, 'them');
    const wins = games.filter(g => g.us.pts > g.them.pts).length;
    const poss = (possOf(us) + possOf(th)) / 2;
    const fortyMinPeriods = (us.mins || gp * 200) / 200;               // team minutes / 200 = 40-minute games
    return {
      gp, w: wins, l: gp - wins, winPct: r3(wins / gp),
      ppg: r1(us.pts / gp), oppPpg: r1(th.pts / gp), margin: r1((us.pts - th.pts) / gp),
      fgPct: r1(pct(us.fgm, us.fga)), fg3Pct: r1(pct(us.fg3m, us.fg3a)), ftPct: r1(pct(us.ftm, us.fta)),
      efg: r1(pct(us.fgm + 0.5 * us.fg3m, us.fga)), ts: r1(pct(us.pts, 2 * (us.fga + 0.44 * us.fta))),
      fgmPg: r1(us.fgm / gp), fgaPg: r1(us.fga / gp), fg3mPg: r1(us.fg3m / gp), fg3aPg: r1(us.fg3a / gp), fg3aRate: r1(pct(us.fg3a, us.fga)), ftRate: r1(pct(us.fta, us.fga)),
      rpg: r1(us.reb / gp), orpg: r1(us.oreb / gp), drpg: r1(us.dreb / gp),
      orebPct: r1(pct(us.oreb, us.oreb + th.dreb)), drebPct: r1(pct(us.dreb, us.dreb + th.oreb)),
      apg: r1(us.a / gp), astRate: r1(pct(us.a, us.fgm)), topg: r1(us.to / gp), tovPct: r1(pct(us.to, poss)),
      astTo: us.to ? Math.round(100 * us.a / us.to) / 100 : null,
      spg: r1(us.stl / gp), bpg: r1(us.blk / gp), pfpg: r1(us.pf / gp),
      pace: r1(poss / fortyMinPeriods), ortg: r1(100 * us.pts / poss), drtg: r1(100 * th.pts / poss), net: r1(100 * (us.pts - th.pts) / poss),
      oppFgPct: r1(pct(th.fgm, th.fga)), oppFg3Pct: r1(pct(th.fg3m, th.fg3a)), oppEfg: r1(pct(th.fgm + 0.5 * th.fg3m, th.fga)),
      oppTovPct: r1(pct(th.to, poss)), oppFtRate: r1(pct(th.fta, th.fga)), oppFg3aRate: r1(pct(th.fg3a, th.fga)),
      poss: Math.round(poss / gp)
    };
  }

  // Rank 1 = best. Ties share a rank.
  function rankAll(items, key, lowerIsBetter) {
    const vals = items.filter(it => it.v[key] != null);
    vals.sort((a, b) => (lowerIsBetter ? a.v[key] - b.v[key] : b.v[key] - a.v[key]));
    const out = {};
    vals.forEach((it, i) => {
      const prev = vals[i - 1];
      out[it.id] = prev && prev.v[key] === it.v[key] ? out[prev.id] : i + 1;
    });
    return { ranks: out, count: vals.length };
  }

  // ---- Player metrics ----
  const PLAYER_METRICS = {
    ppg: 'Points', rpg: 'Rebounds', apg: 'Assists', spg: 'Steals', bpg: 'Blocks', topg: 'Turnovers', mpg: 'Minutes',
    orpg: 'Off reb', drpg: 'Def reb', fgmPg: 'FG made', fgaPg: 'FG attempts', fgPct: 'FG%', fg3mPg: '3P made', fg3aPg: '3P attempts',
    fg3Pct: '3P%', ftPct: 'FT%', ftaPg: 'FTA',
    efg: 'eFG%', ts: 'TS%', usg: 'Usage %', astPct: 'AST%', orebPct: 'OREB%', drebPct: 'DREB%', stlPct: 'STL%', blkPct: 'BLK%',
    astTo: 'AST/TO', gmsc: 'Game Score', pts40: 'Pts / 40', reb40: 'Reb / 40', ast40: 'Ast / 40', fg3aRate: '3PA rate', ftRate: 'FT rate'
  };
  const PLAYER_LOWER = ['topg'];
  const PLAYER_NEUTRAL = ['fg3aRate', 'ftRate', 'mpg', 'fgaPg', 'fg3aPg'];
  // Shooting % ranks need volume (per game): FG 3 att, 3P 1.5 att, FT 1.5 att.
  const PCT_MIN = { fgPct: ['fga', 3], efg: ['fga', 3], ts: ['fga', 3], fg3Pct: ['fg3a', 1.5], ftPct: ['fta', 1.5] };

  // A player's line from his totals. tt = his team's totals (mins, fgm, fga, fta, to) over the same games.
  function playerTotalsLine(s, tt) {
    const gp = s.gp, min = s.min;
    const { fgm, fga, fg3m, fg3a, ftm, fta, oreb, dreb, reb, a, to, stl, blk, pf, pts } = s;
    const per = v => (gp ? r1(v / gp) : null);
    const p40 = v => (min ? r1(40 * v / min) : null);
    const tMin = tt.mins || 0;
    const usg = min && tMin ? 100 * (fga + 0.44 * fta + to) * (tMin / 5) / (min * (tt.fga + 0.44 * tt.fta + tt.to)) : null;
    const astPct = min && tMin ? 100 * a / ((min / (tMin / 5)) * tt.fgm - fgm) : null;
    const gmsc = gp ? (pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * oreb + 0.3 * dreb + stl + 0.7 * a + 0.7 * blk - 0.4 * pf - to) / gp : null;
    return {
      gp, gs: s.gs || 0, min, mpg: per(min), pts, ppg: per(pts), reb, rpg: per(reb), orpg: per(oreb), drpg: per(dreb),
      a, apg: per(a), to, topg: per(to), stl, spg: per(stl), blk, bpg: per(blk), pf, pfpg: per(pf),
      fgm, fga, fg3m, fg3a, ftm, fta, oreb, dreb,
      fgPct: r1(pct(fgm, fga)), fg3Pct: r1(pct(fg3m, fg3a)), ftPct: r1(pct(ftm, fta)), fgmPg: per(fgm), fgaPg: per(fga), fg3mPg: per(fg3m), fg3aPg: per(fg3a), ftaPg: per(fta),
      efg: r1(pct(fgm + 0.5 * fg3m, fga)), ts: r1(pct(pts, 2 * (fga + 0.44 * fta))),
      fg3aRate: r1(pct(fg3a, fga)), ftRate: r1(pct(fta, fga)),
      astTo: to ? Math.round(100 * a / to) / 100 : null,
      usg: r1(usg), astPct: astPct != null && astPct >= 0 ? r1(astPct) : null, gmsc: r1(gmsc),
      pts40: p40(pts), reb40: p40(reb), ast40: p40(a)
    };
  }

  // Rebound / steal / block rates from the games a player played (rows from his box-score game log).
  function playerRates(played, games) {
    let tm = 0, pm = 0, tOreb = 0, tDreb = 0, oOreb = 0, oDreb = 0, oPoss = 0, oFga = 0, o3a = 0;
    const sum = k => played.reduce((t, r) => t + (r[k] || 0), 0);
    played.forEach(r => {
      const g = games[r.g];
      if (!twoSided(g)) return;
      pm += r.mins; tm += g.us.mins || 200; tOreb += g.us.oreb; tDreb += g.us.dreb; oOreb += g.them.oreb; oDreb += g.them.dreb;
      oPoss += possOf(g.them); oFga += g.them.fga; o3a += g.them.fg3a;
    });
    if (!pm || !tm) return {};
    const share = (tm / 5) / pm;
    return {
      orebPct: r1(100 * sum('oreb') * share / (tOreb + oDreb)),
      drebPct: r1(100 * sum('dreb') * share / (tDreb + oOreb)),
      stlPct: r1(100 * sum('stl') * share / oPoss),
      blkPct: r1(100 * sum('blk') * share / (oFga - o3a))
    };
  }

  // ---- Any set of games (weekends) ----
  // Monday of the game's week (weekends grouped Mon–Sun, as in the MacEwan Database).
  function weekKey(ymd) {
    const t = new Date(String(ymd).slice(0, 10) + 'T12:00:00Z');
    if (isNaN(t)) return '';
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  }
  const isConf = g => /league/i.test((g && g.type) || '');

  // files: { slug: data/games/<slug>.json }. keep(game) picks the games.
  // Returns { teams: { slug: line+ranks }, players: [line+ranks], teamGames: { slug: n } } shaped like cw-stats.json.
  function compute(files, keep) {
    const teams = {}, players = [];
    Object.keys(files).forEach(slug => {
      const f = files[slug];
      if (!f || !Array.isArray(f.games)) return;
      const games = f.games;
      const picked = games.map(keep);
      const tg = games.filter((g, i) => picked[i]);
      const line = teamLine(tg);
      if (!line) return;
      teams[slug] = line;
      const tt = sumGames(tg.filter(twoSided), 'us');
      const fields = f.fields || [];
      Object.keys(f.logs || {}).forEach(name => {
        const rows = f.logs[name].map(r => { const o = {}; fields.forEach((k, i) => { o[k] = r[i]; }); return o; })
          .filter(r => picked[r.g] && twoSided(games[r.g]));
        const played = rows.filter(r => r.mins > 0);
        if (!played.length) return;
        const s = { gp: played.length, gs: played.filter(r => r.starter).length, min: 0 };
        ['fgm', 'fga', 'fg3m', 'fg3a', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'a', 'to', 'stl', 'blk', 'pf', 'pts'].forEach(k => { s[k] = 0; });
        played.forEach(r => { s.min += r.mins || 0; Object.keys(s).forEach(k => { if (k !== 'gp' && k !== 'gs' && k !== 'min') s[k] += r[k] || 0; }); });
        players.push(Object.assign({ team: slug, name }, playerTotalsLine(s, tt), playerRates(played, games)));
      });
    });
    const items = Object.keys(teams).map(id => ({ id, v: teams[id] }));
    Object.keys(TEAM_METRICS).forEach(key => {
      const { ranks, count } = rankAll(items, key, TEAM_LOWER.indexOf(key) >= 0);
      items.forEach(it => { (it.v.ranks = it.v.ranks || {})[key] = ranks[it.id] || null; it.v.rankOf = count; });
    });
    // Qualified: played half his team's games in these weekends and 10+ minutes a game.
    players.forEach(p => { p.qualified = p.gp >= Math.max(1, Math.ceil(teams[p.team].gp / 2)) && (p.mpg || 0) >= 10; });
    const qual = players.filter(p => p.qualified);
    Object.keys(PLAYER_METRICS).forEach(key => {
      const pool = qual.filter(p => !PCT_MIN[key] || (p.gp && p[PCT_MIN[key][0]] / p.gp >= PCT_MIN[key][1]));
      const { ranks, count } = rankAll(pool.map(p => ({ id: p.team + '|' + p.name, v: p })), key, PLAYER_LOWER.indexOf(key) >= 0);
      pool.forEach(p => { (p.ranks = p.ranks || {})[key] = [ranks[p.team + '|' + p.name], count]; });
    });
    return { teams, players };
  }

  return {
    n, ma, r1, r3, pct, KEYS, sumGames, possOf, twoSided, teamLine, rankAll, playerTotalsLine, playerRates,
    TEAM_METRICS, TEAM_LOWER, TEAM_NEUTRAL, PLAYER_METRICS, PLAYER_LOWER, PLAYER_NEUTRAL, PCT_MIN,
    weekKey, isConf, compute
  };
});
