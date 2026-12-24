# Five Hundred

A table for playing 500 against three bots, with the 45-card American deck. It all runs
in the browser: no server, and nothing to install to play.

**Nothing here is proved.** The solver is written in C and compiled to WebAssembly, unlike
the Pfeffer engine in the rest of this repo. The tests check it against a plain search,
card by card, on 1,500 small random deals of up to three cards each.

```sh
npm install
npm run dev        # play at http://localhost:5173
npm test           # rules, whole games, and the solver against a plain search
npm run build      # one self-contained dist/index.html
npm run match      # solver bots against rule-of-thumb bots, each deal played both ways
npm run solver     # recompile the solver after changing it
```

## Rebuilding the solver

`src/engine/solver-wasm.ts` is `solver/solver.c` compiled to WebAssembly and stored as
base64. You can rebuild it and get the same bytes. The compiler is Zig 0.17.1, pinned by
hash in `solver/requirements.txt`, and the build command is in `solver/build.sh`.

```sh
python3 -m pip install --require-hashes -r solver/requirements.txt
solver/build.sh --check   # rebuild, and fail unless it matches the committed file
```

The WebAssembly is 5,336 bytes, with this SHA-256:
`76c69d3539774164a7fb37a247523f93cc766740ea542bcbd6d8eb7f82eb96ec`

## House rules

- 45 cards, fours to aces and a joker. Ten each, and five in the kitty.
- One bid each, starting left of the dealer. If everyone passes, the next dealer deals.
- Bids are 6 to 10 tricks. Six is worth 40 in spades, 60 clubs, 80 diamonds, 100 hearts
  and 120 no-trump, and each level up adds 100.
- Nullo is worth 250, so it beats 8 spades and loses to 8 clubs.
- The high bidder takes the kitty, puts five cards back and leads.
- In nullo the bidder must take no tricks, there's no trump, and their partner sits out.
- Trump runs joker, right bower, left bower, ace and down.
- Without trump the joker always wins, but it can be played only when you have none of the
  suit led. Leading it means naming the suit the others follow, which can't be one you've
  shown you're out of.
- A made bid scores its value, and a missed one loses it. Defenders score 10 a trick either
  way. In nullo they score 10 for each trick the bidder takes.
- Making a bid and taking all ten tricks earns 100 more. Nullo has no such bonus.
- 500 wins, and if both sides get there on one hand the bidders win. Minus 500 loses.

The values are in `RULES` in `src/engine/game.ts`.

## The bots

A bot deals the cards it can't see at random, many times, in ways that fit what it knows:
how many cards each seat has, the suits they've shown they're out of, and what they bid or
that they passed. The solver plays each deal out perfectly, and the bot takes the choice that
helps most, on average, to win the game from the current score.

The solver lets everyone see all the cards, which flatters the bidder. So a bid counts as
likely, not certain, to go the way the solver says: one it just makes is made 72% of the time,
measured over 177 hands. If someone has already bid, the bot also plays out their contract on
the same deals, to see what passing is worth, and it needs a much better case to bid over its
partner than over an opponent.

Over 136 whole games, two of these bots won 89 (65%, give or take 9) against two of the
version before. They did it by judging the score, not by scoring more: points a hand came out
even. They bid a lot, and made 59% of their bids. The bar for bidding over a partner has been
raised since, from 100 to 150.

## Looking back at hands

On its claude.ai page the table saves each hand to that page's private database: the deal,
every bid, discard and card, and what the bots thought each option was worth. Claude can read
it there when you give feedback, and **Flag last move** marks a spot to look at. Run anywhere
else, nothing is saved.

| Path | Contents |
|---|---|
| `src/record.ts` | Saves the hands |
| `solver/solver.c` | The solver: alpha-beta with move ordering and remembered positions |
| `src/engine/cards.ts`, `game.ts` | The rules, as pure state changes |
| `src/engine/bots.ts` | The solver bots |
| `src/engine/rules-bot.ts` | The rule-of-thumb bots, also the stand-in if the solver can't start |
| `src/engine/pool.ts` | Runs the solver on several threads |
| `match.ts` | The match between the two kinds of bot |
