'use strict';
// Run: node test/sim.js   — unit tests for scoring + full random games for 2..8 players
const assert = require('assert');
const C = require('../public/cards.js');
const { Game, HAND_SIZE } = require('../game.js');

let uid = 0;
const card = (type, props = {}, extra = {}) => Object.assign({ uid: 'x' + ++uid, type, props }, extra);
const ctxOf = (tables, scratch = {}) => ({ n: tables.length, scratch, players: tables.map((t, i) => ({ id: 'p' + i, table: t })) });
const pts = (type, hook, tables, scratch) => {
  const r = C.BY_ID[type][hook](ctxOf(tables, scratch));
  return tables.map((_, i) => (r['p' + i] ? r['p' + i].pts : null));
};
const many = (type, n, props) => Array.from({ length: n }, () => card(type, props));

// --- scoring unit tests ---
assert.deepStrictEqual(pts('tempura', 'scoreRound', [many('tempura', 5)]), [10]);
assert.deepStrictEqual(pts('sashimi', 'scoreRound', [many('sashimi', 7)]), [20]);
assert.deepStrictEqual([1, 2, 3, 4, 5, 7].map((n) => pts('dumpling', 'scoreRound', [many('dumpling', n)])[0]), [1, 3, 6, 10, 15, 15]);
assert.deepStrictEqual([1, 2, 3, 4].map((n) => pts('eel', 'scoreRound', [many('eel', n)])[0]), [-3, 7, 7, 7]);
assert.deepStrictEqual([1, 2, 3, 4].map((n) => pts('tofu', 'scoreRound', [many('tofu', n)])[0]), [2, 6, 0, 0]);
assert.deepStrictEqual(pts('miso', 'scoreRound', [many('miso', 1)]), [3]);
// nigiri + wasabi
assert.deepStrictEqual(pts('nigiri', 'scoreRound', [[card('nigiri', { value: 3 }, { wasabi: true }), card('nigiri', { value: 1 })]]), [10]);
// maki: 2-5p => 6/3, tie splits, tie for 1st eats 2nd place
const maki = (...r) => r.map((n) => (n ? [card('maki', { rolls: n })] : []));
assert.deepStrictEqual(pts('maki', 'scoreRound', maki(5, 3, 1)), [6, 3, 0]);
assert.deepStrictEqual(pts('maki', 'scoreRound', maki(5, 5, 1)), [3, 3, 0]);
assert.deepStrictEqual(pts('maki', 'scoreRound', maki(5, 2, 2)), [6, 1, 1]);
assert.deepStrictEqual(pts('maki', 'scoreRound', maki(0, 0, 0)), [null, null, null]);
assert.deepStrictEqual(pts('maki', 'scoreRound', maki(6, 5, 4, 3, 2, 1)), [6, 4, 2, 0, 0, 0]); // 6 players
// temaki / pudding most-fewest
const tm = (...r) => r.map((n) => many('temaki', n));
assert.deepStrictEqual(pts('temaki', 'scoreRound', tm(3, 1, 0)), [4, 0, -4]);
assert.deepStrictEqual(pts('temaki', 'scoreRound', tm(2, 2, 2)), [0, 0, 0]); // all tied -> nobody scores
assert.deepStrictEqual(pts('temaki', 'scoreRound', tm(3, 0)), [4, null]); // 2 players: no penalty
assert.deepStrictEqual(pts('pudding', 'scoreGame', [many('pudding', 3), many('pudding', 1), []]), [6, 0, -6]);
assert.deepStrictEqual(pts('pudding', 'scoreGame', [many('pudding', 2), many('pudding', 2), many('pudding', 0)]), [3, 3, -6]);
// gtic, fruit
assert.deepStrictEqual(pts('gtic', 'scoreGame', [many('gtic', 9)]), [24]);
assert.deepStrictEqual(pts('fruit', 'scoreGame', [[card('fruit', { fruits: ['wm', 'wm'] }), card('fruit', { fruits: ['wm', 'pa'] }), card('fruit', { fruits: ['wm', 'or'] })]]), [6]); // 4 wm=6, 1 pa=0, 1 or=0
assert.deepStrictEqual(pts('fruit', 'scoreGame', [[]]), [-6]);
// onigiri
const on = (...s) => s.map((x) => card('onigiri', { shape: x }));
assert.deepStrictEqual(pts('onigiri', 'scoreRound', [on('circle', 'square', 'triangle', 'rectangle')]), [16]);
assert.deepStrictEqual(pts('onigiri', 'scoreRound', [on('circle', 'circle', 'square')]), [4 + 1]);
assert.deepStrictEqual(pts('onigiri', 'scoreRound', [on('circle', 'circle', 'circle')]), [3]);
// edamame: p0 &p1 have it, p2 doesn't
assert.deepStrictEqual(pts('edamame', 'scoreRound', [many('edamame', 2), many('edamame', 1), []]), [2, 1, null]);
// soy & tea
const soyT = [card('soy'), card('tempura'), card('sashimi'), card('maki', { rolls: 1 })];
const soyU = [card('soy'), card('tempura')];
assert.deepStrictEqual(pts('soy', 'scoreRound', [soyT, soyU]), [4, 0]);
assert.deepStrictEqual(pts('tea', 'scoreRound', [[card('tea'), card('tempura'), card('tempura'), card('tempura')]]), [3]);
// uramaki race
const ur = (...v) => v.map((n) => card('uramaki', { rolls: n }));
{
  const sc = {};
  const d = C.BY_ID.uramaki;
  let t = [[ur(5, 5)[0], ur(5)[0]], [ur(5)[0]], []];
  d.onTurnEnd(ctxOf(t, sc)); // p0 reaches 10 -> 8pts
  t = [t[0], [ur(5)[0], ur(5)[0], ur(5)[0]], [ur(4)[0]]]; // p1 15 → second: 5
  d.onTurnEnd(ctxOf(t, sc));
  const r = d.scoreRound(ctxOf(t, sc));
  assert.strictEqual(r.p0.pts, 8); assert.strictEqual(r.p1.pts, 5); assert.strictEqual(r.p2.pts, 2);
}
// menu validation
assert.strictEqual(C.validateMenu(C.PRESETS[0].menu, 4).length, 0);
assert.ok(C.validateMenu(C.PRESETS[2].menu, 7).length > 0); // menu card not allowed at 7
for (let n = 2; n <= 8; n++) for (let i = 0; i < 50; i++) assert.strictEqual(C.validateMenu(C.randomMenu(n), n).length, 0, 'random menu invalid for ' + n);
console.log('✓ scoring unit tests');

