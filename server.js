'use strict';
/* server.js — zero-dependency server: static files + JSON API + Server-Sent Events.
   Run:  node server.js     (PORT env var optional, default 3000) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./public/cards.js');
const { Game, GameError } = require('./game.js');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 8;
const ROOM_TTL = 1000 * 60 * 60 * 8; // rooms vanish after 8 idle hours
const rooms = new Map();

const rid = (n) => crypto.randomBytes(n).toString('base64url').slice(0, n);
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[crypto.randomInt(A.length)];
    if (!rooms.has(c)) return c;
  }
}
const clean = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

function makePlayer(name, bot) {
  return { id: rid(6), secret: rid(16), name, bot: !!bot, auto: false, sse: new Set() };
}
const connected = (p) => p.bot || p.sse.size > 0;

/* ---------- views ---------- */
function view(room, pid) {
  const g = room.game;
  const gv = g ? g.view(pid) : null;
  return {
    code: room.code, phase: room.game ? 'game' : 'lobby', hostId: room.hostId, you: pid || null, spectator: !pid,
    max: MAX_PLAYERS, menu: room.menu, issues: C.validateMenu(room.menu, room.players.length),
    players: room.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot, auto: p.auto, online: connected(p) })),
    game: gv,
  };
}
function send(res, view) { res.write('event: state\ndata: ' + JSON.stringify(view) + '\n\n'); }
function broadcast(room) {
  room.touched = Date.now();
  for (const p of room.players) for (const res of p.sse) send(res, view(room, p.id));
  for (const res of room.watchers) send(res, view(room, null));
  scheduleBots(room);
}

/* ---------- bots / auto-play for players who dropped ---------- */
function scheduleBots(room) {
  if (room.botTimer || !room.game) return;
  const g = room.game;
  const bots = room.players.filter((p) => p.bot || (p.auto && !p.sse.size));
  if (!bots.length || !['pick', 'tasks'].includes(g.phase)) return;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.game) return;
    let moved = false;
    for (const p of bots) { try { moved = room.game.botMove(p.id) || moved; } catch (e) { /* ignore */ } }
    if (moved) broadcast(room);
  }, 900 + Math.random() * 1200);
}

/* ---------- actions ---------- */
function act(room, player, body) {
  const g = room.game;
  const isHost = player.id === room.hostId;
  const need = (c, m) => { if (!c) throw new GameError(m); };
  switch (body.type) {
    case 'menu': {
      need(isHost && !g, 'Only the host can change the menu in the lobby');
      const ids = Array.isArray(body.menu) ? body.menu.filter((id) => C.BY_ID[id] && !C.LOCKED.includes(id)) : [];
      room.menu = ids;
      break;
    }
    case 'random': need(isHost && !g, 'Host only'); room.menu = C.randomMenu(room.players.length); break;
    case 'addBot': {
      need(isHost && !g, 'Host only');
      need(room.players.length < MAX_PLAYERS, 'Room is full');
      const names = ['Wasabi', 'Nori', 'Miso', 'Ebi', 'Tako', 'Ikura', 'Unagi', 'Uni'];
      const taken = new Set(room.players.map((p) => p.name));
      const nm = names.find((n) => !taken.has(n + ' 🤖')) || 'Bot' + rid(2);
      room.players.push(makePlayer(nm + ' 🤖', true));
      break;
    }
    case 'kick': {
      need(isHost, 'Host only');
      need(!g, 'You can’t remove players mid-game — use auto-play instead');
      const t = room.players.find((p) => p.id === body.pid);
      need(t && t.id !== room.hostId, 'No such player');
      t.sse.forEach((r) => { send(r, Object.assign(view(room, null), { kicked: true })); r.end(); });
      room.players = room.players.filter((p) => p !== t);
      break;
    }
    case 'autoplay': {
      need(isHost, 'Host only');
      const t = room.players.find((p) => p.id === body.pid);
      need(t, 'No such player');
      t.auto = !!body.on;
      break;
    }
    case 'start': {
      need(isHost && !g, 'Host only');
      need(room.players.length >= 2, 'You need at least 2 players (add a bot to try it out!)');
      const issues = C.validateMenu(room.menu, room.players.length);
      need(!issues.length, issues[0]);
      room.game = new Game(room.players.map((p) => p.id), room.menu);
      break;
    }
    case 'pick': need(g, 'No game'); player.auto = false; g.pick(player.id, body.uid, body.chop); break;
    case 'unpick': need(g, 'No game'); g.unpick(player.id); break;
    case 'task': need(g, 'No game'); player.auto = false; g.task(player.id, body.choice == null ? null : String(body.choice)); break;
    case 'next': need(g, 'No game'); g.next(); break;
    case 'again': need(g && g.phase === 'gameEnd', 'The game is not finished'); room.game = null; break;
    case 'leave': {
      if (g) { player.auto = true; break; }
      room.players = room.players.filter((p) => p !== player);
      if (player.id === room.hostId) { const h = room.players.find((p) => !p.bot); room.hostId = h ? h.id : null; }
      if (!room.players.some((p) => !p.bot)) rooms.delete(room.code);
      player.sse.forEach((r) => { send(r, Object.assign(view(room, null), { kicked: true })); r.end(); });
      break;
    }
    default: throw new GameError('Unknown action');
  }
}

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function readBody(req) {
  return new Promise((ok, bad) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 20000) { bad(new Error('Too big')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(new Error('Bad JSON')); } });
  });
}
function auth(room, pid, secret) {
  const p = room.players.find((x) => x.id === pid);
  return p && p.secret === secret ? p : null;
}

