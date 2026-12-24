# euchre-rattle

Card games in the Euchre family, with bots that work out their plays by solving the deals:

- **Pfeffer**, with rules and a solver proved in
  [Rattle](https://github.com/anthropics/rattle), Anthropic's research language for proved code.
- **Five Hundred**, with an unproved solver that runs in the browser.

Both are played in one app, in `app/`. The rest of this page is about the proved Pfeffer engine.

## The proved engine

The rules of play for Pfeffer, a trick-taking card game, written in Rattle.

This is step 1 of a larger plan:

1. **Rules model** (this repo, now): which suit a card follows as, which cards may be played,
   and who wins a trick, each proved to match a written-out definition of the rules.
2. **Double-dummy solver**: with every hand visible, find the best play by minimax, and prove
   that the fast alpha-beta search returns the same value as plain minimax.
3. **Hidden hands**: average over every deal that fits what a player can see, to rate bids and
   plays. What's proved so far is that the card it plays is a legal one, not that it's the best.

> **Status: steps 1 and 2 are proved, and step 3 only in part.** `bazel build //:pfeffer`
> succeeds: every function meets its contract and every theorem below checks, with no axioms.
> But the contract for `choose`, in step 3, says only that it returns a legal card or 255, for no
> card. Nothing proves that it picks the card with the best total. Rattle itself is a research
> preview with known holes, so read "proved" as "proved, if Rattle and AnTT are sound".

## Play it

`app/` is a React app with both games. Opened from the game server in `server/`, its Pfeffer
bots use the proved Rattle engine; [`server/README.md`](server/README.md) has the steps for
running it on Windows with WSL. Opened on its own, Pfeffer has rule-of-thumb bots.
Five Hundred plays the same either way. The house rules are in
[`app/src/pfeffer/README.md`](app/src/pfeffer/README.md) and
[`app/src/five-hundred/README.md`](app/src/five-hundred/README.md).

## What's here

| Path | Contents |
|---|---|
| `src/lib.rt` | Cards, suits, trump, bowers, trick winner and follow-suit checks, with contracts |
| `specs/Lib.antt` | The rules as plain definitions, which the contracts refer to |
| `proofs/Rules.antt` | Theorems about the rules |
| `proofs/Invariants.antt` | The loop invariant for `can_follow` |
| `proofs/Lib.antt` | Turns on Rattle's default tactic for the remaining goals |

### Rules modeled

- 24-card deck, nine through ace, in four suits. `trump` is `None` for a no-trump hand.
- In a trump hand, the jack of trump (right bower) is highest, then the jack of the same color
  (left bower), then A, K, Q, 10, 9 of trump. The left bower **follows as trump**, not as its
  printed suit.
- In the led suit, the ranks run A, K, Q, J, 10, 9. Cards that are neither trump nor the led
  suit can't win.
- You must follow the led suit if you can, and the left bower counts as trump for this.
  Otherwise you may play any card.
- Ties can't happen between real cards, and a later card takes the trick only if it's strictly
  stronger.

Bidding, the pfeffer bid and scoring aren't in the Rattle crate yet. The app implements them
in TypeScript, and they move into Rattle next.

### What's proved

Each function in `src/lib.rt`, apart from `total_value` and `choose` in step 3, is proved to
compute its definition in `specs/Lib.antt`. All of them are proved total: they never panic,
overflow or loop forever. On top of that, `proofs/Rules.antt`
proves these facts about the rules:

- The left bower follows as trump, for each trump suit.
- The right bower has power 13 and the left bower 12, whatever suit was led.
- In no-trump, a jack is an ordinary card of its suit.
- A card that follows suit is always legal, and with no card of the led suit, every card is.
- If you hold a card of the led suit, only such a card is legal.
- The trick's winner is at least as strong as every card in the trick.

### The solver (step 2)

`solve` takes a deal part way through, with every hand face up, and returns how many of the
remaining tricks seats 0 and 2 take when all four players play perfectly. It's proved to
return exactly `value` in `specs/Lib.antt`, a plain minimax definition built on the rules
above, and to always finish without overflowing. Hands are 24-bit sets of cards, with card
`i` numbered suit by suit from the nine of clubs (0) to the ace of spades (23).

It handles four-handed play and pfeffer hands, where `out` names the seat sitting out and
tricks have three cards.

`solve_fast` gives the same answers by alpha-beta search, and is proved to equal `value`
too. Its core, `window(pos, lo, hi)`, is proved to return the value clamped to `lo..=hi`;
the side to move pushes its end of that window as it finds better plays, and once the two
ends meet, the rest of that turn's cards are skipped. With the full window, from 0 to the
cards left, the clamp changes nothing, since a position's value is proved never to exceed
the cards left.

### Playing without seeing the other hands (step 3)

`choose` takes deals that fit what the seat to move knows, its own hand and the trick so
far, adds up each legal card's value over them with the solver, and returns the best card
for its side. Only part of that is proved: it returns a card that seat may play, or 255 for no
card. A version that always returned 255 would pass the same proofs. That it picks the best
card, and that the values add up right, rests on the code and on testing. The command line's
`choose` command makes the deals: it keeps the seat's own hand and deals the cards it can't
see at random to the other seats, keeping each seat's count and the suits it's known to be
out of. `bidvalue` averages the tricks a hand takes with a given trump over random deals,
alone for a pfeffer bid (without the swap, so it underrates pfeffer a little).

### The engine's command line

`cli/` is a program that reads one command a line and answers on one line, for example
`solve H 0 - AHKH 9S9C JHJD TSTC`. `solve` uses alpha-beta, `slow` plain minimax, and
`best` lists each card the seat to move may play with its value, and `choose` and
`bidvalue` play and bid without seeing the other hands. Only the answers come
from the proved crate; the command line's own code is proved safe, but not correct.

`npx tsx server/match.ts DEALS` plays two engine bots against two rule-of-thumb bots, each
deal twice with the teams swapped. `python3 tools/bench.py` times the engine on random deals. On a Hetzner CCX43, a full deal of
six cards each solves in about 9 ms, and alpha-beta agreed with plain minimax on all
1,200 deals of up to three cards each that it checked.

## Building

Rattle has no package registry. Clone it next to this repo and build its toolchain once,
following [its instructions](https://github.com/anthropics/rattle/blob/main/rattle/README.md#building-from-source).
This takes 4 to 6 hours on 12 cores.

```sh
git clone https://github.com/anthropics/rattle.git
git clone https://github.com/leifhauskendev/euchre-rattle.git
cd euchre-rattle
bazel run //:pfeffer.dev    # fast loop: lists each open goal
bazel build //:pfeffer      # the verdict: exits 0 only if every proof checks
```

If your Rattle clone is somewhere else, change the path in `MODULE.bazel`.

### Working with an AI agent

Rattle's repo ships two agent skills, in `skills/rattle` and `skills/antt`. Copy them into your
coding agent's skills folder, run the `.dev` target and have the agent close the goals it
prints. The rule is to fix proofs, never weaken a contract to make one pass.

## Caveats

Rattle is an unmaintained research preview, isn't security audited, and has known holes. This
project is for learning and experiments, not for anything you depend on.

## License

Apache 2.0, the same as Rattle.
