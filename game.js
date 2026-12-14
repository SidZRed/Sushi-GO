'use strict';
/* game.js — the rules engine. No networking in here, so it is easy to test. */
const C = require('./public/cards.js');

const HAND_SIZE = { 2: 10, 3: 10, 4: 9, 5: 9, 6: 8, 7: 8, 8: 7 };
const DESSERTS_PER_ROUND = (n) => (n <= 5 ? [5, 3, 2] : [7, 5, 3]);
const ROUNDS = 3;

let UID = 0;
const newUid = () => 'c' + (++UID).toString(36);
const clone = (o) => JSON.parse(JSON.stringify(o));
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };

function makeCards(def) {
  const out = [];
  const variants = def.variants || [{ key: def.id, count: def.count || 1 }];
  for (const v of variants) {
    for (let i = 0; i < (v.count || 1); i++) {
      out.push({
        uid: newUid(), type: def.id, key: v.key,
        name: v.name || def.name, emoji: v.emoji || def.emoji, img: v.img || def.img, bg: v.bg || def.bg,
        props: clone(v.props || {}),
      });
    }
  }
  return out;
}
const isDessert = (c) => C.BY_ID[c.type].cat === 'dessert';

/* Tasks = extra choices a player must make after the reveal. Add new kinds here. */
const TASKS = {
  // Chopsticks: pick a second card from your hand
  second: { prepare(g, p, t) { t.cards = p.hand.slice(); t.skippable = true; if (!t.cards.length) t.skip = true; },
            apply(g, p, t, card) { p.hand.splice(p.hand.indexOf(card), 1); g.play(p, card); } },
  // Menu: draw 4 from the spare deck, keep 1
  menu:   { prepare(g, p, t) { t.cards = g.spare.splice(0, 4); t.skippable = false; if (!t.cards.length) t.skip = true; },
            apply(g, p, t, card) { g.spare.push(...t.cards.filter((c) => c !== card)); shuffle(g.spare); g.play(p, card); } },
  // Special Order: copy a card on your table
  copy:   { prepare(g, p, t) { t.cards = p.table.filter((c) => !C.BY_ID[c.type].noCopy); t.skippable = true; if (!t.cards.length) t.skip = true; },
            apply(g, p, t, card) { g.play(p, Object.assign(clone(card), { uid: newUid(), wasabi: false, used: false, copy: true })); } },
};

class Game {
  constructor(playerIds, menuIds) {
    this.n = playerIds.length;
    this.menu = Array.from(new Set(menuIds.concat(C.LOCKED)));
    this.defs = this.menu.map((id) => C.BY_ID[id]);
    this.players = playerIds.map((id) => ({
      id, hand: [], table: [], fridge: [], pick: null, chop: false, tasks: [], ret: [], total: 0, played: [], last: [],
    }));
    this.round = 0; this.turn = 0; this.phase = 'pick';
    this.sheet = { rounds: [], desserts: null };
    this.spare = []; this.note = ''; this.standings = null;
    this.dessertPile = shuffle(this.defs.filter((d) => d.cat === 'dessert').flatMap(makeCards));
    this.startRound();
  }

  dir() { return this.round === 3 ? -1 : 1; } // round 3 passes the other way

  P(id) { return this.players.find((p) => p.id === id) || fail('Unknown player'); }

  startRound() {
    this.round++; this.turn = 1; this.scratch = {}; this.phase = 'pick'; this.note = '';
    for (const p of this.players) { p.fridge.push(...p.table.filter(isDessert)); p.table = []; p.pick = null; p.tasks = []; p.ret = []; p.last = []; p.played = []; }
    const hs = HAND_SIZE[this.n];
    this.handSize = hs;
    const dn = DESSERTS_PER_ROUND(this.n)[this.round - 1];
    const pool = shuffle(this.defs.filter((d) => d.cat !== 'dessert').flatMap(makeCards));
    const desserts = this.dessertPile.splice(0, dn);
    const need = hs * this.n - desserts.length;
    while (pool.length < need) pool.push(...makeCards(this.defs.find((d) => d.cat !== 'dessert' && !d.locked) || this.defs[0]));
    const deal = shuffle(pool.splice(0, need).concat(desserts));
    this.spare = shuffle(pool.filter((c) => !C.BY_ID[c.type].noMenu));
    this.players.forEach((p, i) => { p.hand = deal.slice(i * hs, (i + 1) * hs); });
  }

