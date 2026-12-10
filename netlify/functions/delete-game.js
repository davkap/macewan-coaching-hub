// Deletes a game from the MacEwan Database on the server, for every coach.
//
//   GET                         anyone: the list of deleted games
//                               { success, deleted: [{ gameId, at, opponent, date }] }
//   POST { gameId, opponent?, date? }   admin only (X-Staff-Token from verify-access.js)
//
// A game can live in three places, and all three are cleaned:
//   - macewan_lineup_games   the Lineup Logger's saved games (5-man stints)
//   - game_offense_events / game_defense_events   the old Offense/Defense Loggers' plays
//   - st_report_<gameId>__<trackerId>   each Shot Tracker phone's report
//
// Phones and laptops keep their own copies, and the Lineup Logger re-sends its
// whole list, so a deleted game could come back. The Database therefore also
// reads the deleted list (kept in its own Blobs store, "hub-deletions", which
// the public save-content function can't overwrite) and hides any copy saved
// before the deletion. A game tracked again after it was deleted shows up again.
const { getStore, connectLambda } = require('@netlify/blobs');
const staffToken = require('./lib/staff-token');

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const reply = (statusCode, body) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

const LIST_KEY = 'deleted_games';
const MAX_KEPT = 500;
const str = (v, max) => String(v == null ? '' : v).slice(0, max);

function headerToken(event) {
  const h = event.headers || {};
  return h['x-staff-token'] || h['X-Staff-Token'] || '';
}

async function readJSON(store, key, fallback) {
  const v = await store.get(key);
  if (v == null) return fallback;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}

async function readDeleted() {
  return readJSON(getStore('hub-deletions'), LIST_KEY, []);
}

exports.handler = async function (event) {
  try { connectLambda(event); } catch (e) {}

  if (event.httpMethod === 'GET') {
    try {
      return reply(200, { success: true, deleted: await readDeleted() });
    } catch (e) {
      return reply(500, { success: false, message: 'Could not read the deleted games list.' });
    }
  }
  if (event.httpMethod !== 'POST') return reply(405, { success: false, message: 'Method Not Allowed' });

  if (!staffToken.check(headerToken(event), ['admin'])) {
    return reply(401, { success: false, message: 'Only the Admin / Head Coach login can delete games.' });
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
  const gameId = str(body.gameId, 160);
  if (!/^[A-Za-z0-9_.\-]{3,160}$/.test(gameId)) {
    return reply(400, { success: false, message: 'That game id is not valid.' });
  }

  try {
    const store = getStore('coaching-hub-store');
    const removed = { lineupGames: 0, offenseEvents: 0, defenseEvents: 0, reports: 0 };

    const games = await readJSON(store, 'macewan_lineup_games', null);
    if (Array.isArray(games)) {
      const keep = games.filter(g => !g || g.gameId !== gameId);
      removed.lineupGames = games.length - keep.length;
      if (removed.lineupGames) await store.set('macewan_lineup_games', JSON.stringify(keep));
    }

    for (const [key, field] of [['game_offense_events', 'offenseEvents'], ['game_defense_events', 'defenseEvents']]) {
      const list = await readJSON(store, key, null);
      if (!Array.isArray(list)) continue;
      const keep = list.filter(ev => !ev || ev.gameId !== gameId);
      removed[field] = list.length - keep.length;
      if (removed[field]) await store.set(key, JSON.stringify(keep));
    }

    const { blobs } = await store.list({ prefix: 'st_report_' + gameId + '__' });
    for (const b of blobs || []) { await store.delete(b.key); removed.reports++; }

    const del = getStore('hub-deletions');
    const list = (await readJSON(del, LIST_KEY, [])).filter(x => x && x.gameId !== gameId);
    const entry = { gameId, at: Date.now(), opponent: str(body.opponent, 80), date: str(body.date, 20) };
    list.push(entry);
    await del.set(LIST_KEY, JSON.stringify(list.slice(-MAX_KEPT)));

    return reply(200, { success: true, deleted: entry, removed });
  } catch (e) {
    console.error('[delete-game]', e);
    return reply(500, { success: false, message: 'The server could not delete that game. Try again in a minute.' });
  }
};