// --- full games with bots ---
let games = 0;
for (let n = 2; n <= 8; n++) {
  for (let rep = 0; rep < 40; rep++) {
    const menu = rep % 8 === 0 ? C.PRESETS[rep / 8 % C.PRESETS.length | 0].menu : C.randomMenu(n);
    if (C.validateMenu(menu, n).length) continue;
    const ids = Array.from({ length: n }, (_, i) => 'p' + i);
    const g = new Game(ids, menu);
    let guard = 0, seenRoundEnd = 0;
    while (g.phase !== 'gameEnd') {
      if (++guard > 5000) throw new Error('stuck: ' + n + ' ' + g.phase);
      if (g.phase === 'roundEnd') { seenRoundEnd++; g.next(); continue; }
      // hand sizes must be equal across players at pick time
      if (g.phase === 'pick') {
        const sizes = new Set(g.players.map((p) => p.hand.length));
        assert.strictEqual(sizes.size, 1, 'unequal hands');
        assert.strictEqual([...sizes][0], g.handSize - g.turn + 1);
      }
      let moved = false;
      for (const id of ids) moved = g.botMove(id) || moved;
      if (!moved) throw new Error('no progress in phase ' + g.phase);
    }
    assert.strictEqual(seenRoundEnd, 2);
    assert.strictEqual(g.sheet.rounds.length, 3);
    g.players.forEach((p) => assert.ok(Number.isFinite(p.total)));
    const sumSheet = g.players.map((p) => g.sheet.rounds.reduce((a, r) => a + r.totals[p.id], 0) + g.sheet.desserts.totals[p.id]);
    sumSheet.forEach((s, i) => assert.strictEqual(s, g.players[i].total));
    const dessertCount = g.players.reduce((a, p) => a + p.fridge.concat(p.table).filter((c) => C.BY_ID[c.type].cat === 'dessert' && !c.copy).length, 0);
    assert.strictEqual(dessertCount, n <= 5 ? 10 : 15, 'dessert count');
    assert.ok(g.standings[0].rank === 1);
    games++;
  }
}
console.log('✓ ' + games + ' full bot games (2–8 players) completed with consistent scores');
