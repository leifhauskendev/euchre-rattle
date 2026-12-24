// A whole game of 500 as pure state changes. Seats run clockwise 0 to 3: seat 0
// is you, and seats 0 and 2 are partners (team 0) against 1 and 3 (team 1).

import { type Card, type Suit, type Trump, DECK, JOKER, NO_TRUMP, SUIT_NAME, cardText, legalFrom, sortHand, suitOf, trickWinner } from './cards.ts'

export type Seat = 0 | 1 | 2 | 3
export type Team = 0 | 1
export type Phase = 'bidding' | 'discard' | 'play' | 'trickDone' | 'handDone' | 'gameOver'

/** The house rules, in one place so they're easy to change. */
export const RULES = {
  target: 500,
  /** A bid of 6 in spades, clubs, diamonds, hearts and no-trump. Each level up adds 100. */
  six: { 3: 40, 0: 60, 1: 80, 2: 100, 4: 120 } as Record<Trump, number>,
  /** Nullo ranks by its value: above 8 spades (240) and below 8 clubs (260). */
  nullo: 250,
  /** The defenders' points for each trick they take, or the bidder takes in nullo. */
  perTrick: 10,
  /** Extra for the bidders when they make a bid and take all ten tricks. */
  sweep: 100,
}

export type Bid = { value: number; level: number; trump: Trump; nullo: boolean }
export type Call = Bid | 'pass'

export const LEVELS = [6, 7, 8, 9, 10]
/** From lowest to highest. */
export const DENOMS: Trump[] = [3, 0, 1, 2, 4]
export const NULLO: Bid = { value: RULES.nullo, level: 0, trump: NO_TRUMP, nullo: true }
export const bidOf = (level: number, trump: Trump): Bid => ({
  value: RULES.six[trump] + 100 * (level - 6),
  level,
  trump,
  nullo: false,
})
export const ALL_BIDS: Bid[] = [...LEVELS.flatMap((l) => DENOMS.map((t) => bidOf(l, t))), NULLO].sort((a, b) => a.value - b.value)

export const SEAT_NAME = ['You', 'West', 'Partner', 'East']
export const bidName = (b: Call) =>
  b === 'pass' ? 'pass' : b.nullo ? 'nullo' : `${b.level} ${b.trump === NO_TRUMP ? 'no-trump' : SUIT_NAME[b.trump].toLowerCase()}`

export type Play = { seat: Seat; card: Card }
export type HandResult = { bidder: Seat; bid: Bid; made: boolean; tricks: [number, number]; points: [number, number] }

/** Everything that happened in one hand, to look back on. */
export type HandRecord = {
  game: string
  hand: number
  dealer: Seat
  dealt: Card[][]
  kitty: Card[]
  scores: [number, number]
  /** Each bid, discard and card in order, with the bot's reasons where it had some. */
  moves: string[]
  /** How many moves had been made each time you flagged the hand. */
  flags: number[]
}

export type Game = {
  record: HandRecord
  /** The hand before, so one that everyone passed isn't lost. */
  last: HandRecord | null
  dealer: Seat
  hands: Card[][]
  /** The five cards in the middle, until the bidder takes them. */
  kitty: Card[]
  /** The same five, once the bidder has them, so the table can mark them. */
  taken: Card[]
  /** What the bidder put back. */
  discards: Card[]
  phase: Phase
  turn: Seat
  calls: (Call | null)[]
  high: { seat: Seat; bid: Bid } | null
  /** The bidder's partner, in nullo. */
  out: Seat | null
  trick: Play[]
  led: Suit | null
  played: Play[]
  /** For each seat, the suits it has shown it has none of. */
  voids: Suit[][]
  tricks: [number, number]
  lastWinner: Seat | null
  scores: [number, number]
  result: HandResult | null
  winner: Team | null
  log: string[]
}

export const teamOf = (s: Seat): Team => (s % 2) as Team
export const nextSeat = (s: Seat): Seat => ((s + 1) % 4) as Seat
export const partnerOf = (s: Seat): Seat => ((s + 2) % 4) as Seat
export const trumpOf = (g: Game): Trump => g.high?.bid.trump ?? NO_TRUMP
const says = (s: Seat, you: string, they: string) => `${SEAT_NAME[s]} ${s === 0 ? you : they}`

export function newGame(rand: () => number = Math.random): Game {
  return deal([0, 0], Math.floor(rand() * 4) as Seat, [], rand, null)
}

