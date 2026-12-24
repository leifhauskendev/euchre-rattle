// A whole game of Pfeffer as pure state transitions: each action takes a game
// and returns the next one. Seats run clockwise 0 to 3; seat 0 is you, and
// seats 0 and 2 are partners (team 0) against seats 1 and 3 (team 1).

import {
  type Card,
  type Suit,
  type Trump,
  effectiveSuit,
  fullDeck,
  isLegal,
  sameCard,
  sortHand,
  standing,
  trickWinner,
  SUIT_NAME,
} from './cards'

export type Seat = 0 | 1 | 2 | 3
export type Team = 0 | 1
export type Bid = 4 | 5 | 6 | 'pfeffer'
export type BidCall = Bid | 'pass'
export type Phase = 'bidding' | 'trump' | 'exchange' | 'play' | 'trickDone' | 'handDone' | 'gameOver'

export const RULES = {
  minBid: 4,
  target: 42,
  setPenalty: 5,
  pfefferMade: 12,
  pfefferFailed: 10,
}

export const SEAT_NAME = ['You', 'West', 'Partner', 'East'] as const

export type Play = { seat: Seat; card: Card }

export type HandResult = {
  bidder: Seat
  bid: Bid
  made: boolean
  tricks: [number, number]
  points: [number, number]
}

export type Game = {
  dealer: Seat
  hands: Card[][]
  phase: Phase
  turn: Seat
  calls: (BidCall | null)[]
  high: { seat: Seat; bid: Bid } | null
  trump: Trump
  sittingOut: Seat | null
  trick: Play[]
  lastTrick: { plays: Play[]; winner: Seat } | null
  tricks: [number, number]
  scores: [number, number]
  result: HandResult | null
  winner: Team | null
  log: string[]
}

export const teamOf = (s: Seat): Team => (s % 2) as Team
export const next = (s: Seat): Seat => ((s + 1) % 4) as Seat
export const partnerOf = (s: Seat): Seat => ((s + 2) % 4) as Seat
const bidRank = (b: Bid) => (b === 'pfeffer' ? 7 : b)
export const bidName = (b: BidCall) => (b === 'pass' ? 'pass' : b === 'pfeffer' ? 'pfeffer' : String(b))
export const trumpName = (t: Trump) => (t === null ? 'no-trump' : SUIT_NAME[t])

export function shuffle<T>(xs: T[], rand: () => number = Math.random): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function newGame(rand: () => number = Math.random): Game {
  const dealer = Math.floor(rand() * 4) as Seat
  return deal(
    {
      dealer,
      hands: [[], [], [], []],
      phase: 'bidding',
      turn: next(dealer),
      calls: [null, null, null, null],
      high: null,
      trump: null,
      sittingOut: null,
      trick: [],
      lastTrick: null,
      tricks: [0, 0],
      scores: [0, 0],
      result: null,
      winner: null,
      log: [],
    },
    dealer,
    rand,
  )
}

function deal(g: Game, dealer: Seat, rand: () => number): Game {
  const deck = shuffle(fullDeck(), rand)
  const hands: Card[][] = [[], [], [], []]
  // One at a time, starting left of the dealer.
  deck.forEach((c, i) => hands[(dealer + 1 + i) % 4].push(c))
  return {
    ...g,
    dealer,
    hands: hands.map((h) => sortHand(h, null)),
    phase: 'bidding',
    turn: next(dealer),
    calls: [null, null, null, null],
    high: null,
    trump: null,
    sittingOut: null,
    trick: [],
    lastTrick: null,
    tricks: [0, 0],
    result: null,
    log: [...g.log, `${SEAT_NAME[dealer]} deal${dealer === 0 ? '' : 's'}.`],
  }
}

export function nextHand(g: Game, rand: () => number = Math.random): Game {
  if (g.phase !== 'handDone') throw new Error('The hand is not over')
  return deal(g, next(g.dealer), rand)
}

// ---- Bidding: once around, starting left of the dealer.

/** The calls the seat on turn may make. */
export function allowedCalls(g: Game): BidCall[] {
  if (g.phase !== 'bidding') return []
  const above = ([4, 5, 6, 'pfeffer'] as Bid[]).filter((b) => !g.high || bidRank(b) > bidRank(g.high.bid))
  const forced = g.turn === g.dealer && g.high === null
  return forced ? above : ['pass', ...above]
}

