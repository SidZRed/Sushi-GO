'use strict';
/* app.js — the whole browser client. No build step, no frameworks. */
const C = window.SushiCards;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#ff6b81', '#27b5a5', '#f5a623', '#7c6cf0', '#3a9ad9', '#e0567b', '#6bbf4b', '#c9803a'];

/* ---------- state ---------- */
let S = null; // latest view from the server
const params = new URLSearchParams(location.search);
const watchCode = (params.get('watch') || '').toUpperCase();
let sess = null;
try { sess = JSON.parse(localStorage.getItem('sushi.sess') || 'null'); } catch (e) { /* ignore */ }
const ui = { sel: null, chop: false, turnKey: '', modal: null, tab: null, es: null, online: true, dismissed: '', home: { name: localStorage.getItem('sushi.name') || '', code: (params.get('room') || '').toUpperCase() } };
const saveSess = (s) => { sess = s; if (s) localStorage.setItem('sushi.sess', JSON.stringify(s)); else localStorage.removeItem('sushi.sess'); };

/* ---------- network ---------- */
async function api(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  } catch (e) { toast(e.message === 'Failed to fetch' ? 'Can’t reach the server — check your connection' : e.message); return null; }
}
const act = (type, extra) => api('/api/act', Object.assign({ room: sess.room, pid: sess.pid, secret: sess.secret, type }, extra));

function connect() {
  if (ui.es) ui.es.close();
  const code = sess ? sess.room : watchCode;
  if (!code) return;
  const q = sess ? `room=${sess.room}&pid=${sess.pid}&secret=${sess.secret}` : `room=${code}`;
  const es = new EventSource('/api/events?' + q);
  ui.es = es;
  es.addEventListener('state', (ev) => {
    const v = JSON.parse(ev.data);
    ui.online = true;
    if (v.kicked) { leaveLocal('You were removed from the room'); return; }
    S = v; render();
  });
  es.onerror = async () => {
    ui.online = false; render();
    // is the room/seat still there?
    try { const r = await fetch('/api/state?' + q); if (r.status === 404 || r.status === 403) leaveLocal('That room no longer exists'); } catch (e) { /* offline */ }
  };
}
function leaveLocal(msg) {
  if (ui.es) ui.es.close();
  saveSess(null); S = null; ui.modal = null;
  if (location.search) history.replaceState(null, '', location.pathname);
  if (msg) toast(msg);
  render();
}
document.addEventListener('visibilitychange', () => { if (S) render(); if (!document.hidden && ui.es && ui.es.readyState === 2) connect(); });

/* ---------- tiny helpers ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 3200); }
const pname = (id) => { const p = S && S.players.find((x) => x.id === id); return p ? p.name : '?'; };
const pidx = (id) => S.players.findIndex((x) => x.id === id);
const avatar = (id) => `<span class="av" style="background:${COLORS[pidx(id) % COLORS.length]}">${esc([...pname(id)][0] || '?')}</span>`;
const inviteLink = () => location.origin + '/?room=' + S.code;
const watchLink = () => location.origin + '/?watch=' + S.code;
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg || 'Copied!'); }
  catch (e) { prompt('Copy this link:', text); }
}
const you = () => S && S.you;
const isHost = () => S && S.you && S.you === S.hostId;
const g = () => S && S.game;

/* ---------- card rendering ---------- */
const art = (c) => (c.img ? `<img src="${esc(c.img)}" alt="">` : c.emoji);
function cardHTML(c, o = {}) {
  const d = C.BY_ID[c.type];
  const badge = d.badge ? d.badge(c) : '';
  return `<div class="card ${o.cls || ''}" data-uid="${c.uid}" ${o.act ? `data-act="${o.act}"` : ''} style="--bg-c:${c.bg || d.bg}" title="${esc(c.name)}">
    ${badge ? `<span class="badge">${esc(badge)}</span>` : ''}
    <div class="art ${c.type === 'fruit' ? 'two' : ''}">${art(c)}</div>
    <div class="foot"><div class="nm">${esc(c.name)}</div><div class="hint">${esc(d.hint || '')}</div></div></div>`;
}
function miniHTML(c, newSet) {
  const d = C.BY_ID[c.type];
  const badge = d.badge ? d.badge(c) : '';
  const cls = [c.wasabi ? 'wz' : '', c.type === 'wasabi' ? (c.used ? 'used' : 'free') : '', newSet && newSet.has(c.uid) ? 'new' : '', c.type === 'fruit' ? 'fruit' : ''].join(' ');
  return `<div class="mini ${cls}" style="--bg-c:${c.bg || d.bg}" title="${esc(c.name)}${c.wasabi ? ' (on wasabi ×3)' : ''}">${art(c)}${badge && c.type !== 'fruit' ? `<span class="b">${esc(badge)}</span>` : ''}</div>`;
}
function groupCards(cards) {
  const order = (c) => C.CAT_ORDER.indexOf(C.BY_ID[c.type].cat) * 100 + C.DEFS.indexOf(C.BY_ID[c.type]);
  const groups = new Map();
  [...cards].sort((a, b) => order(a) - order(b)).forEach((c) => {
    const k = c.type === 'nigiri' ? c.key + (c.wasabi ? '+w' : '') : c.type === 'wasabi' ? 'wasabi' + (c.used ? 'u' : '') : c.type;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  });
  return [...groups.values()];
}
function tableHTML(cards, newSet) {
  if (!cards.length) return '<div class="empty">nothing yet</div>';
  return groupCards(cards).map((grp) => {
    const c = grp[0];
    const d = C.BY_ID[c.type];
    let label = grp.length > 1 ? `${c.name} ×${grp.length}` : c.name;
    if (c.type === 'maki' || c.type === 'uramaki') label = `${d.name} · ${grp.reduce((a, x) => a + x.props.rolls, 0)} rolls`;
    if (c.type === 'nigiri' && c.wasabi) label += ' 🌿×3';
    return `<div class="grp"><div class="stack">${grp.map((x) => miniHTML(x, newSet)).join('')}</div><div class="glabel">${esc(label)}</div></div>`;
  }).join('');
}
function fridgeHTML(cards) {
  return cards.length ? `<span class="fr" title="Desserts saved for the end">🧊${cards.map((c) => c.emoji).join('')}</span>` : '';
}

