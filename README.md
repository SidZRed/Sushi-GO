# 🍣 Sushi Go

A pick-and-pass sushi card game for 2–8 friends, inspired by Sushi Go Party!. No accounts: one person creates a room, shares the link, everyone plays in the browser (phone or desktop).

## Run it
```
node server.js        # needs Node 18+, no npm install, no dependencies
```
Open http://localhost:3000. `npm test` runs scoring tests plus ~280 simulated full games.

## Host it for friends (pick one)
- **Render.com (free):** push this folder to GitHub → New Web Service → it reads `render.yaml`. Share the URL it gives you.
- **Railway / Fly.io / any VPS:** start command `node server.js` (a `Dockerfile` is included). Uses the `PORT` env var.
- **Tonight, from your laptop:** `node server.js`, then `npx cloudflared tunnel --url http://localhost:3000` (or ngrok) and share the https link.
Rooms live in server memory and expire after 8 idle hours; a restart clears them. Free hosts may sleep when idle — the first load takes ~30s.

## Playing
Create room → send the invite link (or 4-letter code) → host chooses a menu (presets, 🎲 random, or custom) → Start.
Tap a card, press **Lock in**. Dropped connection? Reopen the link; you rejoin automatically (or use the same name). Host can enable auto-play for dropped players. 🤖 bots fill seats for testing. The 🏆 button opens the score sheet (live preview of the current round, per-round breakdown, desserts, totals); a "scoreboard-only" link lets anyone watch without playing.

## Adding new cards
Everything is in `public/cards.js`. Add one `def({...})` block (see the header comment for fields): name, emoji, category, copies, rule text, and a `scoreRound` (or `scoreGame` for desserts) function. The menu builder, rules page, card faces and score sheet pick it up automatically. Cards that need an extra choice use `onPlay` + a task type in `game.js` (`TASKS`; see Menu / Special Order). Add new presets in `PRESETS`.

## Not included yet
Spoon and Takeout Box (the two most complex specials) and the board-game "pass both ways" variant. Menu and Special Order are limited to 2–6 players, as in the original.

Inspired by Sushi Go Party! (Gamewright). Card art here is original/emoji-based; put your own pictures on cards with the `img` field in `public/cards.js`.
