// Bots that ask the Rattle engine. Each falls back to the browser's
// rule-of-thumb bot if the engine is missing or its answer isn't usable, so a
// game never stalls.

import { type Card, type Suit, type Trump, SUITS, effectiveSuit, fullDeck, sameCard, standing } from '../app/src/pfeffer/engine/cards.ts'
import {
  type Bid,
  type BidCall,
  type Game,
  type Seat,
  type Team,
  allowedCalls,
  handPoints,
  legalCards,
  teamOf,
  ledSuit,
  next,
  partnerOf,
} from '../app/src/pfeffer/engine/game.ts'
import { botCall, botGive, botPlay, botTrump } from '../app/src/pfeffer/engine/bots.ts'
import { bidName } from '../app/src/pfeffer/engine/game.ts'
/** Anything that answers engine commands: one process or a pool of them. */
export type Asker = { ask(command: string): Promise<string> }

/** For each seat, the suits it has shown it has none of, by not following suit. */
export type Voids = Set<Suit>[]

export const noVoids = (): Voids => [new Set(), new Set(), new Set(), new Set()]

/** Notes a void when `seat` plays `card` without following the suit led. */
export function noteVoid(voids: Voids, g: Game, card: Card) {
  const led = ledSuit(g)
  if (led !== null && effectiveSuit(card, g.trump) !== led) voids[g.turn].add(led)
}

const cardText = (c: Card) => (c.rank === '10' ? 'T' : c.rank) + c.suit
const handText = (h: Card[]) => (h.length === 0 ? '-' : h.map(cardText).join(''))
const trumpText = (t: Trump) => t ?? 'N'

/** The engine's words for a position: trump, leader, seat out, hands, trick. */
export function positionText(g: Game): string {
  const leader = g.trick.length > 0 ? g.trick[0].seat : g.turn
  const words = [trumpText(g.trump), String(leader), g.sittingOut === null ? '-' : String(g.sittingOut), ...g.hands.map(handText)]
  if (g.trick.length > 0) words.push(g.trick.map((p) => cardText(p.card)).join(''))
  return words.join(' ')
}

const voidsText = (v: Voids) => v.map((s) => (s.size === 0 ? '-' : [...s].join(''))).join('/')

/** Fewer sample deals early in a hand, where each one takes longest to solve. */
function samplesFor(g: Game): number {
  const left = g.hands.reduce((n, h) => n + h.length, 0)
  return left >= 20 ? 40 : left >= 14 ? 120 : 400
}

const seed = () => Math.floor(Math.random() * 1_000_000_000)

export async function enginePlay(engine: Asker | null, g: Game, voids: Voids): Promise<Card> {
  if (engine) {
    const answer = await engine.ask(`choose ${samplesFor(g)} ${seed()} ${voidsText(voids)} ${positionText(g)}`)
    const card = legalCards(g).find((c) => cardText(c) === answer.trim())
    if (card) return card
  }
  return botPlay(g)
}

const TRUMPS: Trump[] = [...SUITS, null]

/** What each trump is worth to the seat bidding, from the engine, in tricks. */
type Worth = { trump: Trump; tricks: number; alone: number }

async function worth(engine: Asker, g: Game): Promise<Worth[] | null> {
  return worthFor(engine, g.hands[g.turn], g.turn, g.dealer)
}

/**
 * What each trump is worth to `seat` with `cards`, if the dealer is `dealer`.
 * The five trumps are asked at once, then playing alone with the best one.
 */
async function worthFor(engine: Asker, cards: Card[], seat: Seat, dealer: Seat): Promise<Worth[] | null> {
  const hand = handText(cards)
  const lead = next(dealer)
  const answers = await Promise.all(
    TRUMPS.map((trump) => engine.ask(`bidvalue ${BID_SAMPLES} ${seed()} ${trumpText(trump)} ${lead} ${seat} - ${hand}`)),
  )
  const out: Worth[] = []
  for (let k = 0; k < TRUMPS.length; k++) {
    const tricks = Number(answers[k]) / 100
    if (!Number.isFinite(tricks)) return null
    out.push({ trump: TRUMPS[k], tricks, alone: 0 })
  }
  const best = out.reduce((a, b) => (b.tricks > a.tricks ? b : a))
  const partner = partnerOf(seat)
  const aloneLead = lead === partner ? next(lead) : lead
  const a = await engine.ask(`bidvalue ${BID_SAMPLES} ${seed()} ${trumpText(best.trump)} ${aloneLead} ${seat} ${partner} ${hand}`)
  best.alone = Number(a) / 100
  if (!Number.isFinite(best.alone)) best.alone = 0
  return out
}