function join(room, name, body) {
  // rejoin with secret
  if (body.pid) { const p = auth(room, body.pid, body.secret); if (p) return p; }
  name = clean(name);
  if (!name) throw new GameError('Please type a name');
  const same = room.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (room.game) {
    // game running: only allowed to take back a seat whose owner is offline
    if (same && !same.bot && !same.sse.size) { same.secret = rid(16); return same; }
    throw new GameError(same ? 'That name is taken by someone who is online' : 'Game already started. To rejoin, use the exact name you played with.');
  }
  if (same) throw new GameError('That name is already taken in this room');
  if (room.players.length >= MAX_PLAYERS) throw new GameError('Room is full (8 players max)');
  const p = makePlayer(name);
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  return p;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/health') return json(res, 200, { ok: true, rooms: rooms.size });

    if (u.pathname === '/api/create' && req.method === 'POST') {
      const body = await readBody(req);
      const name = clean(body.name);
      if (!name) return json(res, 400, { error: 'Please type a name' });
      const room = { code: newCode(), hostId: null, players: [], menu: C.PRESETS[0].menu.slice(), game: null, watchers: new Set(), touched: Date.now(), botTimer: null };
      const p = makePlayer(name);
      room.players.push(p); room.hostId = p.id;
      rooms.set(room.code, room);
      return json(res, 200, { room: room.code, pid: p.id, secret: p.secret });
    }

    if (u.pathname === '/api/join' && req.method === 'POST') {
      const body = await readBody(req);
      const room = rooms.get(String(body.room || '').toUpperCase());
      if (!room) return json(res, 404, { error: 'No room with that code' });
      const p = join(room, body.name, body);
      broadcast(room);
      return json(res, 200, { room: room.code, pid: p.id, secret: p.secret });
    }

    if (u.pathname === '/api/act' && req.method === 'POST') {
      const body = await readBody(req);
      const room = rooms.get(String(body.room || '').toUpperCase());
      if (!room) return json(res, 404, { error: 'Room not found' });
      const p = auth(room, body.pid, body.secret);
      if (!p) return json(res, 403, { error: 'Not in this room' });
      act(room, p, body);
      if (rooms.has(room.code)) broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (u.pathname === '/api/state') { // one-shot snapshot (used to check a saved seat is still valid)
      const room = rooms.get((u.searchParams.get('room') || '').toUpperCase());
      if (!room) return json(res, 404, { error: 'Room not found' });
      const pid = u.searchParams.get('pid');
      const player = pid ? auth(room, pid, u.searchParams.get('secret')) : null;
      if (pid && !player) return json(res, 403, { error: 'Seat not found' });
      return json(res, 200, view(room, player && player.id));
    }

    if (u.pathname === '/api/events') {
      const room = rooms.get((u.searchParams.get('room') || '').toUpperCase());
      if (!room) { res.writeHead(404); return res.end(); }
      const pid = u.searchParams.get('pid');
      const player = pid ? auth(room, pid, u.searchParams.get('secret')) : null;
      if (pid && !player) { res.writeHead(403); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n');
      const set = player ? player.sse : room.watchers;
      set.add(res);
      send(res, view(room, player && player.id));
      if (player) { player.auto = false; broadcast(room); } // back online: take control again
      const hb = setInterval(() => res.write(': hb\n\n'), 20000);
      req.on('close', () => {
        clearInterval(hb); set.delete(res);
        if (!rooms.has(room.code) || !player) return;
        broadcast(room);
        // dropped mid-game: after 30s a bot plays for them so nobody waits forever; they take over again when they return
        if (room.game) setTimeout(() => {
          if (rooms.has(room.code) && room.game && !player.sse.size && !player.auto) { player.auto = true; broadcast(room); }
        }, 30000).unref();
      });
      return;
    }

    // static
    let f = u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname);
    f = path.normalize(f).replace(/^(\.\.[/\\])+/, '');
    const file = path.join(PUBLIC, f);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  } catch (e) {
    const known = e instanceof GameError;
    if (!known) console.error(e);
    if (!res.headersSent) json(res, known ? 400 : 500, { error: known ? e.message : 'Server error' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.touched > ROOM_TTL) rooms.delete(code);
}, 10 * 60 * 1000).unref();

if (require.main === module) server.listen(PORT, () => console.log('🍣 Sushi party server running on http://localhost:' + PORT));
module.exports = { server, rooms };