/* ---------- screens ---------- */
function headerHTML() {
  const inRoom = S && !S.spectator;
  return `<div class="top"><div class="logo">🍣 Sushi Go</div>
    ${S ? `<button class="pill code" data-act="copyInvite" title="Copy invite link">${esc(S.code)} ⧉</button>` : ''}
    ${g() ? '<button class="pill" data-act="menuRef" title="Menu">🍱</button>' : ''}
    ${S ? '<button class="pill" data-act="scores" title="Scores">🏆</button>' : ''}
    <button class="pill" data-act="rules" title="Rules">?</button>
    ${inRoom ? '<button class="pill" data-act="leave" title="Leave">⎋</button>' : ''}</div>
    ${ui.online ? '' : '<div class="conn">Reconnecting…</div>'}`;
}

function homeHTML() {
  const joining = !!ui.home.code;
  const codeIn = `<input type="text" id="code" maxlength="4" placeholder="Room code" value="${esc(ui.home.code)}" style="text-transform:uppercase;letter-spacing:4px;text-align:center" data-enter="join">`;
  return `<div class="top"><div class="logo">🍣 Sushi Go</div><button class="pill" data-act="rules">?</button></div>
  <div class="wrap"><div class="panel home-card"><div class="big">🍣</div>
    <input type="text" id="name" maxlength="16" placeholder="Your name" value="${esc(ui.home.name)}" data-enter="${joining ? 'join' : 'create'}" autocomplete="off">
    ${joining ? `${codeIn}<button class="btn teal" data-act="join">Join room</button><button class="btn ghost" data-act="create">New room</button>`
      : `<button class="btn" data-act="create">Create room</button><div class="row" style="flex-wrap:nowrap">${codeIn}<button class="btn teal" data-act="join">Join</button></div>`}
  </div></div>`;
}