const BID_SAMPLES = 24

/** Bid evaluations already asked for, by seat and hand, so a bot's turn can use them. */
const pending = new Map<string, Promise<Worth[] | null>>()
const pendingKey = (seat: Seat, cards: Card[]) => `${seat}:${handText(cards)}`

/**
 * Starts working out the three bots' bids as soon as the cards are dealt, all
 * at once, so the answers are ready or nearly so when each bot's turn comes.
 */
export function prepareBids(engine: Asker | null, g: Game) {
  if (!engine || g.phase !== 'bidding') return
  for (const seat of [1, 2, 3] as Seat[]) {
    const key = pendingKey(seat, g.hands[seat])
    if (!pending.has(key)) pending.set(key, worthFor(engine, g.hands[seat], seat, g.dealer))
  }
  if (pending.size > 60) {
    for (const key of [...pending.keys()].slice(0, pending.size - 30)) pending.delete(key)
  }
}

async function worthNow(engine: Asker, g: Game): Promise<Worth[] | null> {
  const key = pendingKey(g.turn, g.hands[g.turn])
  return (await pending.get(key)) ?? worth(engine, g)
}

/** The trump each bot settled on while bidding, for when it names trump. */
const plans = new Map<string, Trump>()

export async function engineCall(engine: Asker | null, g: Game): Promise<BidCall> {
  const allowed = allowedCalls(g)
  const w = engine ? await worthNow(engine, g) : null
  if (!w) return botCall(g)
  const best = w.reduce((a, b) => (b.tricks > a.tricks ? b : a))
  plans.set(handText(g.hands[g.turn]), best.trump)
  // The engine plays a pfeffer hand alone without the swap, so it underrates
  // it a little: 5.3 of 6 tricks on average is enough.
  if (best.alone >= 5.3 && allowed.includes('pfeffer')) return 'pfeffer'
  const reach = Math.floor(best.tricks + 0.15)
  const bids = allowed.filter((c): c is Exclude<Bid, 'pfeffer'> => typeof c === 'number' && c <= reach)
  if (bids.length > 0) return bids[bids.length - 1]
  return allowed.includes('pass') ? 'pass' : allowed[0]
}

export async function engineTrump(engine: Asker | null, g: Game): Promise<Trump> {
  const planned = plans.get(handText(g.hands[g.turn]))
  if (planned !== undefined) return planned
  if (engine) {
    const w = await worth(engine, g)
    if (w) return w.reduce((a, b) => (b.tricks > a.tricks ? b : a)).trump
  }
  return botTrump(g)
}

export const engineGive = (g: Game): Card => botGive(g)

// ---- Playing and bidding for points
//
// The engine counts tricks. Pfeffer scores points, which aren't the same: for a
// side that bid 4 the fourth trick is worth far more than the fifth, and a
// side that takes no trick at all loses 5. So the bots below deal the hidden
// cards themselves, ask the engine for the exact tricks each card or trump
// leads to in each deal, and score those tricks as points. The engine's answers
// still come from its proved functions: `best` lists only cards the seat may
// play, with their exact values.

/** A random whole number below n. */
const below = (n: number) => Math.floor(Math.random() * n)

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let k = a.length - 1; k > 0; k--) {
    const j = below(k + 1)
    ;[a[k], a[j]] = [a[j], a[k]]
  }
  return a
}

/**
 * The hands of the seats other than `me` dealt again from the same cards: each
 * seat keeps its count, and doesn't get a suit it has shown it has none of,
 * where that's possible.
 */