export function call(g: Game, c: BidCall): Game {
  if (!allowedCalls(g).some((a) => a === c)) throw new Error(`Can't call ${bidName(c)} now`)
  const seat = g.turn
  const calls = [...g.calls]
  calls[seat] = c
  const high = c === 'pass' ? g.high : { seat, bid: c }
  const forced = seat === g.dealer && g.high === null
  const line =
    c === 'pass'
      ? `${SEAT_NAME[seat]} pass${seat === 0 ? '' : 'es'}.`
      : `${SEAT_NAME[seat]} bid${seat === 0 ? '' : 's'} ${bidName(c)}${forced ? ' (dealer is stuck)' : ''}.`
  const done = seat === g.dealer
  return {
    ...g,
    calls,
    high,
    phase: done ? 'trump' : 'bidding',
    turn: done ? high!.seat : next(seat),
    log: [...g.log, line],
  }
}

// ---- Trump

export function chooseTrump(g: Game, t: Trump): Game {
  if (g.phase !== 'trump') throw new Error('Not choosing trump now')
  const bidder = g.high!.seat
  const hands = g.hands.map((h) => sortHand(h, t))
  const line = `${SEAT_NAME[bidder]} name${bidder === 0 ? '' : 's'} ${trumpName(t)}.`
  if (g.high!.bid === 'pfeffer') {
    return { ...g, trump: t, hands, phase: 'exchange', turn: bidder, sittingOut: partnerOf(bidder), log: [...g.log, line] }
  }
  return startPlay({ ...g, trump: t, hands, log: [...g.log, line] })
}

// ---- The pfeffer swap: the bidder passes one card to their partner, who
// returns their best card and sits the hand out.

export function partnerBest(g: Game): Card {
  const hand = g.hands[partnerOf(g.high!.seat)]
  return hand.reduce((a, b) => (standing(b, g.trump) > standing(a, g.trump) ? b : a))
}

export function exchange(g: Game, give: Card): Game {
  if (g.phase !== 'exchange') throw new Error('No exchange now')
  const bidder = g.high!.seat
  const partner = partnerOf(bidder)
  if (!g.hands[bidder].some((c) => sameCard(c, give))) throw new Error('That card is not in the hand')
  const back = partnerBest(g)
  const hands = g.hands.map((h) => [...h])
  hands[bidder] = sortHand([...hands[bidder].filter((c) => !sameCard(c, give)), back], g.trump)
  hands[partner] = sortHand([...hands[partner].filter((c) => !sameCard(c, back)), give], g.trump)
  const who = bidder === 0 ? 'You swap a card with Partner' : `${SEAT_NAME[bidder]} swaps a card with ${SEAT_NAME[partner]}`
  return startPlay({ ...g, hands, log: [...g.log, `${who}, who sits out.`] })
}

// ---- Play

function active(g: Game): Seat[] {
  return ([0, 1, 2, 3] as Seat[]).filter((s) => s !== g.sittingOut)
}

function nextActive(g: Game, s: Seat): Seat {
  let n = next(s)
  while (n === g.sittingOut) n = next(n)
  return n
}

function startPlay(g: Game): Game {
  // Trump: left of the dealer leads. No-trump: right of the bidder leads.
  const bidder = g.high!.seat
  let lead: Seat = g.trump === null ? (((bidder + 3) % 4) as Seat) : next(g.dealer)
  if (lead === g.sittingOut) lead = nextActive(g, lead)
  return { ...g, phase: 'play', turn: lead, trick: [] }
}

export function ledSuit(g: Game): Suit | null {
  return g.trick.length === 0 ? null : effectiveSuit(g.trick[0].card, g.trump)
}

export function legalCards(g: Game): Card[] {
  if (g.phase !== 'play') return []
  const hand = g.hands[g.turn]
  return hand.filter((c) => isLegal(hand, c, ledSuit(g), g.trump))
}