function lobbyHTML() {
  const host = isHost();
  const n = S.players.length;
  const menuSet = new Set(S.menu.concat(C.LOCKED));
  const cats = ['roll', 'appetizer', 'special', 'dessert'];
  const sameMenu = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const players = S.players.map((p) => `<li>${avatar(p.id)}<span class="grow">${esc(p.name)} ${p.id === S.hostId ? '👑' : ''}</span><span class="dot ${p.online ? 'on' : ''}"></span>
    ${host && p.id !== S.hostId ? `<button class="btn ghost small" data-act="kick" data-pid="${p.id}" title="Remove">✕</button>` : ''}</li>`).join('');
  const chip = (d) => {
    const allowed = C.ok(d, n);
    const on = menuSet.has(d.id);
    if (d.locked) return `<span class="chip locked">${d.emoji} ${esc(d.name)}</span>`;
    if (!host && !on) return '';
    return `<button class="chip ${on ? 'on' : ''} ${allowed ? '' : 'off'}" ${host && allowed ? `data-act="toggleCard" data-id="${d.id}"` : 'disabled'} title="${esc(d.desc)}">${d.emoji || '🍉'} ${esc(d.name)}</button>`;
  };
  const sections = cats.map((cat) => `<div class="cat-h"><span>${C.CATS[cat].name}</span></div>
    <div class="chips">${cat === 'special' ? chip(C.BY_ID.wasabi) : ''}${C.DEFS.filter((d) => d.cat === cat && !d.locked).map(chip).join('')}</div>`).join('');
  return `${headerHTML()}<div class="wrap lobby">
    <div class="panel"><p class="big-code">${esc(S.code)}</p>
      <div class="row" style="justify-content:center"><button class="btn teal" data-act="copyInvite">Copy invite link</button><button class="btn ghost" data-act="copyWatch" title="Scoreboard-only link">👀</button></div>
      <ul class="plist">${players}</ul>
      ${host ? `<div class="row" style="margin-top:8px"><button class="btn ghost small" data-act="addBot" ${n >= S.max ? 'disabled' : ''}>+ Bot</button><span class="muted">${n}/${S.max}</span></div>` : `<div class="muted" style="margin-top:8px">${n}/${S.max}</div>`}
    </div>
    <div class="panel"><h2>Menu</h2>
      ${host ? `<div class="chips">${C.PRESETS.map((p) => `<button class="chip ${sameMenu(S.menu, p.menu) ? 'active' : ''}" data-act="preset" data-id="${p.id}">${esc(p.name)}</button>`).join('')}<button class="chip" data-act="random">🎲 Random</button></div>` : ''}
      <div class="chips" style="margin-top:10px">${chip(C.BY_ID.nigiri)}</div>
      ${sections}
      ${S.issues.length ? `<div class="issues">${S.issues.map((i) => esc(i)).join('<br>')}</div>` : ''}
      ${host ? `<button class="btn" style="width:100%;margin-top:12px;font-size:1.1rem" data-act="start" ${S.issues.length || n < 2 ? 'disabled' : ''}>Start game</button>` : '<p class="muted" style="text-align:center">Waiting for host…</p>'}
    </div></div>`;
}

function statusHTML() {
  const G = g();
  const me = G.me;
  const names = (arr) => arr.map((x) => esc(pname(x.id))).join(', ');
  let txt = '';
  if (G.phase === 'pick') {
    const waiting = G.players.filter((p) => !p.picked);
    txt = me && !me.pick ? 'Pick a card' : waiting.length ? `Waiting: ${names(waiting)}` : '';
  } else if (G.phase === 'tasks') {
    txt = me && me.task ? 'Your extra choice' : `Waiting: ${names(G.players.filter((p) => p.waiting))}`;
  } else if (G.phase === 'roundEnd') txt = 'Round over';
  else if (G.phase === 'gameEnd') txt = 'Game over';
  const dirTxt = G.dir > 0 ? '↻ clockwise' : '↺ reversed';
  return `<div class="status"><span class="rt">R${G.round}/${G.rounds}</span><span>Turn ${Math.min(G.turn, G.turns)}/${G.turns}</span><span class="grow">${txt}</span>${G.note ? `<span class="note">${esc(G.note)}</span>` : ''}<span class="pass">${dirTxt}</span>
    ${G.phase === 'roundEnd' && ui.dismissed === G.phase + G.round && !S.spectator ? '<button class="btn small" data-act="next">Next round</button>' : ''}
    ${G.phase === 'gameEnd' && ui.dismissed === 'end' ? '<button class="btn small" data-act="reopen">Results</button>' : ''}</div>`;
}


