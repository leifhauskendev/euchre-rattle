// Simple rule-of-thumb bots, a stand-in until the solver exists. They always
// make legal moves, since they only choose among what game.ts allows.

import { type Card, type Trump, SUITS, effectiveSuit, isLeftBower, isRightBower, isTrump, power, standing, trickWinner } from './cards'
import { type BidCall, type Game, allowedCalls, legalCards, partnerOf, teamOf } from './game'

const TRUMP_OPTIONS: Trump[] = [...SUITS, null]

/** A rough count of the tricks this hand takes on its own with `t` as trump. */
export function estimate(hand: Card[], t: Trump): number {
  let n = 0
  for (const c of hand) {
    if (t === null) {
      if (c.rank === 'A') n += 0.9
      else if (c.rank === 'K') n += hand.some((d) => d.suit === c.suit && d.rank === 'A') ? 0.7 : 0.35
    } else if (isRightBower(c, t)) n += 1
    else if (isLeftBower(c, t)) n += 0.9
    else if (isTrump(c, t)) n += c.rank === 'A' ? 0.8 : c.rank === 'K' ? 0.65 : 0.45
    else if (c.rank === 'A') n += 0.6
  }
  return n
}

function bestTrump(hand: Card[]): { trump: Trump; tricks: number } {
  return TRUMP_OPTIONS.map((trump) => ({ trump, tricks: estimate(hand, trump) })).reduce((a, b) => (b.tricks > a.tricks ? b : a))
}

export function botCall(g: Game): BidCall {
  const allowed = allowedCalls(g)
  const own = bestTrump(g.hands[g.turn]).tricks
  if (own >= 3.9 && allowed.includes('pfeffer')) return 'pfeffer'
  const withPartner = Math.floor(own + 1.8) // A partner usually takes a trick or two.
  const options = allowed.filter((c): c is 4 | 5 | 6 => typeof c === 'number' && c <= withPartner)
  if (options.length > 0) return options[options.length > 1 && own >= 3.6 ? 1 : 0]
  return allowed.includes('pass') ? 'pass' : allowed[0]
}

export function botTrump(g: Game): Trump {
  return bestTrump(g.hands[g.turn]).trump
}

/** The card a pfeffer bidder passes to their partner: their weakest. */
export function botGive(g: Game): Card {
  const hand = g.hands[g.turn]
  return hand.reduce((a, b) => (standing(b, g.trump) < standing(a, g.trump) ? b : a))
}

export function botPlay(g: Game): Card {
  const legal = legalCards(g)
  const t = g.trump
  const low = (cs: Card[]) => cs.reduce((a, b) => (standing(b, t) < standing(a, t) ? b : a))
  const high = (cs: Card[]) => cs.reduce((a, b) => (standing(b, t) > standing(a, t) ? b : a))

  if (g.trick.length === 0) {
    const bidders = g.high && teamOf(g.high.seat) === teamOf(g.turn)
    const trumps = legal.filter((c) => isTrump(c, t))
    if (bidders && trumps.some((c) => isRightBower(c, t) || isLeftBower(c, t))) return high(trumps)
    const aces = legal.filter((c) => !isTrump(c, t) && c.rank === 'A')
    if (aces.length > 0) return aces[0]
    return low(legal)
  }

  const cards = g.trick.map((p) => p.card)
  const led = effectiveSuit(cards[0], t)
  const lead = g.trick[trickWinner(cards, t)]
  const top = power(lead.card, t, led)
  const lastToPlay = g.trick.length === (g.sittingOut === null ? 3 : 2)
  // Let a partner's good card stand.
  if (lead.seat === partnerOf(g.turn) && (top >= 6 || lastToPlay)) return low(legal)
  const winners = legal.filter((c) => power(c, t, led) > top)
  if (winners.length > 0) return winners.reduce((a, b) => (power(b, t, led) < power(a, t, led) ? b : a))
  return low(legal)
}
