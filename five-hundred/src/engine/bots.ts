// The solver bot. It can't see the other hands, so it deals them at random many
// times in ways that fit what it knows, has the solver play each deal out
// perfectly, and takes the choice that scores best on average, in points.

import { type Card, type Suit, type Trump, DECK, JOKER, NO_TRUMP, SUIT_NAME, cardText, strength, suitOf } from './cards.ts'
import {
  type Action,
  type Bid,
  type Game,
  type Seat,
  type Team,
  NULLO,
  allowedBids,
  bidName,
  handPoints,
  legalCards,
  mustName,
  nameable,
  partnerOf,
  teamOf,
} from './game.ts'
import { discardChoices, estimate, nulloDanger, rulesAction } from './rules-bot.ts'
import type { Answer, Position } from './solver.ts'

/** Something that solves a batch of positions, on this thread or several others. */
export type Solve = (batch: Position[]) => Promise<Answer[]>

export type Settings = {
  solve: Solve
  /** Sample deals per decision: at least `min`, then more until `ms` runs out, up to `max`. */
  play: { min: number; max: number; ms: number }
  bid: { min: number; max: number; ms: number }
  batch: number
  rand: () => number
  /** What passing is worth when nobody has bid yet. */
  passValue: number
  /** Tricks to take off what the solver expects of a bid. */
  caution: number
  /** For measuring: told the average tricks the solver expects of each bid made. */
  onBid?: (expected: number) => void
}

const OUT = 4

const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(0)

/** The points margin for `team` when the bidder's side ends with `tricks`. */
function margin(bid: Bid, bidTeam: Team, tricks: number, team: Team): number {
  const { points } = handPoints(bid, bidTeam, tricks)
  return points[team] - points[1 - team]
}

function shuffled<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs]
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1))
    ;[a[k], a[j]] = [a[j], a[k]]
  }
  return a
}

/** The five cards a bidder most likely put back. A quick guess, for sampling. */
function likelyDiscards(cards: Card[], bid: Bid): Card[] {
  const t = bid.trump
  const size = new Map<number, number>()
  for (const c of cards) size.set(suitOf(c, t), (size.get(suitOf(c, t)) ?? 0) + 1)
  // In nullo the high cards go. Otherwise low cards from short suits.
  const keep = (c: Card) =>
    bid.nullo ? -strength(c, t) : suitOf(c, t) === t ? 100 + strength(c, t) : strength(c, t) * (strength(c, t) >= 9 ? 3 : 1) + size.get(suitOf(c, t))! * 1.5
  return [...cards].sort((a, b) => keep(a) - keep(b)).slice(0, 5)
}

/**
 * Who might hold each card, from seat `me`'s side of the table. Each seat gets
 * the number of cards it has, none of a suit it has shown it's out of, and,
 * where it bid a suit, at least four trumps in it to start with.
 */
export function sampleOwners(g: Game, me: Seat, rand: () => number): Uint8Array {
  const owner = new Uint8Array(45).fill(OUT)
  for (const c of g.hands[me]) owner[c] = me
  const bidder = g.high && g.phase !== 'bidding' ? g.high.seat : null
  const known = new Set<Card>([...g.hands[me], ...g.played.map((p) => p.card), ...(bidder === me ? g.discards : [])])
  const unseen = DECK.filter((c) => !known.has(c))
  const t: Trump = bidder === null ? NO_TRUMP : g.high!.bid.trump
  // How many cards each seat takes. The kitty, or what a bidder put back, is
  // the rest. The bidder is dealt those five too, and puts back five.
  const room = [0, 1, 2, 3].map((s) => (s === me ? 0 : g.hands[s].length + (s === bidder ? 5 : 0)))
  const played = [0, 1, 2, 3].map((s) => g.played.filter((p) => p.seat === s).map((p) => p.card))
  const strong = [0, 1, 2, 3].filter((s) => {
    const c = g.calls[s]
    return s !== me && c && c !== 'pass' && !c.nullo && c.trump !== NO_TRUMP
  })
  for (let attempt = 0; ; attempt++) {
    const strict = attempt < 150
    const left = [...room]
    const got: Card[][] = [[], [], [], []]
    let fits = true
    // The cards with the fewest possible holders first, so voids rarely clash.
    const order = shuffled(unseen, rand)
    const holders = (c: Card) => [0, 1, 2, 3].filter((s) => room[s] > 0 && !(g.voids[s] as (Suit | 4)[]).includes(suitOf(c, t)))
    if (g.voids.some((v) => v.length > 0)) order.sort((a, b) => holders(a).length - holders(b).length)
    let spare = unseen.length - room.reduce((a, b) => a + b, 0)
    for (const c of order) {
      const can = (attempt < 170 ? holders(c) : [0, 1, 2, 3]).filter((s) => left[s] > 0)
      // Each open place is as likely as any other.
      let places = spare
      for (const s of can) places += left[s]
      if (places === 0) {
        fits = false
        break
      }
      let k = Math.floor(rand() * places)
      let to = -1
      for (const s of can) {
        if (k < left[s]) {
          to = s
          break
        }
        k -= left[s]
      }
      if (to < 0) spare--
      else {
        left[to]--
        got[to].push(c)
      }
    }
    if (!fits || left.some((n) => n > 0)) continue
    if (strict) {
      const believable = strong.every((s) => {
        const b = g.calls[s] as Bid
        return [...got[s], ...played[s]].filter((c) => suitOf(c, b.trump) === b.trump).length >= 4
      })
      if (!believable) continue
      // A seat that bid nullo has few high cards it can't duck with.
      const low = [0, 1, 2, 3].every((s) => {
        const c = g.calls[s]
        return s === me || s === bidder || !c || c === 'pass' || !c.nullo || nulloDanger([...got[s], ...played[s]]) <= 14
      })
      if (!low) continue
    }
    got.forEach((h, s) => h.forEach((c) => (owner[c] = s)))
    if (bidder !== null && bidder !== me) for (const c of likelyDiscards(got[bidder], g.high!.bid)) owner[c] = OUT
    if (g.out !== null) for (const c of got[g.out]) owner[c] = OUT
    return owner
  }
}