const isDes = (c) => C.BY_ID[c.type].cat === 'dessert';
const sumRolls = (cs) => cs.reduce((a, c) => a + (c.props.rolls || 0), 0);
// numbers used to crown the current leader of each race
function raceValue(p, id) {
  const all = p.table.concat(p.fridge).filter((c) => c.type === id);
  return id === 'maki' || id === 'uramaki' ? sumRolls(all) : all.length;
}
// a row of small "emoji + number" chips: what this player has played so far
function tallyHTML(p, leaders, big) {
  const newTypes = new Set(p.last.map((c) => c.type));
  const chips = [];
  const by = {};
  p.table.filter((c) => !isDes(c)).forEach((c) => (by[c.type] = by[c.type] || []).push(c));
  const chip = (cls, emoji, text, title, id) => `<span class="tc ${cls} ${newTypes.has(id) ? 'new' : ''}" title="${esc(title)}">${emoji}<b>${esc(text)}</b></span>`;
  C.DEFS.forEach((d) => {
    const cs = by[d.id];
    if (!cs) return;
    if (d.id === 'wasabi') { const free = cs.filter((c) => !c.used).length; if (free) chips.push(chip('', d.emoji, free, 'Unused wasabi', d.id)); return; }
    let text = cs.length, title = d.name + ' ×' + cs.length;
    if (d.id === 'nigiri') { text = cs.reduce((a, c) => a + c.props.value * (c.wasabi ? 3 : 1), 0) + 'pt'; title = cs.length + ' nigiri'; }
    if (d.id === 'maki') { text = sumRolls(cs) + 'r'; title = sumRolls(cs) + ' maki rolls'; }
    if (d.id === 'uramaki') { text = sumRolls(cs) + '/10'; title = sumRolls(cs) + ' uramaki rolls (race to 10)'; }
    const lead = leaders[d.id] && raceValue(p, d.id) === leaders[d.id] ? 'lead' : '';
    chips.push(chip(lead, d.emoji, text, title + (lead ? ' — leading' : ''), d.id));
  });
  // desserts (fridge + this round)
  C.DEFS.filter((d) => d.cat === 'dessert' && g().menu.includes(d.id)).forEach((d) => {
    const cs = p.fridge.concat(p.table.filter(isDes)).filter((c) => c.type === d.id);
    if (!cs.length) return;
    let text = cs.length;
    if (d.id === 'fruit') { const f = { wm: 0, pa: 0, or: 0 }; cs.forEach((c) => c.props.fruits.forEach((x) => f[x]++)); text = `🍉${f.wm} 🍍${f.pa} 🍊${f.or}`; }
    const lead = leaders[d.id] && raceValue(p, d.id) === leaders[d.id] ? 'lead' : '';
    chips.push(chip('des ' + lead, d.id === 'fruit' ? '' : d.emoji, text, d.name + ' (saved for the end)', d.id));
  });
  return chips.length ? chips.join('') : '<span class="empty">–</span>';
}

function getLeaders() {
  const out = {};
  ['maki', 'temaki', 'uramaki', 'pudding'].forEach((id) => { const mx = Math.max(...g().players.map((p) => raceValue(p, id))); if (mx > 0) out[id] = mx; });
  return out;
}
function seatHTML(p, o) {
  const info = S.players.find((x) => x.id === p.id);
  const G = g();
  const waiting = G.phase === 'pick' ? !p.picked : G.phase === 'tasks' ? p.waiting : false;
  const st = !info.online ? (info.auto ? '🤖' : '💤') : G.phase === 'pick' || G.phase === 'tasks' ? (waiting ? '⏳' : '✅') : '';
  const tag = o.tag ? `<span class="tag">${o.tag}</span>` : '';
  return `<div class="seat ${o.cls || ''} ${waiting ? '' : 'ready'}" style="--pc:${COLORS[pidx(p.id) % COLORS.length]};${o.style || ''}" data-act="peek" data-pid="${p.id}">
    <div class="sh">${avatar(p.id)}<span class="bn">${esc(info.name)}</span><span class="st">${st}</span></div>
    ${tag}<div class="sm"><b class="sc">${p.total}</b><span class="meta">🂠${p.handCount}</span></div>
    <div class="tcs">${tallyHTML(p, o.leaders)}</div></div>`;
}
const RING_H = { 1: [120, 120], 2: [160, 160], 3: [280, 260], 4: [340, 320], 5: [400, 340], 6: [450, 360], 7: [500, 380], 8: [520, 400] };
function boardsHTML() {
  const G = g();
  const n = G.players.length;
  const i = G.players.findIndex((p) => p.id === you());
  const others = i >= 0 ? G.players.slice(i + 1).concat(G.players.slice(0, i)) : G.players; // clockwise, starting after me
  const m = others.length;
  const leaders = getLeaders();
  const toId = i >= 0 ? G.players[(i + G.dir + n) % n].id : null;
  const fromId = i >= 0 ? G.players[(i - G.dir + n) % n].id : null;
  const step = 360 / (i >= 0 ? m + 1 : m);
  const seats = others.map((p, k) => {
    const th = ((i >= 0 ? 90 + (k + 1) * step : 90 + (k + 0.5) * step) * Math.PI) / 180;
    const both = p.id === toId && p.id === fromId;
    const tag = both ? 'swap ⇄' : p.id === toId ? 'gets yours' : p.id === fromId ? 'sends you' : '';
    return seatHTML(p, { leaders, tag, cls: p.id === toId ? 'to' : p.id === fromId ? 'from' : '', style: `--ax:${Math.cos(th).toFixed(3)};--ay:${Math.sin(th).toFixed(3)}` });
  }).join('');
  const h = RING_H[Math.min(m, 8)] || [400, 400];
  const hub = m >= 3 ? `<div class="hub ${G.dir > 0 ? 'cw' : 'ccw'}" title="${G.dir > 0 ? 'Hands pass clockwise' : 'Hands pass counter-clockwise (round 3)'}"><span>${G.dir > 0 ? '↻' : '↺'}</span></div>` : '';
  const me = G.players[i];
  let mine = '';
  if (me) {
    mine = `<div class="board me"><div class="bh">${avatar(me.id)}<span class="bn">You</span><span>${G.phase === 'pick' || G.phase === 'tasks' ? ((G.phase === 'pick' ? !me.picked : me.waiting) ? '⏳' : '✅') : ''}</span>
      <span class="meta">🂠${me.handCount}</span><b class="sc">${me.total}</b></div>
      <div class="tcs big">${tallyHTML(me, leaders)}</div>
      <div class="tbl">${tableHTML(me.table.concat(me.fridge.map((c) => Object.assign({}, c, { fridge: true }))), new Set(me.last.map((c) => c.uid)))}</div></div>`;
  }
  return `<div class="ring" style="--rh-m:${h[0]}px;--rh-d:${h[1]}px">${hub}${seats}</div>${mine}`;
}

