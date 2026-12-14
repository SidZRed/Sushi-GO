/* ==========================================================================
   cards.js — THE CARD REGISTRY (shared by server and browser)

   To add a new card: add one `def({...})` block below. That's it.
   The rules page, menu builder, card faces and score sheet are all generated
   from this file. See README.md → "Adding new cards".

   Card definition fields
   ----------------------
   id         unique key
   cat        'nigiri' | 'roll' | 'appetizer' | 'special' | 'dessert'
   name       display name (optional jp = Japanese name, not shown)
   img        optional image URL for the card face (instead of the emoji)
   emoji      face emoji (or give each variant its own)
   bg         pastel card colour          color  "colour group" (Soy Sauce / Tea count these)
   count      copies in the deck          variants  [{key,name,emoji,count,props}] for cards with several faces
   minPlayers / maxPlayers   restrict to some player counts
   desc       full rule text (shown on rules page)     hint  very short text on the card
   badge(c)   small number shown on card corner

   Hooks (all optional)
   --------------------
   onPlay(game, player, card)   runs when the card is played. Return 'discard' to not keep it on the table.
   onTurnEnd(ctx)               runs after every turn
   scoreRound(ctx) -> {playerId:{pts,note}}    scored at end of each round (table cards)
   scoreGame(ctx)  -> {playerId:{pts,note}}    scored once at the very end (desserts)
   ctx = { players:[{id, table:[cards]}], n, scratch }
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SushiCards = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATS = {
    nigiri:    { name: 'Nigiri',     jp: '握り',   icon: '🍣' },
    roll:      { name: 'Rolls',      jp: '巻き',   icon: '🍥' },
    appetizer: { name: 'Appetizers', jp: '前菜',   icon: '🥟' },
    special:   { name: 'Specials',   jp: '特別',   icon: '🥢' },
    dessert:   { name: 'Desserts',   jp: 'デザート', icon: '🍮' },
  };
  const CAT_ORDER = ['nigiri', 'roll', 'appetizer', 'special', 'dessert'];

  /* Menu rules: how many of each category a menu needs (Nigiri is always in; Wasabi counts as a special). */
  const MENU_RULES = { roll: 1, appetizer: 3, special: 2, dessert: 1 };

  /* ---------- scoring helpers ---------- */
  const trunc = Math.trunc;
  const ord = (n) => (['', '1st', '2nd', '3rd'][n] || n + 'th');

  // Rank players by value (desc). Ties split the points of the place they share (rounded down) and use up that many places.
  function ranked(entries, awards) {
    const sorted = entries.filter((e) => e.v > 0).sort((a, b) => b.v - a.v);
    const out = {};
    let place = 0;
    while (sorted.length && place < awards.length) {
      const v = sorted[0].v;
      const group = sorted.filter((e) => e.v === v);
      sorted.splice(0, group.length);
      const pts = trunc(awards[place] / group.length);
      group.forEach((e) => (out[e.id] = { pts, place: place + 1, tied: group.length > 1 }));
      place += group.length;
    }
    return out;
  }
  // "Most gets +A, fewest gets -B" with ties splitting. Nothing happens if everyone is tied.
  function mostFewest(entries, most, fewest, useFewest) {
    const out = {};
    const vs = entries.map((e) => e.v);
    const max = Math.max(...vs), min = Math.min(...vs);
    if (max === min) return out;
    const top = entries.filter((e) => e.v === max);
    top.forEach((e) => (out[e.id] = { pts: trunc(most / top.length), tag: 'most' }));
    if (useFewest) {
      const low = entries.filter((e) => e.v === min);
      low.forEach((e) => (out[e.id] = { pts: trunc(fewest / low.length), tag: 'fewest' }));
    }
    return out;
  }
  const mine = (p, type) => p.table.filter((c) => c.type === type);
  function perPlayer(ctx, type, fn) {
    const out = {};
    for (const p of ctx.players) {
      const cs = mine(p, type);
      if (cs.length) out[p.id] = fn(cs, p);
    }
    return out;
  }
  const sumProp = (cs, k) => cs.reduce((a, c) => a + (c.props[k] || 0), 0);
  function colourSets(table) {
    const m = {};
    table.forEach((c) => { const g = DEFS_BY_ID[c.type].color || c.type; m[g] = (m[g] || 0) + 1; });
    return m;
  }

  /* ---------- the cards ---------- */
  const DEFS = [];
  const DEFS_BY_ID = {};
  function def(d) { DEFS.push(d); DEFS_BY_ID[d.id] = d; return d; }

  /* ===== NIGIRI (always in the game) ===== */
  def({
    id: 'nigiri', cat: 'nigiri', name: 'Nigiri', jp: '握り', emoji: '🍣', color: 'nigiri', bg: '#FFE8B0', locked: true,
    variants: [
      { key: 'egg',    name: 'Egg Nigiri',    jp: '卵',   emoji: '🍳', count: 5,  props: { value: 1 } },
      { key: 'salmon', name: 'Salmon Nigiri', jp: '鮭',   emoji: '🍣', count: 10, props: { value: 2 }, bg: '#FFD0BE' },
      { key: 'squid',  name: 'Squid Nigiri',  jp: 'イカ', emoji: '🦑', count: 5,  props: { value: 3 }, bg: '#F6C9E0' },
    ],
    hint: 'Egg 1 · Salmon 2 · Squid 3',
    desc: 'Egg = 1 point, Salmon = 2, Squid = 3. If you play a Nigiri while you have an unused Wasabi on your table, it lands on the Wasabi and scores triple.',
    badge: (c) => String(c.props.value),
    onPlay(g, p, c) {
      const w = p.table.find((x) => x.type === 'wasabi' && !x.used);
      if (w) { w.used = true; c.wasabi = true; }
    },
    scoreRound: (ctx) => perPlayer(ctx, 'nigiri', (cs) => {
      let pts = 0, boosted = 0;
      cs.forEach((c) => { pts += c.props.value * (c.wasabi ? 3 : 1); if (c.wasabi) boosted++; });
      return { pts, note: cs.length + ' nigiri' + (boosted ? ', ' + boosted + ' on wasabi' : '') };
    }),
  });
  def({
    id: 'wasabi', cat: 'special', name: 'Wasabi', jp: 'わさび', emoji: '🌿', color: 'wasabi', bg: '#CFF0B8', count: 6, locked: true,
    hint: 'Next Nigiri ×3',
    desc: 'Triples the value of the next Nigiri you play. Play the Wasabi first — a Wasabi with no Nigiri on it scores nothing.',
  });

  /* ===== ROLLS (pick one per game) ===== */
  def({
    id: 'maki', cat: 'roll', name: 'Maki Roll', jp: '巻き', emoji: '🍥', color: 'maki', bg: '#FFC7C7',
    variants: [
      { key: 'm1', emoji: '🍥', count: 6,  props: { rolls: 1 } },
      { key: 'm2', emoji: '🍥', count: 12, props: { rolls: 2 } },
      { key: 'm3', emoji: '🍥', count: 8,  props: { rolls: 3 } },
    ],
    hint: 'Most rolls: 6 · 2nd: 3',
    desc: 'Count the maki rolls on your cards (1, 2 or 3 each). Most rolls scores 6 points, second most scores 3 (with 6–8 players: 6 / 4 / 2 for first / second / third). Ties split the points of that place (rounded down) and use up the places below.',
    badge: (c) => String(c.props.rolls),
    scoreRound: (ctx) => {
      const awards = ctx.n >= 6 ? [6, 4, 2] : [6, 3];
      const vals = ctx.players.map((p) => ({ id: p.id, v: sumProp(mine(p, 'maki'), 'rolls') }));
      const r = ranked(vals, awards);
      const out = {};
      vals.forEach((e) => { if (e.v > 0) out[e.id] = { pts: r[e.id] ? r[e.id].pts : 0, note: e.v + ' rolls' + (r[e.id] ? ' · ' + ord(r[e.id].place) : '') }; });
      return out;
    },
  });
  def({
    id: 'temaki', cat: 'roll', name: 'Temaki', jp: '手巻き', emoji: '🌯', color: 'temaki', bg: '#C9E7FF', count: 12,
    hint: 'Most +4 · Fewest −4',
    desc: 'Count your Temaki hand rolls. Most Temaki scores +4, fewest scores −4 (no penalty in a 2-player game). Ties split the points. If everyone is tied, nobody scores.',
    scoreRound: (ctx) => {
      const vals = ctx.players.map((p) => ({ id: p.id, v: mine(p, 'temaki').length }));
      const r = mostFewest(vals, 4, -4, ctx.n > 2);
      const out = {};
      vals.forEach((e) => { if (e.v > 0 || r[e.id]) out[e.id] = { pts: r[e.id] ? r[e.id].pts : 0, note: e.v + ' temaki' + (r[e.id] ? ' · ' + r[e.id].tag : '') }; });
      return out;
    },
  });
  def({
    id: 'uramaki', cat: 'roll', name: 'Uramaki', jp: '裏巻き', emoji: '🍘', color: 'uramaki', bg: '#E6D5F7',
    variants: [
      { key: 'u3', emoji: '🍘', count: 4, props: { rolls: 3 } },
      { key: 'u4', emoji: '🍘', count: 4, props: { rolls: 4 } },
      { key: 'u5', emoji: '🍘', count: 4, props: { rolls: 5 } },
    ],
    hint: 'First to 10 rolls: 8 · 5 · 2',
    desc: 'A race! Each card shows 3, 4 or 5 rolls. The first player to reach 10 or more rolls scores 8 points right away, the second 5, the third 2. Players who finish on the same turn are ranked by their roll count. At the end of the round, anyone who did not reach 10 fights for the places that are left by roll count. Ties split the points.',
    badge: (c) => String(c.props.rolls),
    onTurnEnd(ctx) {
      const s = ctx.scratch.uramaki || (ctx.scratch.uramaki = { place: 0, done: {} });
      const vals = ctx.players
        .map((p) => ({ id: p.id, v: sumProp(mine(p, 'uramaki'), 'rolls') }))
        .filter((e) => e.v >= 10 && !s.done[e.id]);
      if (!vals.length) return;
      const r = ranked(vals, [8, 5, 2].slice(s.place));
      vals.forEach((e) => { s.done[e.id] = { pts: r[e.id] ? r[e.id].pts : 0, place: r[e.id] ? r[e.id].place + s.place : null, finished: true }; });
      s.place += vals.length;
    },
    scoreRound(ctx) {
      const s = ctx.scratch.uramaki || (ctx.scratch.uramaki = { place: 0, done: {} });
      const vals = ctx.players.map((p) => ({ id: p.id, v: sumProp(mine(p, 'uramaki'), 'rolls') }));
      const rest = vals.filter((e) => !s.done[e.id]);
      const r = ranked(rest, [8, 5, 2].slice(s.place));
      const out = {};
      vals.forEach((e) => {
        if (e.v <= 0) return;
        if (s.done[e.id]) out[e.id] = { pts: s.done[e.id].pts, note: e.v + ' rolls · finished' + (s.done[e.id].place ? ' ' + ord(s.done[e.id].place) : '') };
        else out[e.id] = { pts: r[e.id] ? r[e.id].pts : 0, note: e.v + ' rolls' + (r[e.id] ? ' · ' + ord(r[e.id].place + s.place) : '') };
      });
      return out;
    },
  });

  /* ===== APPETIZERS (pick three per game) ===== */
  def({
    id: 'tempura', cat: 'appetizer', name: 'Tempura', jp: '天ぷら', emoji: '🍤', color: 'tempura', bg: '#FFD9A0', count: 8,
    hint: '2 = 5 pts',
    desc: 'Every pair of Tempura scores 5 points. A single leftover Tempura scores nothing.',
    scoreRound: (ctx) => perPlayer(ctx, 'tempura', (cs) => ({ pts: Math.floor(cs.length / 2) * 5, note: cs.length + ' → ' + Math.floor(cs.length / 2) + ' pair(s)' })),
  });
  def({
    id: 'sashimi', cat: 'appetizer', name: 'Sashimi', jp: '刺身', emoji: '🐟', color: 'sashimi', bg: '#FFC4D6', count: 8,
    hint: '3 = 10 pts',
    desc: 'Every set of three Sashimi scores 10 points. Leftovers score nothing.',
    scoreRound: (ctx) => perPlayer(ctx, 'sashimi', (cs) => ({ pts: Math.floor(cs.length / 3) * 10, note: cs.length + ' → ' + Math.floor(cs.length / 3) + ' set(s)' })),
  });
  def({
    id: 'dumpling', cat: 'appetizer', name: 'Dumpling', jp: '餃子', emoji: '🥟', color: 'dumpling', bg: '#D9CCFF', count: 8,
    hint: '1·3·6·10·15',
    desc: 'The more Dumplings, the more each is worth: 1 = 1 point, 2 = 3, 3 = 6, 4 = 10, 5 or more = 15.',
    scoreRound: (ctx) => perPlayer(ctx, 'dumpling', (cs) => ({ pts: [0, 1, 3, 6, 10, 15][Math.min(cs.length, 5)], note: cs.length + ' dumplings' })),
  });
  def({
    id: 'eel', cat: 'appetizer', name: 'Eel', jp: 'うなぎ', emoji: '🍢', color: 'eel', bg: '#BFD0F5', count: 8,
    hint: '1 = −3 · 2+ = 7',
    desc: 'One Eel alone costs you 3 points. Two or more Eel score 7 points in total (just once, however many you have).',
    scoreRound: (ctx) => perPlayer(ctx, 'eel', (cs) => ({ pts: cs.length === 1 ? -3 : 7, note: cs.length + ' eel' })),
  });
  def({
    id: 'tofu', cat: 'appetizer', name: 'Tofu', jp: '豆腐', emoji: '🥡', color: 'tofu', bg: '#F4F1E8', count: 8,
    hint: '1 = 2 · 2 = 6 · 3+ = 0',
    desc: 'One Tofu scores 2 points, two Tofu score 6 points — but three or more Tofu are too much and score nothing.',
    scoreRound: (ctx) => perPlayer(ctx, 'tofu', (cs) => ({ pts: [0, 2, 6][cs.length] || 0, note: cs.length + ' tofu' })),
  });
  const SHAPES = ['circle', 'square', 'triangle', 'rectangle'];
  const SHAPE_ICON = { circle: '●', square: '■', triangle: '▲', rectangle: '▬' };
  def({
    id: 'onigiri', cat: 'appetizer', name: 'Onigiri', jp: 'おにぎり', emoji: '🍙', color: 'onigiri', bg: '#E4E4E4',
    variants: SHAPES.map((s) => ({ key: s, emoji: '🍙', count: 2, props: { shape: s } })),
    hint: 'Sets of different shapes: 1·4·9·16',
    desc: 'Each Onigiri has a shape (● ■ ▲ ▬). Make sets of different shapes: a set of 1 shape = 1 point, 2 = 4, 3 = 9, 4 = 16. A card can only be in one set; you can score several sets.',
    badge: (c) => SHAPE_ICON[c.props.shape],
    scoreRound: (ctx) => perPlayer(ctx, 'onigiri', (cs) => {
      const cnt = {};
      cs.forEach((c) => (cnt[c.props.shape] = (cnt[c.props.shape] || 0) + 1));
      let pts = 0, sets = [];
      for (;;) {
        const k = Object.keys(cnt).filter((s) => cnt[s] > 0);
        if (!k.length) break;
        k.forEach((s) => cnt[s]--);
        pts += [0, 1, 4, 9, 16][k.length];
        sets.push(k.length);
      }
      return { pts, note: 'sets of ' + sets.join(', ') };
    }),
  });
  def({
    id: 'edamame', cat: 'appetizer', name: 'Edamame', jp: '枝豆', emoji: '🌱', color: 'edamame', bg: '#D8F2B0', count: 8, minPlayers: 3,
    hint: '1 pt per rival with edamame',
    desc: 'Each Edamame you have scores 1 point for every opponent who also has at least one Edamame (at most 4 points per card). Not used in 2-player games.',
    scoreRound(ctx) {
      const have = ctx.players.filter((p) => mine(p, 'edamame').length > 0);
      return perPlayer(ctx, 'edamame', (cs, p) => {
        const opp = have.filter((x) => x.id !== p.id).length;
        return { pts: cs.length * Math.min(opp, 4), note: cs.length + ' × ' + Math.min(opp, 4) };
      });
    },
  });
  def({
    id: 'miso', cat: 'appetizer', name: 'Miso Soup', jp: '味噌汁', emoji: '🍲', color: 'miso', bg: '#F5DDB8', count: 8,
    hint: '3 pts — unless someone else plays one too!',
    desc: 'Worth 3 points. But if ANOTHER player also plays a Miso Soup on the same turn (also through Chopsticks, Menu or Special Order), all Miso Soups played that turn are discarded and score nothing.',
    scoreRound: (ctx) => perPlayer(ctx, 'miso', (cs) => ({ pts: cs.length * 3, note: cs.length + ' miso' })),
  });

  /* ===== SPECIALS ===== */
  def({
    id: 'chopsticks', cat: 'special', name: 'Chopsticks', jp: 'お箸', emoji: '🥢', color: 'chopsticks', bg: '#E9D3B5', count: 3, noCopy: true,
    hint: 'Later: take 2 cards',
    desc: 'Play it now; it waits on your table. On a LATER turn, lock in a card as usual and tick “Use chopsticks”: after everyone reveals, you take a second card from your hand. The Chopsticks go back into the hand you pass on.',
  });
  def({
    id: 'soy', cat: 'special', name: 'Soy Sauce', jp: '醤油', emoji: '🍶', color: 'soy', bg: '#D9C9C0', count: 3,
    hint: '4 pts if most colours',
    desc: 'Each Soy Sauce scores 4 points if you have the most different card colours on your table (tied players all score). Each card type has its own colour; the three Nigiri share one.',
    scoreRound(ctx) {
      const per = ctx.players.map((p) => ({ id: p.id, v: Object.keys(colourSets(p.table)).length }));
      const max = Math.max(...per.map((e) => e.v));
      return perPlayer(ctx, 'soy', (cs, p) => {
        const v = per.find((e) => e.id === p.id).v;
        return { pts: v === max ? cs.length * 4 : 0, note: v + ' colours' + (v === max ? ' · most' : '') };
      });
    },
  });
  def({
    id: 'tea', cat: 'special', name: 'Tea', jp: 'お茶', emoji: '🍵', color: 'tea', bg: '#C8EBD0', count: 3,
    hint: 'Pts = your biggest colour set',
    desc: 'Each Tea scores 1 point per card in your largest set of cards that share a colour (Tea cards count too; the three Nigiri share one colour).',
    scoreRound: (ctx) => perPlayer(ctx, 'tea', (cs, p) => {
      const sets = colourSets(p.table);
      const best = Math.max(...Object.values(sets));
      return { pts: cs.length * best, note: cs.length + ' tea × biggest set ' + best };
    }),
  });
  def({
    id: 'menu', cat: 'special', name: 'Menu', jp: 'メニュー', emoji: '📜', color: 'menu', bg: '#FFE3F0', count: 3, maxPlayers: 6, noMenu: true, noCopy: true,
    hint: 'Draw 4, keep 1',
    desc: 'Play it like any card. After the reveal, draw 4 cards from the spare deck, choose 1 and play it immediately; the other 3 go back. The Menu card is then discarded. Not used with 7–8 players.',
    onPlay(g, p) { g.queueTask(p, { type: 'menu' }); return 'discard'; },
  });
  def({
    id: 'specialorder', cat: 'special', name: 'Special Order', jp: '特別注文', emoji: '🛎️', color: 'specialorder', bg: '#FFF0B8', count: 3, maxPlayers: 6, noMenu: true, noCopy: true,
    hint: 'Copy a card you played',
    desc: 'Play it like any card. After the reveal, choose any card already on your table (except Chopsticks, Menu, Special Order) and play a copy of it right away. If you have nothing to copy, it is discarded. Not used with 7–8 players.',
    onPlay(g, p) { g.queueTask(p, { type: 'copy' }); return 'discard'; },
  });

  /* ===== DESSERTS (pick one per game) — scored once, at the end of round 3 ===== */
  def({
    id: 'pudding', cat: 'dessert', name: 'Pudding', jp: 'プリン', emoji: '🍮', color: 'pudding', bg: '#FFE0B2', count: 15,
    hint: 'End: most +6 · fewest −6',
    desc: 'Kept until the end of the game. Most Puddings scores +6, fewest scores −6 (no penalty in a 2-player game). Ties split the points.',
    scoreGame: (ctx) => {
      const vals = ctx.players.map((p) => ({ id: p.id, v: mine(p, 'pudding').length }));
      const r = mostFewest(vals, 6, -6, ctx.n > 2);
      const out = {};
      vals.forEach((e) => { out[e.id] = { pts: r[e.id] ? r[e.id].pts : 0, note: e.v + ' pudding' + (r[e.id] ? ' · ' + r[e.id].tag : '') }; });
      return out;
    },
  });
  def({
    id: 'gtic', cat: 'dessert', name: 'Green Tea Ice Cream', jp: '抹茶アイス', emoji: '🍨', color: 'gtic', bg: '#D3F5E3', count: 15,
    hint: 'End: 4 = 12 pts',
    desc: 'Kept until the end. Every set of 4 Green Tea Ice Creams scores 12 points; leftovers score nothing.',
    scoreGame: (ctx) => perPlayer(ctx, 'gtic', (cs) => ({ pts: Math.floor(cs.length / 4) * 12, note: cs.length + ' → ' + Math.floor(cs.length / 4) + ' set(s)' })),
  });
  const FR = { wm: '🍉', pa: '🍍', or: '🍊' };
  def({
    id: 'fruit', cat: 'dessert', name: 'Fruit', jp: 'フルーツ', emoji: '🍉', color: 'fruit', bg: '#FFD6D6',
    variants: [
      ['wm', 'wm', 2], ['pa', 'pa', 2], ['or', 'or', 2], ['wm', 'pa', 3], ['pa', 'or', 3], ['or', 'wm', 3],
    ].map(([a, b, n]) => ({ key: a + b, emoji: FR[a] + FR[b], count: n, props: { fruits: [a, b] } })),
    hint: 'End: per fruit 0=−2 … 5+=10',
    desc: 'Each Fruit card shows two fruits (🍉 🍍 🍊). Kept until the end; count each fruit type separately: 0 = −2 points, 1 = 0, 2 = 1, 3 = 3, 4 = 6, 5 or more = 10.',
    scoreGame: (ctx) => {
      const out = {};
      ctx.players.forEach((p) => {
        const cs = mine(p, 'fruit');
        const cnt = { wm: 0, pa: 0, or: 0 };
        cs.forEach((c) => c.props.fruits.forEach((f) => cnt[f]++));
        const pts = Object.values(cnt).reduce((a, n) => a + [-2, 0, 1, 3, 6, 10][Math.min(n, 5)], 0);
        out[p.id] = { pts, note: FR.wm + cnt.wm + ' ' + FR.pa + cnt.pa + ' ' + FR.or + cnt.or };
      });
      return out;
    },
  });

  /* ---------- menus ---------- */
  const PRESETS = [
    { id: 'classic', name: 'Sushi Go! (classic)', menu: ['maki', 'tempura', 'sashimi', 'dumpling', 'chopsticks', 'pudding'] },
    { id: 'first',   name: 'My First Meal',       menu: ['maki', 'tempura', 'sashimi', 'miso', 'tea', 'gtic'] },
    { id: 'sampler', name: 'Party Sampler',       menu: ['temaki', 'tempura', 'dumpling', 'tofu', 'menu', 'gtic'] },
    { id: 'points',  name: 'Points Platter',      menu: ['uramaki', 'sashimi', 'dumpling', 'eel', 'soy', 'fruit'] },
    { id: 'cutthroat', name: 'Cutthroat Combo',   menu: ['temaki', 'edamame', 'miso', 'tofu', 'chopsticks', 'pudding'] },
    { id: 'brain',   name: 'Big Brain',           menu: ['uramaki', 'onigiri', 'tempura', 'eel', 'tea', 'gtic'] },
  ];
  const LOCKED = DEFS.filter((d) => d.locked).map((d) => d.id);
  const ok = (d, n) => n >= (d.minPlayers || 2) && n <= (d.maxPlayers || 8);

  function validateMenu(ids, n) {
    const issues = [];
    const set = new Set(ids.concat(LOCKED));
    const count = { roll: 0, appetizer: 0, special: 0, dessert: 0 };
    set.forEach((id) => {
      const d = DEFS_BY_ID[id];
      if (!d) { issues.push('Unknown card ' + id); return; }
      if (d.cat in count) count[d.cat]++;
      if (!ok(d, n)) issues.push(d.name + ' can’t be used with ' + n + ' players');
    });
    Object.keys(MENU_RULES).forEach((c) => {
      if (count[c] !== MENU_RULES[c]) {
        const left = c === 'special' ? ' (Wasabi counts as one)' : '';
        issues.push('Pick exactly ' + MENU_RULES[c] + ' ' + CATS[c].name.toLowerCase() + left + ' — you have ' + count[c]);
      }
    });
    return issues;
  }
  function randomMenu(n) {
    const pick = (cat, k, exclude) => {
      const pool = DEFS.filter((d) => d.cat === cat && !d.locked && ok(d, n) && !(exclude || []).includes(d.id));
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      return pool.slice(0, k).map((d) => d.id);
    };
    return [].concat(pick('roll', 1), pick('appetizer', 3), pick('special', MENU_RULES.special - 1), pick('dessert', 1));
  }

  /* ---------- general rules (rules page) ---------- */
  const RULES = [
    { title: 'The goal', body: [
      'You are at a sushi restaurant that brings dishes on a conveyor belt. Over 3 rounds you draft cards to build the best-scoring meal. Most points after round 3 wins.',
    ]},
    { title: 'The menu', body: [
      'Before the game the host chooses the menu: Nigiri + Wasabi (always), 1 type of roll, 3 appetizers, 1 more special and 1 dessert. Pick a preset, press 🎲 Random, or build your own. Only the cards on the menu are in the deck.',
    ]},
    { title: 'How a round works', body: [
      'Everyone gets a hand (2–3 players: 10 cards, 4–5: 9, 6–7: 8, 8: 7).',
      '1. Everyone secretly picks ONE card and locks it in. You can change your mind until the last player locks in.',
      '2. All picks are revealed at the same time and placed on your table.',
      '3. Everyone passes their remaining hand to the next player and receives a hand from the previous one. Rounds 1 and 2 pass forward; round 3 passes the other way. The game always shows who you pass to.',
      'Repeat until the hands run out. Then the round is scored (see the Score sheet), table cards are discarded — except desserts, which are kept in your fridge until the end.',
    ]},
    { title: 'Desserts', body: [
      'A few dessert cards are shuffled into each round’s deal (2–5 players: 5, 3, 2 in rounds 1–3; 6–8 players: 7, 5, 3). Desserts score only once, at the very end of the game — so keep an eye on them from round 1.',
    ]},
    { title: 'Extra actions', body: [
      'Some cards (Chopsticks, Menu, Special Order) make you do something extra right after the reveal. When that happens the game asks you to choose, and the round waits for you.',
    ]},
    { title: 'Ties & the winner', body: [
      'Ties for points are split (rounded down) unless a card says otherwise. If players end with the same score, the one with the most desserts wins.',
    ]},
  ];

  return { CATS, CAT_ORDER, MENU_RULES, DEFS, BY_ID: DEFS_BY_ID, PRESETS, LOCKED, RULES, ok, validateMenu, randomMenu, ranked, mostFewest, ord, SHAPES };
});
