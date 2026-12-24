// Plays two kinds of bot against each other, and says which side does better.
// Each deal is played twice with the same cards, once with the first kind in
// seats 0 and 2 and once in seats 1 and 3, so the luck of the cards cancels
// out and what's left is how well each side bids and plays.
//
//   npx tsx match.ts [DEALS] [SEED] [FIRST] [SECOND]
//
// The kinds are `points` (the engine, playing and bidding for points, the
// default first), `tricks` (the engine, playing for tricks) and `rules` (the
// rule-of-thumb bots, the default second).
//
// The engine is at PFEFFER_ENGINE, or ~/cli.

import { availableParallelism, homedir } from 'node:os'
import { join } from 'node:path'
import { type Game, type Seat, type Team, apply, bidName, newGame, teamOf } from '../app/src/pfeffer/engine/game.ts'
import { botCall, botGive, botPlay, botTrump } from '../app/src/pfeffer/engine/bots.ts'
import { startPool } from './engine.ts'
import { type Asker, type Voids, engineCall, engineGive, enginePlay, engineTrump, noVoids, noteVoid, pointsCall, pointsPlay, pointsTrump } from './bots.ts'

const DEALS = Number(process.argv[2] ?? 40)
const SEED = Number(process.argv[3] ?? 1)
type Kind = 'points' | 'tricks' | 'rules'
const FIRST = (process.argv[4] ?? 'points') as Kind
const SECOND = (process.argv[5] ?? 'rules') as Kind
for (const k of [FIRST, SECOND]) {
  if (!['points', 'tricks', 'rules'].includes(k)) {
    console.error(`Unknown kind of bot: ${k}. The kinds are points, tricks and rules.`)
    process.exit(1)
  }
}
const ENGINE = process.env.PFEFFER_ENGINE ?? join(homedir(), 'cli')
const PROCESSES = Number(process.env.PFEFFER_PROCESSES ?? Math.min(8, Math.max(1, availableParallelism() - 1)))

function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Result = {
  engineTeam: Team
  bidder: Seat
  bid: string
  made: boolean
  engineBid: boolean
  enginePoints: number
  rulesPoints: number
}

/** Plays one hand from the deal, with the engine's bots as `engineTeam`. */
async function playHand(engine: Asker, deal: number, engineTeam: Team): Promise<Result> {
  let g: Game = newGame(seeded(SEED * 100003 + deal))
  let voids: Voids = noVoids()
  while (g.phase !== 'handDone' && g.phase !== 'gameOver') {
    if (g.phase === 'trickDone') {
      g = apply(g, { type: 'collect' })
      continue
    }
    const kind = teamOf(g.turn) === engineTeam ? FIRST : SECOND
    if (g.phase === 'bidding') {
      const call = kind === 'points' ? await pointsCall(engine, g) : kind === 'tricks' ? await engineCall(engine, g) : botCall(g)
      g = apply(g, { type: 'call', call })
    } else if (g.phase === 'trump') {
      const trump = kind === 'points' ? await pointsTrump(engine, g) : kind === 'tricks' ? await engineTrump(engine, g) : botTrump(g)
      g = apply(g, { type: 'trump', trump })
    } else if (g.phase === 'exchange') {
      g = apply(g, { type: 'give', card: kind === 'rules' ? botGive(g) : engineGive(g) })
    } else {
      const card =
        kind === 'points' ? await pointsPlay(engine, g, voids) : kind === 'tricks' ? await enginePlay(engine, g, voids) : botPlay(g)
      noteVoid(voids, g, card)
      g = apply(g, { type: 'play', card })
    }
  }
  const r = g.result!
  const other: Team = engineTeam === 0 ? 1 : 0
  return {
    engineTeam,
    bidder: r.bidder,
    bid: bidName(r.bid),
    made: r.made,
    engineBid: teamOf(r.bidder) === engineTeam,
    enginePoints: r.points[engineTeam],
    rulesPoints: r.points[other],
  }
}

const engine = startPool(ENGINE, PROCESSES)
if (!engine) {
  console.error(`No engine at ${ENGINE}. Set PFEFFER_ENGINE to where cli is.`)
  process.exit(1)
}
console.log(`${FIRST} against ${SECOND}: ${DEALS} deals, each played twice, with ${engine.size} engine processes`)

const started = Date.now()
const results: Result[] = []
let done = 0
// Several hands at once, so the engine processes stay busy.
const queue = Array.from({ length: DEALS }, (_, d) => d)
await Promise.all(
  Array.from({ length: engine.size }, async () => {
    for (let d = queue.shift(); d !== undefined; d = queue.shift()) {
      const pair = await Promise.all([playHand(engine, d, 0), playHand(engine, d, 1)])
      results.push(...pair)
      done++
      if (done % 5 === 0 || done === DEALS) {
        const s = ((Date.now() - started) / 1000).toFixed(0)
        console.log(`  ${done} of ${DEALS} deals (${s} s)`)
      }
    }
  }),
)

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const pct = (n: number, of: number) => (of === 0 ? '-' : `${((100 * n) / of).toFixed(0)}%`)
const engineTotal = sum(results.map((r) => r.enginePoints))
const rulesTotal = sum(results.map((r) => r.rulesPoints))

// Per deal: the engine side's two scores against the rules side's two.
const byDeal = new Map<number, number>()
results.forEach((r, k) => {
  const d = Math.floor(k / 2)
  byDeal.set(d, (byDeal.get(d) ?? 0) + r.enginePoints - r.rulesPoints)
})
const wins = [...byDeal.values()].filter((v) => v > 0).length
const ties = [...byDeal.values()].filter((v) => v === 0).length

const bids = (engineSide: boolean) => results.filter((r) => r.engineBid === engineSide)
const made = (rs: Result[]) => rs.filter((r) => r.made).length
const pfeffer = (rs: Result[]) => rs.filter((r) => r.bid === 'pfeffer')

const e = bids(true)
const b = bids(false)
console.log()
const [A, B] = [FIRST, SECOND]
console.log(`Points per hand:   ${A} ${(engineTotal / results.length).toFixed(2)},  ${B} ${(rulesTotal / results.length).toFixed(2)}`)
console.log(`Margin per hand:   ${((engineTotal - rulesTotal) / results.length).toFixed(2)} points to ${A}`)
console.log(`Deals won:         ${A} ${wins}, ${B} ${DEALS - wins - ties}, even ${ties}  (both plays of a deal together)`)
console.log(`Hands bid:         ${A} ${e.length}, ${B} ${b.length}`)
console.log(`Bids made:         ${A} ${pct(made(e), e.length)},  ${B} ${pct(made(b), b.length)}`)
console.log(`Pfeffer bids:      ${A} ${pfeffer(e).length} (${made(pfeffer(e))} made),  ${B} ${pfeffer(b).length} (${made(pfeffer(b))} made)`)
console.log(`Time:              ${((Date.now() - started) / 1000).toFixed(0)} s`)
process.exit(0)