const handOrder = (c) => C.CAT_ORDER.indexOf(C.BY_ID[c.type].cat) * 1000 + C.DEFS.indexOf(C.BY_ID[c.type]) * 10 + (c.props.value || c.props.rolls || 0);
function handbarHTML() {
  const G = g();
  const me = G.me;
  if (!me) return '';
  const mp = G.players.find((p) => p.id === you());
  const mine = mp ? `<div class="tcs mine">${tallyHTML(mp, getLeaders())}</div>` : '';
  if (G.phase === 'tasks' && me.task) {
    const t = me.task;
    const title = { second: '🥢 Choose your second card', menu: '📜 Keep one card', copy: '🛎️ Choose a card to copy' }[t.type];
    return `<div class="handbar"><div class="inner">${mine}<div class="title">${title}</div>
      <div class="cards">${t.cards.slice().sort((a, b) => handOrder(a) - handOrder(b)).map((c) => cardHTML(c, { act: 'taskPick' })).join('')}</div>
      <div class="acts">${t.skippable ? '<button class="btn ghost" data-act="taskSkip">Skip</button>' : ''}</div></div></div>`;
  }
  if (G.phase === 'roundEnd' || G.phase === 'gameEnd') return '';
  const locked = me.pick;
  const sel = ui.sel && me.hand.some((c) => c.uid === ui.sel) ? ui.sel : null;
  const cards = me.hand.slice().sort((a, b) => handOrder(a) - handOrder(b)).map((c) => {
    const cls = (c.uid === sel ? 'sel ' : '') + (c.uid === locked ? 'locked ' : '') + (G.phase !== 'pick' ? 'dim' : '');
    return cardHTML(c, { cls, act: G.phase === 'pick' ? 'selectCard' : '' });
  }).join('');
  const canLock = G.phase === 'pick' && sel && sel !== locked || (G.phase === 'pick' && sel && me.chop !== ui.chop);
  return `<div class="handbar"><div class="inner">${mine}<div class="cards">${cards}</div>
    <div class="acts">${me.canChop && G.phase === 'pick' ? `<button class="btn ${ui.chop ? 'teal' : 'ghost'}" data-act="toggleChop">🥢 Chopsticks ${ui.chop ? 'ON' : 'off'}</button>` : ''}
    <button class="btn" data-act="lock" ${canLock ? '' : 'disabled'}>${locked && sel === locked && me.chop === ui.chop ? '✓ Locked in' : locked ? 'Change pick' : 'Lock in'}</button></div></div></div>`;
}

function gameHTML() {
  return `${headerHTML()}<div class="wrap game">${statusHTML()}${boardsHTML()}</div>${S.spectator ? '' : handbarHTML()}`;
}