  /* ----- player actions ----- */
  pick(pid, uid, chop) {
    if (this.phase !== 'pick') fail('Not time to pick');
    const p = this.P(pid);
    const card = p.hand.find((c) => c.uid === uid) || fail('That card is not in your hand');
    p.chop = !!chop && p.hand.length >= 2 && p.table.some((c) => c.type === 'chopsticks');
    p.pick = card.uid;
    if (this.players.every((x) => x.pick)) this.reveal();
  }
  unpick(pid) { if (this.phase === 'pick') { const p = this.P(pid); p.pick = null; p.chop = false; } }

  task(pid, choice) {
    if (this.phase !== 'tasks') fail('No extra choice right now');
    const p = this.P(pid);
    const t = p.tasks[0];
    if (!t || !t.ready) fail('Nothing to choose');
    if (choice == null) {
      if (!t.skippable) fail('You must choose a card');
      p.tasks.shift();
    } else {
      const card = t.cards.find((c) => c.uid === choice) || fail('Not an option');
      TASKS[t.type].apply(this, p, t, card);
      p.tasks.shift();
    }
    this.settle();
  }

  next() {
    if (this.phase === 'roundEnd') this.startRound();
  }

  /* ----- internals ----- */
  queueTask(p, t) { p.tasks.push(t); }

  play(p, card) {
    const d = C.BY_ID[card.type];
    p.last.push(card);
    if (d.onPlay && d.onPlay(this, p, card) === 'discard') return;
    p.table.push(card);
    p.played.push(card);
  }

  reveal() {
    this.note = '';
    for (const p of this.players) { p.last = []; p.played = []; }
    for (const p of this.players) {
      const card = p.hand.splice(p.hand.findIndex((c) => c.uid === p.pick), 1)[0];
      const useChop = p.chop;
      p.pick = null; p.chop = false;
      // chopsticks are taken back before the new card lands (so a just-played pair doesn't mix up)
      let chopCard = null;
      if (useChop) { const i = p.table.findIndex((c) => c.type === 'chopsticks'); if (i >= 0) chopCard = p.table.splice(i, 1)[0]; }
      this.play(p, card);
      if (chopCard) { p.ret.push(chopCard); p.tasks.unshift({ type: 'second' }); }
    }
    this.settle();
  }

  prepare(p) {
    while (p.tasks.length) {
      const t = p.tasks[0];
      if (!t.ready) { TASKS[t.type].prepare(this, p, t); t.ready = true; }
      if (t.skip) { p.tasks.shift(); continue; }
      break;
    }
  }

  settle() {
    this.players.forEach((p) => this.prepare(p));
    if (this.players.every((p) => !p.tasks.length)) this.endTurn();
    else this.phase = 'tasks';
  }

  ctx(forGame) {
    return {
      n: this.n, scratch: this.scratch,
      players: this.players.map((p) => ({
        id: p.id,
        table: forGame ? p.fridge.concat(p.table.filter(isDessert)) : p.table.filter((c) => !isDessert(c)),
      })),
    };
  }