function deal(scores: [number, number], dealer: Seat, log: string[], rand: () => number, last: HandRecord | null): Game {
  const deck = [...DECK]
  for (let k = deck.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1))
    ;[deck[k], deck[j]] = [deck[j], deck[k]]
  }
  const hands = [0, 1, 2, 3].map((s) => sortHand(deck.slice(s * 10, s * 10 + 10), NO_TRUMP))
  return {
    record: {
      game: last?.game ?? Date.now().toString(36),
      hand: (last?.hand ?? 0) + 1,
      dealer,
      dealt: hands,
      kitty: deck.slice(40),
      scores,
      moves: [],
      flags: [],
    },
    last,
    dealer,
    hands,
    kitty: deck.slice(40),
    taken: [],
    discards: [],
    phase: 'bidding',
    turn: nextSeat(dealer),
    calls: [null, null, null, null],
    high: null,
    out: null,
    trick: [],
    led: null,
    played: [],
    voids: [[], [], [], []],
    tricks: [0, 0],
    lastWinner: null,
    scores,
    result: null,
    winner: null,
    log: [...log, `${says(dealer, 'deal', 'deals')}.`],
  }
}

// ---- Bidding: one bid each, starting left of the dealer.

export function allowedBids(g: Game): Bid[] {
  if (g.phase !== 'bidding') return []
  return ALL_BIDS.filter((b) => !g.high || b.value > g.high.bid.value)
}

function call(g: Game, c: Call, rand: () => number): Game {
  if (g.phase !== 'bidding') throw new Error('Not bidding now')
  const bid = c === 'pass' ? null : allowedBids(g).find((b) => b.value === c.value)
  if (c !== 'pass' && !bid) throw new Error('That bid is not high enough')
  const seat = g.turn
  const calls = [...g.calls]
  calls[seat] = bid ?? 'pass'
  const high = bid ? { seat, bid } : g.high
  const log = [...g.log, bid ? `${says(seat, 'bid', 'bids')} ${bidName(bid)}.` : `${says(seat, 'pass', 'passes')}.`]
  if (seat !== g.dealer) return { ...g, calls, high, turn: nextSeat(seat), log }
  if (!high) return deal(g.scores, nextSeat(g.dealer), [...log, 'Everyone passed, so the cards are dealt again.'], rand, g.record)
  const hands = g.hands.map((h, s) => sortHand(s === high.seat ? [...h, ...g.kitty] : h, high.bid.trump))
  return {
    ...g,
    calls,
    high,
    hands,
    kitty: [],
    taken: g.kitty,
    phase: 'discard',
    turn: high.seat,
    log: [...log, `${says(high.seat, 'take', 'takes')} the kitty.`],
  }
}

function discard(g: Game, cards: Card[]): Game {
  if (g.phase !== 'discard') throw new Error('Not discarding now')
  const hand = g.hands[g.turn]
  if (new Set(cards).size !== 5 || cards.length !== 5 || !cards.every((c) => hand.includes(c))) throw new Error('Put back five of your cards')
  const hands = g.hands.map((h, s) => (s === g.turn ? h.filter((c) => !cards.includes(c)) : h))
  const nullo = g.high!.bid.nullo
  const out = nullo ? partnerOf(g.turn) : null
  const log = nullo ? [...g.log, `${says(out!, 'sit', 'sits')} out.`] : g.log
  // The bidder leads.
  return { ...g, hands, discards: cards, out, phase: 'play', log }
}

// ---- Play

export const legalCards = (g: Game): Card[] => (g.phase === 'play' ? legalFrom(g.hands[g.turn], g.led, trumpOf(g)) : [])

/** Whether leading this card means naming a suit: the joker, without trump. */
export const mustName = (g: Game, c: Card) => c === JOKER && g.trick.length === 0 && trumpOf(g) === NO_TRUMP

/** The suits a led joker may name: not one its holder has shown they're out of. */
export const nameable = (g: Game): Suit[] => {
  const free = ([0, 1, 2, 3] as Suit[]).filter((s) => !g.voids[g.turn].includes(s))
  return free.length > 0 ? free : [0, 1, 2, 3]
}

function nextActive(g: Game, s: Seat): Seat {
  const n = nextSeat(s)
  return n === g.out ? nextSeat(n) : n
}

function play(g: Game, card: Card, named?: Suit): Game {
  if (!legalCards(g).includes(card)) throw new Error('That card is not legal')
  const seat = g.turn
  const t = trumpOf(g)
  let led = g.led
  let voids = g.voids
  if (g.trick.length === 0) {
    if (mustName(g, card)) {
      if (named === undefined || !nameable(g).includes(named)) throw new Error('Name a suit for the joker')
      led = named
    } else {
      led = suitOf(card, t) as Suit
    }
  } else if (suitOf(card, t) !== led && !voids[seat].includes(led!)) {
    voids = voids.map((v, s) => (s === seat ? [...v, led!] : v))
  }
  const hands = g.hands.map((h, s) => (s === seat ? h.filter((c) => c !== card) : h))
  const trick = [...g.trick, { seat, card }]
  const next = { ...g, hands, trick, led, voids, played: [...g.played, { seat, card }] }
  if (trick.length < (g.out === null ? 4 : 3)) return { ...next, turn: nextActive(g, seat) }
  const winner = trick[trickWinner(trick.map((p) => p.card), t)].seat
  const tricks: [number, number] = [...g.tricks]
  tricks[teamOf(winner)]++
  return { ...next, tricks, turn: winner, lastWinner: winner, phase: 'trickDone', log: [...g.log, `${says(winner, 'take', 'takes')} the trick.`] }
}