/* ---------- score sheet ---------- */
function livePreview() {
  const G = g();
  const defs = G.menu.map((id) => C.BY_ID[id]);
  const ctx = { n: G.players.length, scratch: {}, players: G.players.map((p) => ({ id: p.id, table: p.table.filter((c) => C.BY_ID[c.type].cat !== 'dessert') })) };
  const cards = {}, totals = {};
  G.players.forEach((p) => (totals[p.id] = 0));
  defs.forEach((d) => d.onTurnEnd && d.onTurnEnd(ctx));
  defs.forEach((d) => { if (d.scoreRound) { cards[d.id] = d.scoreRound(ctx) || {}; for (const id in cards[d.id]) totals[id] += cards[d.id][id].pts; } });
  return { cards, totals };
}
function sheetTable(data, hook) {
  const G = g();
  const defs = G.menu.map((id) => C.BY_ID[id]).filter((d) => d[hook]);
  const head = G.players.map((p) => `<th>${esc(pname(p.id))}</th>`).join('');
  const rows = defs.map((d) => `<tr><td>${d.emoji || '🍣'} ${esc(d.name)}</td>${G.players.map((p) => {
    const e = data.cards[d.id] && data.cards[d.id][p.id];
    return e ? `<td class="${e.pts > 0 ? 'pos' : e.pts < 0 ? 'neg' : ''}">${e.pts > 0 ? '+' : ''}${e.pts}<small>${esc(e.note || '')}</small></td>` : '<td class="muted">–</td>';
  }).join('')}</tr>`).join('');
  const tot = `<tr class="tot"><td>Total</td>${G.players.map((p) => `<td>${data.totals[p.id]}</td>`).join('')}</tr>`;
  return `<div class="scroll-x"><table class="sc"><tr><th></th>${head}</tr>${rows}${tot}</table></div>`;
}
function scoresModal() {
  const G = g();
  if (!G) return `<div class="sheet"><header><h2>Scores</h2><button class="x" data-act="close">✕</button></header><p class="muted">Scores appear once the game starts.</p></div>`;
  const tabs = [];
  if (G.phase === 'pick' || G.phase === 'tasks') tabs.push(['now', `Round ${G.round} (live)`]);
  G.sheet.rounds.forEach((r) => tabs.push(['r' + r.round, 'Round ' + r.round]));
  if (G.sheet.desserts) tabs.push(['d', '🍮 Desserts']);
  tabs.push(['total', 'Total']);
  if (!ui.tab || !tabs.some((t) => t[0] === ui.tab)) ui.tab = tabs[0][0];
  let body = '';
  if (ui.tab === 'now') body = '<p class="muted">Live preview — desserts score at the end.</p>' + sheetTable(livePreview(), 'scoreRound');
  else if (ui.tab === 'd') body = '' + sheetTable(G.sheet.desserts, 'scoreGame');
  else if (ui.tab === 'total') {
    const rows = G.sheet.rounds.map((r) => `<tr><td>Round ${r.round}</td>${G.players.map((p) => `<td>${r.totals[p.id]}</td>`).join('')}</tr>`).join('')
      + (G.sheet.desserts ? `<tr><td>🍮 Desserts</td>${G.players.map((p) => `<td>${G.sheet.desserts.totals[p.id]}</td>`).join('')}</tr>` : '');
    const best = Math.max(...G.players.map((p) => p.total));
    body = `<div class="scroll-x"><table class="sc"><tr><th></th>${G.players.map((p) => `<th>${esc(pname(p.id))}</th>`).join('')}</tr>${rows}
      <tr class="tot"><td>Total</td>${G.players.map((p) => `<td>${p.total}${G.phase === 'gameEnd' && p.total === best ? ' 👑' : ''}</td>`).join('')}</tr></table></div>`;
  } else {
    const r = G.sheet.rounds.find((x) => 'r' + x.round === ui.tab);
    body = sheetTable(r, 'scoreRound');
  }
  return `<div class="sheet"><header><h2>Scores</h2><button class="x" data-act="close">✕</button></header>
    <div class="tabs">${tabs.map((t) => `<button class="tab ${ui.tab === t[0] ? 'on' : ''}" data-act="tab" data-id="${t[0]}">${t[1]}</button>`).join('')}</div>${body}
    <button class="btn ghost small" style="margin-top:10px" data-act="copyWatch">👀 Copy viewer link</button></div>`;
}