export function redeal(g: Game, me: Seat, voids: Voids): Card[][] {
  const pool = g.hands.flatMap((h, s) => (s === me ? [] : h))
  for (let attempt = 0; attempt < 60; attempt++) {
    const strict = attempt < 50
    const hands: Card[][] = g.hands.map((h, s) => (s === me ? h : []))
    const room = g.hands.map((h, s) => (s === me ? 0 : h.length))
    let fine = true
    for (const c of shuffle(pool)) {
      const suit = effectiveSuit(c, g.trump)
      const options = [0, 1, 2, 3].filter((t) => room[t] > 0 && (!strict || !voids[t].has(suit)))
      if (options.length === 0) {
        fine = false
        break
      }
      const t = options[below(options.length)]
      hands[t].push(c)
      room[t]--
    }
    if (fine) return hands
  }
  return g.hands
}

/** The points margin, for `team`, when seats 0 and 2 end the hand with `tricks0` tricks. */
function margin(bid: Bid, bidTeam: Team, tricks0: number, team: Team): number {
  const tricks: [number, number] = [tricks0, 6 - tricks0]
  const { points } = handPoints(bid, bidTeam, tricks)
  return team === 0 ? points[0] - points[1] : points[1] - points[0]
}

const positionOf = (trump: Trump, leader: Seat, out: Seat | null, hands: Card[][], trick: Card[]) =>
  [trumpText(trump), String(leader), out === null ? '-' : String(out), ...hands.map(handText), ...(trick.length ? [trick.map(cardText).join('')] : [])].join(' ')

/** Plays the card with the best average points margin over sampled deals. */
export async function pointsPlay(engine: Asker | null, g: Game, voids: Voids, samples = samplesFor(g)): Promise<Card> {
  const legal = legalCards(g)
  if (legal.length === 1) return legal[0]
  if (!engine || !g.high) return enginePlay(engine, g, voids)
  const me = g.turn
  const team = teamOf(me)
  const { bid, seat: bidder } = g.high
  const leader = g.trick.length > 0 ? g.trick[0].seat : g.turn
  const trick = g.trick.map((p) => p.card)
  const deals = Array.from({ length: samples }, () => redeal(g, me, voids))
  const answers = await Promise.all(deals.map((hands) => engine.ask(`best ${positionOf(g.trump, leader, g.sittingOut, hands, trick)}`)))
  const totals = new Map<string, number>()
  let usable = 0
  for (const answer of answers) {
    const values = new Map(answer.trim().split(/\s+/).map((w) => w.split(':') as [string, string]))
    if (!legal.every((c) => values.has(cardText(c)))) continue
    usable++
    for (const c of legal) {
      const future = Number(values.get(cardText(c)))
      totals.set(cardText(c), (totals.get(cardText(c)) ?? 0) + margin(bid, teamOf(bidder), g.tricks[0] + future, team))
    }
  }
  if (usable === 0) return enginePlay(engine, g, voids)
  return legal.reduce((a, b) => ((totals.get(cardText(b)) ?? -1e9) > (totals.get(cardText(a)) ?? -1e9) ? b : a))
}

/** The bidder's hand after the pfeffer swap with a partner holding `partner`. */
function swapped(mine: Card[], partner: Card[], trump: Trump): Card[] {
  const weakest = mine.reduce((a, b) => (standing(b, trump) < standing(a, trump) ? b : a))
  const best = partner.reduce((a, b) => (standing(b, trump) > standing(a, trump) ? b : a))
  return [...mine.filter((c) => !sameCard(c, weakest)), best]
}

