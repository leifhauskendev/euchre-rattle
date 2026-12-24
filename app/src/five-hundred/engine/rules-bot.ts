// A rule-of-thumb bot: the baseline the solver bot has to beat, and the stand-in
// if the solver can't load. The solver bot also uses its discards as a start.

import { type Card, type Suit, type Trump, JOKER, NO_TRUMP, SUITS, beats, isAce, rankOf, strength, suitOf } from './cards.ts'
import { type Action, type Bid, type Game, NULLO, allowedBids, bidOf, legalCards, mustName, nameable, teamOf, trumpOf } from './game.ts'

/** About how many tricks a hand takes by itself with `t` as trump. */
export function estimate(hand: Card[], t: Trump): number {
  let n = 0
  if (t === NO_TRUMP) {
    if (hand.includes(JOKER)) n += 1
    for (const s of SUITS) {
      const r = hand.filter((c) => suitOf(c, t) === s).map(rankOf)
      if (r.includes(10)) n += 1 + (r.includes(9) ? 0.9 + Math.max(0, r.length - 3) * 0.6 : Math.max(0, r.length - 4) * 0.3)
      else if (r.includes(9) && r.length > 1) n += 0.5
    }
    return n
  }
  const trumps = hand.filter((c) => suitOf(c, t) === t)
  for (const c of trumps) n += strength(c, t) >= 11 ? 1 : strength(c, t) >= 9 ? 0.75 : 0.45
  n += Math.max(0, trumps.length - 4) * 0.3
  for (const s of SUITS) {
    if (s === t) continue
    const r = hand.filter((c) => suitOf(c, t) === s).map(rankOf)
    if (r.includes(10)) n += 0.85
    if (r.includes(9)) n += r.includes(10) ? 0.6 : r.length > 1 ? 0.35 : 0.1
    if (r.length === 0 && trumps.length > 3) n += 0.5
  }
  return n
}

/** How risky a suit is in nullo: high cards without low ones to duck with. */
export function nulloDanger(cards: Card[]): number {
  let d = cards.includes(JOKER) ? 12 : 0
  for (const s of SUITS) {
    cards
      .filter((c) => suitOf(c, NO_TRUMP) === s)
      .map(rankOf)
      .sort((a, b) => a - b)
      .forEach((r, k) => (d += Math.max(0, r - 1 - 2.5 * k)))
  }
  return d
}

/** What a hand of ten is worth keeping, for one contract. Higher is better. */
export function keepValue(kept: Card[], bid: Bid): number {
  if (bid.nullo) return -nulloDanger(kept)
  let v = estimate(kept, bid.trump) * 4
  for (const c of kept) v += strength(c, bid.trump) * 0.02
  return v
}

/** The best few sets of five to put back, by `keepValue`. */
export function discardChoices(hand: Card[], bid: Bid, count: number): Card[][] {
  // Only cards that could sensibly go: in a trump contract, trumps and aces
  // stay unless there aren't five others.
  const cost = (c: Card) => (bid.nullo ? -strength(c, NO_TRUMP) : c === JOKER ? 99 : (suitOf(c, bid.trump) === bid.trump ? 40 : isAce(c) ? 20 : 0) + strength(c, bid.trump))
  const pool = [...hand].sort((a, b) => cost(a) - cost(b)).slice(0, Math.max(5, bid.nullo ? 11 : Math.max(10, hand.filter((c) => cost(c) < 20).length)))
  const found: { set: Card[]; v: number }[] = []
  const pick = (from: number, set: Card[]) => {
    if (set.length === 5) {
      const v = keepValue(hand.filter((c) => !set.includes(c)), bid)
      if (found.length < count || v > found[found.length - 1].v) {
        found.push({ set, v })
        found.sort((a, b) => b.v - a.v)
        if (found.length > count) found.pop()
      }
      return
    }
    for (let k = from; k <= pool.length - (5 - set.length); k++) pick(k + 1, [...set, pool[k]])
  }
  pick(0, [])
  return found.map((f) => f.set)
}

export function rulesAction(g: Game): Action {
  const hand = g.hands[g.turn]
  switch (g.phase) {
    case 'bidding': {
      // The kitty and a partner are worth a few tricks more.
      let best: Bid | null = null
      const open = allowedBids(g)
      for (const t of [0, 1, 2, 3, 4] as Trump[]) {
        const level = Math.min(10, Math.floor(estimate(hand, t) + 2.6))
        if (level < 6) continue
        const b = bidOf(level, t)
        if (open.some((x) => x.value === b.value) && (!best || b.value > best.value)) best = b
      }
      if (!best && open.includes(NULLO) && nulloDanger(hand) < 5) best = NULLO
      return { type: 'call', call: best ?? 'pass' }
    }
    case 'discard':
      return { type: 'discard', cards: discardChoices(hand, g.high!.bid, 1)[0] }
    case 'trickDone':
      return { type: 'collect' }
    case 'play': {
      const card = rulesPlay(g)
      if (!mustName(g, card)) return { type: 'play', card }
      const count = (s: Suit) => hand.filter((c) => suitOf(c, NO_TRUMP) === s).length
      return { type: 'play', card, named: nameable(g).reduce((a, b) => (count(b) > count(a) ? b : a)) }
    }
    default:
      return { type: 'next' }
  }
}

function rulesPlay(g: Game): Card {
  const legal = legalCards(g)
  const t = trumpOf(g)
  const weight = (c: Card) => strength(c, t) + (suitOf(c, t) === t ? 20 : 0)
  const low = (cs: Card[]) => cs.reduce((a, b) => (weight(b) < weight(a) ? b : a))
  const high = (cs: Card[]) => cs.reduce((a, b) => (weight(b) > weight(a) ? b : a))
  const { bid, seat: bidder } = g.high!
  const winning = g.trick.length === 0 ? null : g.trick.reduce((a, b) => (beats(b.card, a.card, t) ? b : a))
  if (bid.nullo) {
    if (!winning) return low(legal)
    const under = legal.filter((c) => !beats(c, winning.card, t))
    if (g.turn === bidder) return under.length > 0 ? high(under) : low(legal)
    return under.length > 0 && winning.seat === bidder ? low(legal) : under.length > 0 ? high(under) : high(legal)
  }
  if (!winning) {
    const trumps = legal.filter((c) => suitOf(c, t) === t && strength(c, t) >= 11)
    if (teamOf(bidder) === teamOf(g.turn) && trumps.length > 0 && t !== NO_TRUMP) return high(trumps)
    const aces = legal.filter((c) => isAce(c) && suitOf(c, t) !== t)
    return aces[0] ?? low(legal)
  }
  if (teamOf(winning.seat) === teamOf(g.turn) && (g.trick.length === 3 || strength(winning.card, t) >= 10)) return low(legal)
  const over = legal.filter((c) => beats(c, winning.card, t))
  return over.length > 0 ? low(over) : low(legal)
}
