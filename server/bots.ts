// Bots that ask the Rattle engine. Each falls back to the browser's
// rule-of-thumb bot if the engine is missing or its answer isn't usable, so a
// game never stalls.

import { type Card, type Suit, type Trump, SUITS, effectiveSuit } from '../app/src/engine/cards.ts'
import {
  type Bid,
  type BidCall,
  type Game,
  type Seat,
  allowedCalls,
  legalCards,
  ledSuit,
  next,
  partnerOf,
} from '../app/src/engine/game.ts'
import { botCall, botGive, botPlay, botTrump } from '../app/src/engine/bots.ts'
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
