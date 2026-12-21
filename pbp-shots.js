/* Shot profile by lineup, from a school's Sidearm play-by-play (David, Dec 2026).

   GriffinShots.compute(parsed) takes GriffinPBP.parseDoc/parseHTML output (pbp-import.js)
   and returns, for every MacEwan five-man unit that played, its seconds on the floor plus
   what it did on offence (our shots) and on defence (the shots it allowed):
     shot mix   rim (LAYUP / DUNK / TIPIN), other paint shots (scorer's "in the paint" note),
                mid-range (JUMPER / HOOK / FADEAWAY outside the paint), threes (3PTR), and
                "unknown" (a scorer who wrote no shot type: "GOOD by WILMES,DAVID")
     free throws, turnovers, offensive / defensive rebounds, and points from the scorer's
     notes: fast break, 2nd chance, from turnover.

   Free throws are credited to the fives on the floor when the FOUL was called: subs made
   before or between the free throws (common at the line) don't move the points to the
   players coming in.

   Players are keyed by surname in capitals (the play-by-play writes "IGBINYEMI,FAVOUR");
   `names` maps each key to the box score's full name. Exposes window.GriffinShots. */
(function (root) {
  'use strict';

  const VERSION = 1;
  const FIELDS = ['pts', 'fga', 'fgm', 'rimA', 'rimM', 'pntA', 'pntM', 'midA', 'midM', 'unkA', 'unkM',
    'tpA', 'tpM', 'fta', 'ftm', 'to', 'oreb', 'dreb', 'fb', 'sc', 'pot'];
  const NF = FIELDS.length;
  const IX = {}; FIELDS.forEach((f, i) => { IX[f] = i; });

  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const keyOf = n => clean(n).toUpperCase().split(',')[0].replace(/[^A-Z]/g, '');
  const lev = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  const firstLast = n => { const s = clean(n); if (!s.includes(',')) return s; const [l, f] = s.split(','); return clean(f) + ' ' + clean(l); };
  const title = s => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

  function compute(parsed, opts) {
    opts = opts || {};
    const usRe = opts.usMatch || /macewan/i;
    const usT = parsed.teams.find(t => usRe.test(t.name));
    const thT = parsed.teams.find(t => t !== usT);
    if (!usT || !thT) throw new Error('Could not find both teams in the box score.');

    /* Our roster keys; play-by-play typos ("ZIOLKOWSI") are matched to the closest box score surname. */
    const names = {};
    usT.players.forEach(p => { names[keyOf(p.name)] = firstLast(p.name); });
    const usKeys = Object.keys(names);
    const usKey = raw => {
      const k = keyOf(raw);
      if (!k || names[k]) return k;
      const close = usKeys.filter(x => lev(x, k) <= 2);
      return close.length === 1 ? close[0] : k;
    };

    /* Which column is ours: the side whose plays name our players. */
    const rows = parsed.periods.flatMap(p => p.rows);
    const ours = side => rows.filter(r => r.side === side && / BY /i.test(r.text) && names[usKey(r.text.split(/ BY /i)[1])]).length;
    const usSide = ours('R') > ours('L') ? 'R' : 'L';

    const on = {
      us: new Set(usT.players.filter(p => p.starter).map(p => keyOf(p.name))),
      th: new Set(thT.players.filter(p => p.starter).map(p => keyOf(p.name)))
    };
    const units = {};
    const unit = k => units[k] || (units[k] = new Array(1 + 2 * NF).fill(0));
    const curKey = () => [...on.us].sort().join('|');
    const warnings = [];
    const tot = { us: 0, th: 0 };
    let ftKey = null;

    parsed.periods.forEach(per => {
      let last = per.p <= 4 ? 600 : 300;
      per.rows.forEach(r => {
        const m = String(r.t).match(/(\d{1,2}):(\d{2})/);
        if (m) {
          const t = +m[1] * 60 + +m[2];
          if (last - t > 0) unit(curKey())[0] += last - t;
          last = t;
        }
        const side = r.side === usSide ? 'us' : 'th';
        const flags = [];
        const txt = clean(r.text).toUpperCase().replace(/\(([^)]*)\)/g, (_, f) => { flags.push(f.toLowerCase()); return ''; }).trim();
        const mm = txt.match(/^(.*?)\s+BY\s+(.+)$/);
        const what = mm ? clean(mm[1]) : txt;
        const who = mm ? (side === 'us' ? usKey(mm[2]) : keyOf(mm[2])) : '';
        if (/^SUB IN/.test(what)) { if (who) on[side].add(who); return; }
        if (/^SUB OUT/.test(what)) { on[side].delete(who); return; }

        const isFT = /^(GOOD|MISS)\s+FT\b/.test(what);
        if (/^FOUL/.test(what)) ftKey = curKey();
        else if (!isFT && !/^TIMEOUT/.test(what)) ftKey = null;

        /* A player who makes a play without a logged check-in: put him back on if a spot is open. */
        if (who && who !== 'TEAM' && !isFT && !/^(FOUL|TIMEOUT)/.test(what) && !on[side].has(who)) {
          if (on[side].size < 5) on[side].add(who);
          if (side === 'us') warnings.push('Q' + per.p + ' ' + r.t + ': ' + (names[who] || who) + ' made a play without a logged check-in.');
        }

        const row = unit(isFT && ftKey ? ftKey : curKey());
        const base = 1 + (side === 'us' ? 0 : NF);
        const inc = (f, n) => { row[base + IX[f]] += (n == null ? 1 : n); };
        let pts = 0;
        if (/^(GOOD|MISS)/.test(what)) {
          const made = /^GOOD/.test(what);
          if (isFT) { inc('fta'); if (made) { inc('ftm'); pts = 1; } }
          else {
            const three = /3PTR/.test(what), rim = /LAYUP|DUNK|TIPIN/.test(what);
            const paint = flags.some(f => /paint/.test(f)), jump = /JUMPER|HOOK|FADEAWAY/.test(what);
            const c = three ? 'tp' : rim ? 'rim' : paint ? 'pnt' : jump ? 'mid' : 'unk';
            inc('fga'); inc(c + 'A');
            if (made) { inc('fgm'); inc(c + 'M'); pts = three ? 3 : 2; }
          }
        } else if (/^REBOUND OFF/.test(what)) inc('oreb');
        else if (/^REBOUND DEF/.test(what)) inc('dreb');
        else if (/^TURNOVE?R/.test(what)) inc('to');
        if (pts) {
          tot[side] += pts;
          inc('pts', pts);
          if (flags.some(f => /fast/.test(f))) inc('fb', pts);
          if (flags.some(f => /2nd|second/.test(f))) inc('sc', pts);
          if (flags.some(f => /turnover/.test(f))) inc('pot', pts);
        }
        if (side === 'us' && on.us.size !== 5 && warnings.length < 50)
          warnings.push('Q' + per.p + ' ' + r.t + ': ' + on.us.size + ' Griffins on the floor in the log.');
      });
      if (last > 0) unit(curKey())[0] += last;
    });

    Object.keys(names).forEach(k => { if (names[k] === names[k].toUpperCase()) names[k] = title(names[k]); });
    return {
      v: VERSION, date: parsed.date, opponent: thT.name,
      box: { us: usT.pts, th: thT.pts }, tot, names, units,
      warnings: warnings.slice(0, 12), nWarnings: warnings.length
    };
  }

  /* Sum unit rows into one: rows are [secs, ...offence, ...defence]. */
  function sum(rowsList) {
    const out = new Array(1 + 2 * NF).fill(0);
    rowsList.forEach(r => { for (let i = 0; i < out.length; i++) out[i] += r[i] || 0; });
    return out;
  }

  /* Rates for one side of a summed row. side 'o' = our shots, 'd' = shots allowed. */
  function rates(row, side) {
    const g = (s, f) => row[1 + (s === 'o' ? 0 : NF) + IX[f]];
    const s = side, t = side === 'o' ? 'd' : 'o';
    const poss = x => g(x, 'fga') - g(x, 'oreb') + g(x, 'to') + 0.44 * g(x, 'fta');
    const P = (poss('o') + poss('d')) / 2;
    const fga = g(s, 'fga');
    const pct = (a, b) => (b ? 100 * a / b : null);
    return {
      min: row[0] / 60, poss: P,
      ppp100: P ? 100 * g(s, 'pts') / P : null,
      efg: pct(g(s, 'fgm') + 0.5 * g(s, 'tpM'), fga),
      rimShare: pct(g(s, 'rimA'), fga), rimPct: pct(g(s, 'rimM'), g(s, 'rimA')),
      pntShare: pct(g(s, 'pntA'), fga), pntPct: pct(g(s, 'pntM'), g(s, 'pntA')),
      midShare: pct(g(s, 'midA'), fga), midPct: pct(g(s, 'midM'), g(s, 'midA')),
      tpShare: pct(g(s, 'tpA'), fga), tpPct: pct(g(s, 'tpM'), g(s, 'tpA')),
      unkShare: pct(g(s, 'unkA'), fga),
      ftRate: pct(g(s, 'fta'), fga),
      toPct: P ? 100 * g(s, 'to') / P : null,
      orebPct: pct(g(s, 'oreb'), g(s, 'oreb') + g(t, 'dreb')),
      sc100: P ? 100 * g(s, 'sc') / P : null,
      fb100: P ? 100 * g(s, 'fb') / P : null,
      pot100: P ? 100 * g(s, 'pot') / P : null,
      pts: g(s, 'pts'), fgaN: fga
    };
  }

  const api = { VERSION, FIELDS, compute, sum, rates, keyOf };
  root.GriffinShots = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