export function play(g: Game, card: Card): Game {
  if (!legalCards(g).some((c) => sameCard(c, card))) throw new Error('That card is not legal')
  const seat = g.turn
  const hands = g.hands.map((h) => [...h])
  hands[seat] = hands[seat].filter((c) => !sameCard(c, card))
  const trick = [...g.trick, { seat, card }]
  if (trick.length < active(g).length) {
    return { ...g, hands, trick, turn: nextActive(g, seat) }
  }
  const winner = trick[trickWinner(trick.map((p) => p.card), g.trump)].seat
  const tricks: [number, number] = [...g.tricks]
  tricks[teamOf(winner)]++
  return {
    ...g,
    hands,
    trick,
    tricks,
    turn: winner,
    phase: 'trickDone',
    lastTrick: { plays: trick, winner },
    log: [...g.log, `${SEAT_NAME[winner]} take${winner === 0 ? '' : 's'} the trick.`],
  }
}

/** Clears a finished trick, and scores the hand after the sixth. */
export function collect(g: Game): Game {
  if (g.phase !== 'trickDone') throw new Error('No trick to collect')
  if (g.hands.some((h, s) => s !== g.sittingOut && h.length > 0)) {
    return { ...g, trick: [], phase: 'play' }
  }
  return score({ ...g, trick: [] })
}

// ---- Scoring

export function handPoints(bid: Bid, bidTeam: Team, tricks: [number, number]): { made: boolean; points: [number, number] } {
  const def: Team = bidTeam === 0 ? 1 : 0
  const points: [number, number] = [0, 0]
  const need = bid === 'pfeffer' ? 6 : bid
  const made = tricks[bidTeam] >= need
  if (bid === 'pfeffer') {
    points[bidTeam] = made ? RULES.pfefferMade : -RULES.pfefferFailed
  } else {
    points[bidTeam] = made ? tricks[bidTeam] : -RULES.setPenalty
  }
  // Defenders score a point a trick, and are set if they take none.
  points[def] = tricks[def] > 0 ? tricks[def] : -RULES.setPenalty
  return { made, points }
}

function score(g: Game): Game {
  const { seat: bidder, bid } = g.high!
  const bidTeam = teamOf(bidder)
  const { made, points } = handPoints(bid, bidTeam, g.tricks)
  const scores: [number, number] = [g.scores[0] + points[0], g.scores[1] + points[1]]
  const result: HandResult = { bidder, bid, made, tricks: g.tricks, points }
  const line = `${made ? 'Made it' : 'Set'}: ${SEAT_NAME[bidder]} bid ${bidName(bid)} and ${bidTeam === 0 ? 'your side' : 'their side'} took ${g.tricks[bidTeam]}.`
  let winner: Team | null = null
  const over = scores.map((s) => s >= RULES.target)
  // Both past the target: the higher score wins, and a tie goes to the bidders.
  if (over[0] && over[1]) winner = scores[0] === scores[1] ? bidTeam : scores[0] > scores[1] ? 0 : 1
  else if (over[0]) winner = 0
  else if (over[1]) winner = 1
  return {
    ...g,
    scores,
    result,
    winner,
    phase: winner === null ? 'handDone' : 'gameOver',
    log: [...g.log, line, ...(winner === null ? [] : [winner === 0 ? 'Your side wins the game!' : 'Their side wins the game.'])],
  }
}

// ---- Actions, the same in the browser and on the server

export type Action =
  | { type: 'call'; call: BidCall }
  | { type: 'trump'; trump: Trump }
  | { type: 'give'; card: Card }
  | { type: 'play'; card: Card }
  | { type: 'collect' }
  | { type: 'next' }
  | { type: 'new' }

export function apply(g: Game, a: Action, rand: () => number = Math.random): Game {
  switch (a.type) {
    case 'call':
      return call(g, a.call)
    case 'trump':
      return chooseTrump(g, a.trump)
    case 'give':
      return exchange(g, a.card)
    case 'play':
      return play(g, a.card)
    case 'collect':
      return collect(g)
    case 'next':
      return nextHand(g, rand)
    case 'new':
      return newGame(rand)
  }
}

/** Whether `a` is a move seat 0 may make now. */
export function yours(g: Game, a: Action): boolean {
  if (a.type === 'new') return true
  if (a.type === 'next') return g.phase === 'handDone'
  if (a.type === 'collect') return false
  return g.turn === 0
}

const HIDDEN: Card = { suit: 'C', rank: '9' }

/** The game as seat 0 may see it: the other hands become face-down cards. */
export function viewFor(g: Game): Game {
  return { ...g, hands: g.hands.map((h, s) => (s === 0 ? h : h.map(() => HIDDEN))) }
}