/** Asks for batches until there are enough or the time is up. */
async function sample(s: Settings, amount: Settings['play'], make: () => Position[], take: (answers: Answer[]) => void) {
  const end = Date.now() + amount.ms
  for (let n = 0; n < amount.max && (n < amount.min || Date.now() < end); n += s.batch) {
    const groups = Array.from({ length: Math.min(s.batch, amount.max - n) }, make)
    const answers = await s.solve(groups.flat())
    let at = 0
    for (const group of groups) take(answers.slice(at, (at += group.length)))
  }
}

async function choosePlay(g: Game, s: Settings): Promise<Action> {
  const legal = legalCards(g)
  const { bid, seat: bidder } = g.high!
  const t = bid.trump
  if (legal.length === 1 && !mustName(g, legal[0])) return { type: 'play', card: legal[0] }
  const me = g.turn
  const team = teamOf(me)
  const bidTeam = teamOf(bidder)
  type Choice = { card: Card; named?: Suit; at: number; total: number }
  const choices: Choice[] = legal.flatMap((card) =>
    mustName(g, card) ? nameable(g).map((named) => ({ card, named, at: 45 + named, total: 0 })) : [{ card, at: card, total: 0 }],
  )
  const position = (): Position[] => [
    {
      owner: sampleOwners(g, me, s.rand),
      trump: t,
      nullo: bid.nullo,
      out: g.out,
      team: bidTeam,
      leader: g.trick.length > 0 ? g.trick[0].seat : me,
      trick: g.trick.map((p) => p.card),
      led: g.led,
      left: g.hands[me].length,
      perCard: true,
    },
  ]
  let deals = 0
  await sample(s, s.play, position, ([a]) => {
    deals++
    for (const c of choices) c.total += margin(bid, bidTeam, g.tricks[bidTeam] + a[c.at], team)
  })
  // Between equals, spend the weaker card, or in nullo get rid of the stronger.
  const spend = (c: Card) => (strength(c, t) + (suitOf(c, t) === t && t !== NO_TRUMP ? 14 : 0) + (c === JOKER ? 14 : 0)) * (bid.nullo && g.trick.length > 0 ? 1 : -1)
  const worth = (c: Choice) => c.total / deals + spend(c.card) * 0.01
  const best = choices.reduce((a, b) => (worth(b) > worth(a) ? b : a))
  const why = [...choices]
    .sort((a, b) => worth(b) - worth(a))
    .map((c) => `${cardText(c.card)}${c.named === undefined ? '' : `/${SUIT_NAME[c.named]}`} ${signed(c.total / deals)}`)
    .join(', ')
  return { type: 'play', card: best.card, named: best.named, why: `${deals} deals: ${why}` }
}

/** A position at the bidder's first lead, valued as a whole. */
function opening(owner: Uint8Array, bid: Bid, bidder: Seat): Position {
  return {
    owner,
    trump: bid.trump,
    nullo: bid.nullo,
    out: bid.nullo ? partnerOf(bidder) : null,
    team: teamOf(bidder),
    leader: bidder,
    trick: [],
    led: null,
    left: 10,
    perCard: false,
  }
}