function roundEndModal() {
  const G = g();
  const r = G.sheet.rounds[G.round - 1];
  const sorted = G.players.slice().sort((a, b) => b.total - a.total);
  return `<div class="sheet"><header><h2>Round ${G.round}</h2><button class="x" data-act="dismiss">✕</button></header>
    ${sheetTable(r, 'scoreRound')}
    <div class="podium">${sorted.map((p, i) => `<div class="pr"><span class="rk">${i + 1}</span>${avatar(p.id)}${esc(pname(p.id))}<span class="pts">${p.total}</span></div>`).join('')}</div>
    ${S.spectator ? '' : `<button class="btn" style="width:100%" data-act="next">${G.round + 1 <= G.rounds ? `Start round ${G.round + 1}` : 'Continue'}</button>`}</div>`;
}
function gameEndModal() {
  const G = g();
  const medal = (r) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[r] || r);
  return `<div class="sheet"><header><h2>Final results</h2><button class="x" data-act="dismissEnd">✕</button></header>
    <div class="podium">${G.standings.map((s) => `<div class="pr ${s.rank === 1 ? 'win' : ''}"><span class="rk">${medal(s.rank)}</span>${avatar(s.id)}${esc(pname(s.id))}<span class="muted" style="font-weight:700">🍮${s.desserts}</span><span class="pts">${s.total}</span></div>`).join('')}</div>
        
    ${(() => { const rows = G.sheet.rounds.map((r) => `<tr><td>Round ${r.round}</td>${G.players.map((p) => `<td>${r.totals[p.id]}</td>`).join('')}</tr>`).join('') + `<tr><td>🍮 Desserts</td>${G.players.map((p) => `<td>${G.sheet.desserts.totals[p.id]}</td>`).join('')}</tr>`; return `<div class="scroll-x"><table class="sc"><tr><th></th>${G.players.map((p) => `<th>${esc(pname(p.id))}</th>`).join('')}</tr>${rows}<tr class="tot"><td>Total</td>${G.players.map((p) => `<td>${p.total}</td>`).join('')}</tr></table></div>`; })()}
    <div class="row" style="margin-top:12px"><button class="btn teal grow" data-act="scores">Scores</button><button class="btn grow" data-act="again">Play again</button></div></div>`;
}

function peekModal(pid) {
  const p = g().players.find((x) => x.id === pid);
  if (!p) return '';
  const des = p.fridge.concat(p.table.filter(isDes));
  return `<div class="sheet"><header><h2>${esc(pname(pid))} · ${p.total} pts</h2><button class="x" data-act="close">✕</button></header>
    <div class="tbl">${tableHTML(p.table.filter((c) => !isDes(c)), new Set(p.last.map((c) => c.uid)))}</div>
    ${des.length ? `<div class="cat-h"><span>Desserts</span></div><div class="tbl">${tableHTML(des)}</div>` : ''}</div>`;
}
function rulesModal(menuOnly) {
  const ids = menuOnly && g() ? new Set(g().menu) : null;
  const guide = C.CAT_ORDER.map((cat) => {
    const defs = C.DEFS.filter((d) => d.cat === cat && (!ids || ids.has(d.id)));
    if (!defs.length) return '';
    return `<h3>${C.CATS[cat].name}</h3>${defs.map((d) => {
      const v = d.variants ? d.variants[0] : {};
      const sample = { type: d.id, props: v.props || {}, emoji: v.emoji || d.emoji, img: v.img || d.img, bg: d.bg, uid: 'x' };
      const lim = (d.minPlayers ? ` · ${d.minPlayers}+ players` : '') + (d.maxPlayers ? ` · up to ${d.maxPlayers} players` : '');
      return `<div class="cardrow">${miniHTML(sample)}<div><b>${esc(d.name)}<span class="muted" style="font-weight:600">${lim}</span></b>${esc(d.desc)}</div></div>`;
    }).join('')}`;
  }).join('');
  if (menuOnly) return `<div class="sheet rules"><header><h2>Menu</h2><button class="x" data-act="close">✕</button></header>${guide}</div>`;
  return `<div class="sheet rules"><header><h2>How to play</h2><button class="x" data-act="close">✕</button></header>
    ${C.RULES.map((s) => `<h3>${esc(s.title)}</h3>${s.body.map((b) => `<p>${esc(b)}</p>`).join('')}`).join('')}
    <h2 style="margin-top:1.2em">Cards</h2>${guide}</div>`;
}

/* ---------- main render ---------- */
function render() {
  if (S && S.phase === 'lobby') ui.dismissed = '';
  document.title = g() && g().me && g().phase === 'pick' && !g().me.pick && document.hidden ? '🔔 Your turn · Sushi Go' : 'Sushi Go 🍣';
  // reset local selection when a new turn starts
  if (g() && g().me) {
    const key = g().round + '-' + g().turn;
    if (key !== ui.turnKey) { ui.turnKey = key; ui.sel = null; ui.chop = false; }
    else if (g().me.pick && !ui.sel) ui.sel = g().me.pick;
  }
  const keep = { y: window.scrollY, x: ($('.handbar .cards') || {}).scrollLeft || 0 };
  const app = $('#app');
  if (!S) app.innerHTML = homeHTML();
  else if (S.phase === 'lobby') app.innerHTML = lobbyHTML();
  else app.innerHTML = gameHTML();
  window.scrollTo(0, keep.y);
  const hb = $('.handbar .cards'); if (hb) hb.scrollLeft = keep.x;
  renderModal();
}
function renderModal() {
  const m = $('#modal');
  let html = '';
  const G = g();
  if (ui.modal === 'rules') html = rulesModal(false);
  else if (ui.modal === 'menu') html = rulesModal(true);
  else if (ui.modal === 'scores') html = scoresModal();
  else if (ui.modal && ui.modal.startsWith('peek:') && G) html = peekModal(ui.modal.slice(5));
  else if (G && G.phase === 'roundEnd' && ui.dismissed !== G.phase + G.round) html = roundEndModal();
  else if (G && G.phase === 'gameEnd' && ui.dismissed !== 'end') html = gameEndModal();
  if (!html) { m.classList.add('hidden'); m.innerHTML = ''; return; }
  const top = m.querySelector('.sheet') ? m.querySelector('.sheet').scrollTop : 0;
  m.innerHTML = html; m.classList.remove('hidden');
  const sh = m.querySelector('.sheet'); if (sh) sh.scrollTop = top;
}