  endTurn() {
    // Miso soup clash
    const miso = this.players.filter((p) => p.played.some((c) => c.type === 'miso'));
    if (miso.length > 1) {
      miso.forEach((p) => { p.table = p.table.filter((c) => !(c.type === 'miso' && p.played.includes(c))); });
      this.note = '🍲 Miso Soup clash! Everyone’s Miso Soup from this turn was discarded.';
    }
    const ctx = this.ctx(false);
    this.defs.forEach((d) => d.onTurnEnd && d.onTurnEnd(ctx));
    this.players.forEach((p) => { if (p.ret.length) { p.hand.push(...p.ret); p.ret = []; } });
    const hands = this.players.map((p) => p.hand);
    const dir = this.dir();
    this.players.forEach((p, i) => { p.hand = hands[(i - dir + this.n) % this.n]; });
    this.turn++;
    if (this.players.every((p) => !p.hand.length)) return this.endRound();
    this.phase = 'pick';
  }

  scoreInto(key, ctx, hook) {
    const cards = {};
    const totals = {};
    this.players.forEach((p) => (totals[p.id] = 0));
    for (const d of this.defs) {
      if (!d[hook]) continue;
      const r = d[hook](ctx) || {};
      cards[d.id] = r;
      for (const id in r) totals[id] += r[id].pts;
    }
    this.players.forEach((p) => (p.total += totals[p.id]));
    return { cards, totals };
  }

  endRound() {
    const s = this.scoreInto('round', this.ctx(false), 'scoreRound');
    this.sheet.rounds.push(Object.assign({ round: this.round }, s));
    if (this.round >= ROUNDS) {
      this.sheet.desserts = this.scoreInto('game', this.ctx(true), 'scoreGame');
      this.finish();
    } else {
      this.phase = 'roundEnd';
    }
  }

  finish() {
    this.phase = 'gameEnd';
    const rows = this.players.map((p) => ({ id: p.id, total: p.total, desserts: p.fridge.length + p.table.filter(isDessert).length }));
    rows.sort((a, b) => b.total - a.total || b.desserts - a.desserts);
    let rank = 0;
    rows.forEach((r, i) => {
      if (i === 0 || r.total !== rows[i - 1].total || r.desserts !== rows[i - 1].desserts) rank = i + 1;
      r.rank = rank;
    });
    this.standings = rows;
  }

  /* ----- what a given viewer is allowed to see ----- */
  view(viewerId) {
    const me = viewerId ? this.players.find((p) => p.id === viewerId) : null;
    const t0 = me && me.tasks[0] && me.tasks[0].ready ? me.tasks[0] : null;
    return {
      round: this.round, rounds: ROUNDS, dir: this.dir(), turn: this.turn, turns: this.handSize, phase: this.phase, note: this.note,
      menu: this.menu, sheet: this.sheet, standings: this.standings, spareCount: this.spare.length,
      players: this.players.map((p) => ({
        id: p.id, total: p.total, handCount: p.hand.length, picked: !!p.pick,
        waiting: p.tasks.length > 0, table: p.table, fridge: p.fridge, last: p.last,
      })),
      me: me && {
        hand: me.hand, pick: me.pick, chop: me.chop,
        canChop: me.hand.length >= 2 && me.table.some((c) => c.type === 'chopsticks'),
        task: t0 && { type: t0.type, cards: t0.cards, skippable: t0.skippable },
      },
    };
  }

  /* ----- simple bot: used for "Add bot" and for players who dropped out ----- */
  botMove(pid) {
    const p = this.P(pid);
    if (this.phase === 'pick' && !p.pick && p.hand.length) {
      // tiny bit of sense: prefer the highest-value looking card most of the time
      const c = p.hand[Math.floor(Math.random() * p.hand.length)];
      this.pick(pid, c.uid, p.table.some((x) => x.type === 'chopsticks') && Math.random() < 0.4);
      return true;
    }
    if (this.phase === 'tasks' && p.tasks[0] && p.tasks[0].ready) {
      const t = p.tasks[0];
      const c = t.cards[Math.floor(Math.random() * t.cards.length)];
      this.task(pid, c.uid);
      return true;
    }
    return false;
  }
}

module.exports = { Game, GameError, HAND_SIZE, DESSERTS_PER_ROUND, ROUNDS };