/** For one trump, how many tricks the bidder's side takes over sampled deals. */
async function trickCounts(engine: Asker, g: Game, trump: Trump, alone: boolean, samples: number): Promise<number[] | null> {
  const me = g.turn
  const mine = g.hands[me]
  const partner = partnerOf(me)
  const out = alone ? partner : null
  // Trump hands are led from the left of the dealer; no-trump from the right of
  // the bidder. Never by the seat sitting out.
  let leader: Seat = trump === null ? (((me + 3) % 4) as Seat) : next(g.dealer)
  if (leader === out) leader = next(leader)
  const unseen = fullDeck().filter((c) => !mine.some((m) => sameCard(m, c)))
  const commands = Array.from({ length: samples }, () => {
    const pool = shuffle(unseen)
    const hands: Card[][] = [[], [], [], []]
    hands[me] = mine
    let k = 0
    for (const s of [0, 1, 2, 3] as Seat[]) {
      if (s === me) continue
      hands[s] = pool.slice(k, k + 6)
      k += 6
    }
    if (out !== null) {
      // The pfeffer swap, as the game makes it: the bidder passes its weakest
      // card, and the partner sends back its best, then sits out.
      hands[me] = swapped(mine, hands[out], trump)
      hands[out] = []
    }
    return `solve ${positionOf(trump, leader, out, hands, [])}`
  })
  const answers = await Promise.all(commands.map((c) => engine.ask(c)))
  const counts = answers.map((a) => Number(a))
  if (counts.some((n) => !Number.isFinite(n))) return null
  // `solve` counts seats 0 and 2.
  return counts.map((n) => (teamOf(me) === 0 ? n : 6 - n))
}

/** The expected points margin for the bidder's side, bidding `bid` with these trick counts. */
const expected = (bid: Bid, team: Team, mineCounts: number[]) =>
  mineCounts.reduce((sum, t) => sum + margin(bid, team, team === 0 ? t : 6 - t, team), 0) / mineCounts.length

type Plan = { call: BidCall; trump: Trump; value: number }

/**
 * What passing is worth, as a points margin. Defending is worth about a point
 * a hand: the defenders score a point a trick, and when about three bids in ten
 * fail, the bidders lose 5. Keeping the partner's bid is worth about as much.
 * So a bid has to beat that to be worth making.
 */
const PASS_VALUE = 1
const passValue = (_g: Game, _team: Team) => PASS_VALUE
const PLAN_SAMPLES = 40

async function plan(engine: Asker, g: Game): Promise<Plan | null> {
  const me = g.turn
  const team = teamOf(me)
  const allowed = allowedCalls(g)
  const counts = await Promise.all(TRUMPS.map((t) => trickCounts(engine, g, t, false, PLAN_SAMPLES)))
  let best: Plan = { call: 'pass', trump: null, value: allowed.includes('pass') ? passValue(g, team) : -Infinity }
  TRUMPS.forEach((trump, k) => {
    const c = counts[k]
    if (!c) return
    for (const call of allowed) {
      if (call === 'pass' || call === 'pfeffer') continue
      const value = expected(call, team, c)
      if (value > best.value) best = { call, trump, value }
    }
  })
  if (allowed.includes('pfeffer')) {
    // Alone, with the trump that's best for the side, it needs all six tricks.
    const order = TRUMPS.map((t, k) => ({ t, mean: counts[k] ? counts[k]!.reduce((a, b) => a + b, 0) / counts[k]!.length : 0 }))
    const top = order.reduce((a, b) => (b.mean > a.mean ? b : a)).t
    const alone = await trickCounts(engine, g, top, true, PLAN_SAMPLES)
    if (alone) {
      const value = expected('pfeffer', team, alone)
      if (value > best.value) best = { call: 'pfeffer', trump: top, value }
    }
  }
  return best.value === -Infinity ? null : best
}

const plans2 = new Map<string, Promise<Plan | null>>()
const plan2Key = (g: Game) => `${g.turn}:${g.dealer}:${handText(g.hands[g.turn])}:${g.high ? `${g.high.seat}${bidName(g.high.bid)}` : '-'}`
const chosenTrump = new Map<string, Trump>()

export async function pointsCall(engine: Asker | null, g: Game): Promise<BidCall> {
  if (!engine) return botCall(g)
  const key = plan2Key(g)
  if (!plans2.has(key)) plans2.set(key, plan(engine, g))
  const p = await plans2.get(key)!
  if (plans2.size > 200) plans2.clear()
  if (!p) return engineCall(engine, g)
  if (p.call !== 'pass') chosenTrump.set(`${g.turn}:${handText(g.hands[g.turn])}`, p.trump)
  return p.call
}

export async function pointsTrump(engine: Asker | null, g: Game): Promise<Trump> {
  const planned = chosenTrump.get(`${g.turn}:${handText(g.hands[g.turn])}`)
  if (planned !== undefined) return planned
  return engineTrump(engine, g)
}