/* ---------- actions ---------- */
const ACT = {
  async create() {
    const name = ($('#name').value || '').trim(); localStorage.setItem('sushi.name', name);
    const r = await api('/api/create', { name }); if (!r) return;
    saveSess(r); history.replaceState(null, '', '/?room=' + r.room); connect();
  },
  async join() {
    const name = ($('#name').value || '').trim(); const code = ($('#code').value || '').trim().toUpperCase();
    localStorage.setItem('sushi.name', name);
    if (!code) return toast('Enter the 4-letter room code');
    const r = await api('/api/join', { room: code, name }); if (!r) return;
    saveSess(r); history.replaceState(null, '', '/?room=' + r.room); connect();
  },
  copyInvite: () => copy(inviteLink(), 'Invite link copied'),
  copyWatch: () => copy(watchLink(), 'Viewer link copied'),
  rules() { ui.modal = 'rules'; renderModal(); },
  menuRef() { ui.modal = 'menu'; renderModal(); },
  scores() { ui.modal = 'scores'; renderModal(); },
  close() { ui.modal = null; renderModal(); },
  peek(d) { ui.modal = 'peek:' + d.pid; renderModal(); },
  tab(d) { ui.tab = d.id; renderModal(); },
  dismiss() { ui.dismissed = g().phase + g().round; render(); },
  dismissEnd() { ui.dismissed = 'end'; render(); },
  reopen() { ui.dismissed = ''; render(); },
  leave() { if (confirm(g() ? 'Leave the game? A bot plays for you; rejoin with the same name.' : 'Leave this room?')) { act('leave'); leaveLocal(); } },
  kick: (d) => act('kick', { pid: d.pid }),
  addBot: () => act('addBot'),
  random: () => act('random'),
  preset(d) { act('menu', { menu: C.PRESETS.find((p) => p.id === d.id).menu }); },
  toggleCard(d) {
    const def = C.BY_ID[d.id];
    let menu = S.menu.slice();
    if (menu.includes(d.id)) menu = menu.filter((x) => x !== d.id);
    else {
      menu.push(d.id);
      const quota = C.MENU_RULES[def.cat] - C.DEFS.filter((x) => x.locked && x.cat === def.cat).length;
      const same = menu.filter((x) => C.BY_ID[x].cat === def.cat);
      if (same.length > quota) menu = menu.filter((x) => x !== same[0]); // swap out the oldest pick
    }
    act('menu', { menu });
  },
  start: () => act('start'),
  selectCard(d, el) { ui.sel = ui.sel === d.uid ? null : d.uid; render(); },
  toggleChop() { ui.chop = !ui.chop; render(); },
  async lock() {
    if (!ui.sel) return;
    const r = await act('pick', { uid: ui.sel, chop: ui.chop && g().me.canChop });
    if (r && navigator.vibrate) navigator.vibrate(15);
  },
  taskPick: (d) => act('task', { choice: d.uid }),
  taskSkip: () => act('task', { choice: null }),
  next: () => act('next'),
  again() { ui.dismissed = ''; act('again'); },
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'modal') ACT.close(); return; }
  const f = ACT[el.dataset.act];
  if (f) { e.preventDefault(); f(el.dataset, el); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.enter) ACT[e.target.dataset.enter]();
  if (e.key === 'Escape' && ui.modal) ACT.close();
});
document.addEventListener('input', (e) => { if (e.target.id === 'name') ui.home.name = e.target.value; if (e.target.id === 'code') { e.target.value = e.target.value.toUpperCase(); ui.home.code = e.target.value; } });

/* ---------- boot ---------- */
if (sess && params.get('room') && params.get('room').toUpperCase() !== sess.room) saveSess(null); // opened an invite link for another room
if (sess || watchCode) { connect(); } else render();
render();
