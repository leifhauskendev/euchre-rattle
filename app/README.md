# Pfeffer table

A React app for playing Pfeffer against three bots. For now it runs entirely in
the browser: the rules are in TypeScript, in `src/engine/`, and mirror the
Rattle crate's definitions in `../specs/Lib.antt`. Later the bots and the rules
check will come from the proved Rattle engine, through a small web server.

```sh
npm install
npm run dev      # play at http://localhost:5173
npm test         # rules tests, plus 300 whole bot-vs-bot games
npm run build    # one self-contained dist/index.html
```

## House rules

- 24-card deck, six cards each. You sit across from Partner, against West and East.
- Bidding goes once around, starting left of the dealer: pass, 4, 5, 6 or pfeffer,
  each higher than the last. If everyone passes, the dealer is stuck with at least 4.
- The high bidder names trump or no-trump (aces high, jacks plain).
- Pfeffer: the bidder passes one card to their partner, gets back the partner's best
  card, and plays alone for all six tricks.
- Trump hands: left of the dealer leads first. No-trump: right of the bidder leads.
- Scoring: a made bid scores a point a trick; a missed bid is -5. Pfeffer is +12 or -10.
  Defenders score a point a trick, and -5 if they take none. First to 42 wins; if both
  pass 42 on the same hand, the higher score wins and a tie goes to the bidders.

## Layout

| Path | Contents |
|---|---|
| `src/engine/cards.ts` | Suits, bowers, legal plays, trick winner |
| `src/engine/game.ts` | A whole game as pure state changes: deal, bid, trump, swap, play, score |
| `src/engine/bots.ts` | Rule-of-thumb bots, until the solver exists |
| `src/engine/engine.test.ts` | Tests |
| `src/App.tsx`, `src/index.css` | The table |
