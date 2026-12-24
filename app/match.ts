// Plays two solver bots against two rule-of-thumb bots. Each deal is played
// twice with the same cards, with the teams swapped, so the luck of the cards
// mostly cancels out.
//
//   npm run match -- [DEALS] [SEED] [PLAY SAMPLES] [BID SAMPLES] [PASS VALUE] [EDGE] [PARTNER EDGE]

import { availableParallelism } from 'node:os'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { type Game, type Team, apply, newGame, teamOf } from './src/five-hundred/engine/game.ts'
import { type Settings, solverAction } from './src/five-hundred/engine/bots.ts'
import { rulesAction } from './src/five-hundred/engine/rules-bot.ts'
import { loadSolver } from './src/five-hundred/engine/solver.ts'

const [DEALS = 40, SEED = 1, PLAY = 20, BID = 16, PASS = -20, EDGE = 10, PARTNER = 150] = process.argv.slice(2).map(Number)

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Hand = { passed: boolean; solverBid: boolean; bid: string; made: boolean; margin: number; over: number | null }

async function playHand(settings: Settings, seed: number, team: Team): Promise<Hand> {
  let g: Game = newGame(seeded(seed))
  let expected = 0
  settings.onBid = (n) => (expected = n)
  while (g.phase !== 'handDone' && g.phase !== 'gameOver') {
    const a = g.phase !== 'trickDone' && teamOf(g.turn) === team ? await solverAction(g, settings) : rulesAction(g)
    const n: Game = apply(g, a, seeded(seed + 1))
    // Everyone passed: the hand counts as nothing for both sides.
    if (g.phase === 'bidding' && n.phase === 'bidding' && n.dealer !== g.dealer) return { passed: true, solverBid: false, bid: '', made: false, margin: 0, over: null }
    g = n
  }
  const r = g.result!
  return {
    passed: false,
    solverBid: teamOf(r.bidder) === team,
    bid: r.bid.nullo ? 'nullo' : String(r.bid.level),
    made: r.made,
    margin: r.points[team] - r.points[1 - team],
    // How many more tricks the solver expected of its bid than it took.
    over: teamOf(r.bidder) === team && !r.bid.nullo ? expected - r.tricks[team] : null,
  }
}

if (!isMainThread) {
  const solve = loadSolver()
  for (const d of workerData.deals as number[]) {
    const seed = SEED * 100003 + d * 7
    const settings: Settings = {
      solve: async (batch) => batch.map(solve),
      play: { min: PLAY, max: PLAY, ms: 0 },
      bid: { min: BID, max: BID, ms: 0 },
      batch: 8,
      rand: seeded(seed + 3),
      passValue: PASS,
      edge: EDGE,
      partnerEdge: PARTNER,
    }
    parentPort!.postMessage([await playHand(settings, seed, 0), await playHand(settings, seed, 1)])
  }
} else {
  const threads = Math.max(1, availableParallelism())
  const started = Date.now()
  const pairs: Hand[][] = []
  await Promise.all(
    Array.from(
      { length: threads },
      (_, w) =>
        new Promise<void>((done, fail) => {
          const deals = Array.from({ length: DEALS }, (_, d) => d).filter((d) => d % threads === w)
          const worker = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { deals }, execArgv: ['--experimental-strip-types', '--no-warnings'] })
          worker.on('message', (p) => pairs.push(p))
          worker.on('error', fail)
          worker.on('exit', () => done())
        }),
    ),
  )
  const hands = pairs.flat()
  const mean = hands.reduce((s, h) => s + h.margin, 0) / hands.length
  const per = pairs.map((p) => (p[0].margin + p[1].margin) / 2)
  const error = Math.sqrt(per.reduce((s, x) => s + (x - mean) ** 2, 0) / (per.length - 1) / per.length)
  const side = (solver: boolean) => {
    const own = hands.filter((h) => !h.passed && h.solverBid === solver)
    const nullo = own.filter((h) => h.bid === 'nullo')
    const levels = [6, 7, 8, 9, 10].map((l) => own.filter((h) => h.bid === String(l)).length).join('/')
    const pct = own.length ? Math.round((100 * own.filter((h) => h.made).length) / own.length) : 0
    return `${own.length} bids, ${pct}% made; levels 6-10: ${levels}; nullo ${nullo.filter((h) => h.made).length} of ${nullo.length}`
  }
  console.log(`${DEALS} deals, each played twice; ${PLAY} samples a play, ${BID} a bid, pass worth ${PASS}, edge ${EDGE}, over a partner ${PARTNER}`)
  const over = hands.flatMap((h) => (h.over === null ? [] : [h.over]))
  console.log(`Solver optimism:  expected ${(over.reduce((a, b) => a + b, 0) / over.length).toFixed(2)} tricks more than it took, over ${over.length} bids`)
  console.log(`Margin per hand:  ${mean.toFixed(1)} points to the solver bots, give or take ${(2 * error).toFixed(1)}`)
  console.log(`Deals won:        solver ${per.filter((x) => x > 0).length}, rules ${per.filter((x) => x < 0).length}, even ${per.filter((x) => x === 0).length}`)
  console.log(`Solver bots:      ${side(true)}`)
  console.log(`Rules bots:       ${side(false)}`)
  console.log(`All passed:       ${hands.filter((h) => h.passed).length}`)
  console.log(`Time:             ${((Date.now() - started) / 1000).toFixed(0)} s`)
}