/** Clears a finished trick, and scores the hand after the tenth. */
function collect(g: Game): Game {
  if (g.phase !== 'trickDone') throw new Error('No trick to clear')
  const cleared = { ...g, trick: [], led: null }
  return g.hands[g.turn].length > 0 ? { ...cleared, phase: 'play' } : score(cleared)
}

// ---- Scoring

export function handPoints(bid: Bid, bidTeam: Team, bidderTricks: number): { made: boolean; points: [number, number] } {
  const made = bid.nullo ? bidderTricks === 0 : bidderTricks >= bid.level
  const points: [number, number] = [0, 0]
  points[bidTeam] = made ? bid.value + (!bid.nullo && bidderTricks === 10 ? RULES.sweep : 0) : -bid.value
  points[1 - bidTeam] = RULES.perTrick * (bid.nullo ? bidderTricks : 10 - bidderTricks)
  return { made, points }
}

/**
 * Who has won at these scores, if anyone. Reaching 500 wins, and if both do on
 * one hand the bidders win. Falling to minus 500 loses.
 */
export function winnerAt(scores: [number, number], bidTeam: Team): Team | null {
  const other = (1 - bidTeam) as Team
  if (scores[bidTeam] >= RULES.target) return bidTeam
  if (scores[other] >= RULES.target || scores[bidTeam] <= -RULES.target) return other
  return null
}

function score(g: Game): Game {
  const { seat: bidder, bid } = g.high!
  const team = teamOf(bidder)
  const { made, points } = handPoints(bid, team, g.tricks[team])
  const scores: [number, number] = [g.scores[0] + points[0], g.scores[1] + points[1]]
  const winner = winnerAt(scores, team)
  const side = team === 0 ? 'your side' : 'their side'
  return {
    ...g,
    scores,
    winner,
    result: { bidder, bid, made, tricks: g.tricks, points },
    phase: winner === null ? 'handDone' : 'gameOver',
    log: [...g.log, `${made ? 'Made' : 'Set'}: ${bidName(bid)}, and ${side} took ${g.tricks[team]}${made && !bid.nullo && g.tricks[team] === 10 ? `, a sweep for ${RULES.sweep} extra` : ''}.`],
  }
}

// ---- Actions

/** `why` is a bot's reasons, kept in the hand's record. */
export type Action = { why?: string } & (
  | { type: 'call'; call: Call }
  | { type: 'discard'; cards: Card[] }
  | { type: 'play'; card: Card; named?: Suit }
  | { type: 'collect' }
  | { type: 'next' }
  | { type: 'new' }
  | { type: 'flag' }
)

function describe(g: Game, a: Action): string | null {
  const what =
    a.type === 'call'
      ? a.call === 'pass'
        ? 'passes'
        : `bids ${bidName(a.call)}`
      : a.type === 'discard'
        ? `puts back ${a.cards.map(cardText).join(' ')}`
        : a.type === 'play'
          ? `${g.trick.length === 0 ? 'leads' : 'plays'} ${cardText(a.card)}${mustName(g, a.card) ? ` naming ${SUIT_NAME[a.named!].toLowerCase()}` : ''}`
          : null
  return what && `${SEAT_NAME[g.turn]} ${what}${a.why ? ` [${a.why}]` : ''}`
}

export function apply(g: Game, a: Action, rand: () => number = Math.random): Game {
  const move = describe(g, a)
  return move ? change({ ...g, record: { ...g.record, moves: [...g.record.moves, move] } }, a, rand) : change(g, a, rand)
}

function change(g: Game, a: Action, rand: () => number): Game {
  switch (a.type) {
    case 'call':
      return call(g, a.call, rand)
    case 'discard':
      return discard(g, a.cards)
    case 'play':
      return play(g, a.card, a.named)
    case 'collect':
      return collect(g)
    case 'next':
      if (g.phase !== 'handDone') throw new Error('The hand is not over')
      return deal(g.scores, nextSeat(g.dealer), g.log, rand, g.record)
    case 'flag':
      return { ...g, record: { ...g.record, flags: [...g.record.flags, g.record.moves.length] } }
    case 'new':
      return newGame(rand)
  }
}

/** A game saved before hands were recorded gets a record from here on. */
export function withRecord(g: Game): Game {
  if (g.record) return g
  const record: HandRecord = {
    game: Date.now().toString(36),
    hand: 1,
    dealer: g.dealer,
    dealt: g.hands,
    kitty: g.kitty,
    scores: g.scores,
    moves: [`Recording began partway through this hand, after ${g.played.length} cards.`],
    flags: [],
  }
  return { ...g, record, last: null }
}