async function chooseDiscard(g: Game, s: Settings): Promise<Action> {
  const me = g.turn
  const bid = g.high!.bid
  let deals = 0
  const choices = discardChoices(g.hands[me], bid, 5).map((set) => ({ set, total: 0 }))
  await sample(
    s,
    s.bid,
    () => {
      const owner = sampleOwners(g, me, s.rand)
      return choices.map(({ set }) => {
        const o = owner.slice()
        for (const c of set) o[c] = OUT
        return opening(o, bid, me)
      })
    },
    (answers) => (deals++, answers.forEach((a, k) => (choices[k].total += margin(bid, teamOf(me), a[0], teamOf(me))))),
  )
  const ranked = [...choices].sort((a, b) => b.total - a.total)
  return { type: 'discard', cards: ranked[0].set, why: ranked.map((c) => `${c.set.map(cardText).join(' ')} ${signed(c.total / deals)}`).join('; ') }
}

async function chooseCall(g: Game, s: Settings): Promise<Action> {
  const me = g.turn
  const hand = g.hands[me]
  const open = allowedBids(g)
  // The three most promising trumps are worth testing, and nullo if it's low.
  const trumps = ([0, 1, 2, 3, 4] as Trump[])
    .filter((t) => open.some((b) => !b.nullo && b.trump === t))
    .map((t) => ({ t, e: estimate(hand, t) }))
    .sort((a, b) => b.e - a.e)
    .slice(0, 3)
    .filter((x) => x.e > 1.5)
  const tests: { bid: Bid; counts: number[] }[] = trumps.map(({ t }) => ({ bid: open.find((b) => !b.nullo && b.trump === t)!, counts: [] }))
  if (open.includes(NULLO) && nulloDanger(hand) < 16) tests.push({ bid: NULLO, counts: [] })
  if (tests.length === 0) return { type: 'call', call: 'pass', why: 'nothing worth testing' }
  // If someone has already bid, passing means playing their contract: test that
  // too, on the same deals, instead of guessing what passing is worth.
  const standing = g.high
  const standingCounts: number[] = []
  await sample(
    s,
    s.bid,
    () => {
      const owner = sampleOwners(g, me, s.rand)
      const kitty = DECK.filter((c) => owner[c] === OUT)
      const passed: Position[] = []
      if (standing) {
        const o = owner.slice()
        const theirs = DECK.filter((c) => owner[c] === standing.seat)
        for (const c of kitty) o[c] = standing.seat
        for (const c of discardChoices([...theirs, ...kitty], standing.bid, 1)[0]) o[c] = OUT
        passed.push(opening(o, standing.bid, standing.seat))
      }
      const mine = tests.map(({ bid }) => {
        const o = owner.slice()
        for (const c of kitty) o[c] = me
        for (const c of discardChoices([...hand, ...kitty], bid, 1)[0]) o[c] = OUT
        return opening(o, bid, me)
      })
      return [...mine, ...passed]
    },
    (answers) => {
      tests.forEach((t, k) => t.counts.push(answers[k][0]))
      if (standing) standingCounts.push(answers[tests.length][0])
    },
  )
  const team = teamOf(me)
  // The solver lets everyone see all the cards, which flatters the bidder: real
  // hands take fewer tricks than it says. Part of a trick is a chance of one.
  const whole = Math.floor(s.caution)
  const part = s.caution - whole
  const value = (b: Bid, n: number, side: Team = team) => {
    if (b.nullo) return margin(b, side, n, team)
    const at = (k: number) => margin(b, side, Math.max(0, n - k), team)
    return (1 - part) * at(whole) + part * at(whole + 1)
  }
  const passing = standing
    ? standingCounts.reduce((sum, n) => sum + value(standing.bid, n, teamOf(standing.seat)), 0) / standingCounts.length
    : s.passValue
  let best: { bid: Bid; v: number; mean: number } | null = null
  const seen: string[] = []
  for (const { bid, counts } of tests) {
    let top: { bid: Bid; v: number } | null = null
    for (const b of open.filter((x) => x.nullo === bid.nullo && x.trump === bid.trump)) {
      const v = counts.reduce((sum, n) => sum + value(b, n), 0) / counts.length
      if (!top || v > top.v) top = { bid: b, v }
      if (!best || v > best.v) best = { bid: b, v, mean: counts.reduce((x, n) => x + n, 0) / counts.length }
    }
    if (top) seen.push(`${bidName(top.bid)} ${signed(top.v)} (${(counts.reduce((x, n) => x + n, 0) / counts.length).toFixed(1)} tricks)`)
  }
  const why = `${tests[0].counts.length} deals: ${seen.join(', ')}; passing ${signed(passing)}`
  if (!best || best.v <= passing) return { type: 'call', call: 'pass', why }
  s.onBid?.(best.mean)
  return { type: 'call', call: best.bid, why }
}

export function solverAction(g: Game, s: Settings): Promise<Action> {
  switch (g.phase) {
    case 'bidding':
      return chooseCall(g, s)
    case 'discard':
      return chooseDiscard(g, s)
    case 'play':
      return choosePlay(g, s)
    default:
      return Promise.resolve(rulesAction(g))
  }
}

