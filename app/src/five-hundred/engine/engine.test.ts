import { describe, expect, it } from 'vitest'
import { type Card, type Suit, type Trump, DECK, JOKER, beats, legalFrom, strength, suitOf, trickWinner } from './cards.ts'
import { ALL_BIDS, NULLO, type Game, allowedBids, apply, bidName, bidOf, handPoints, newGame, winnerAt } from './game.ts'
import { type Position, loadSolver } from './solver.ts'
import { expected, gain } from './bots.ts'
import { rulesAction } from './rules-bot.ts'

const c = (s: string): Card => (s === 'joker' ? JOKER : 'CDHS'.indexOf(s.slice(-1)) * 11 + ['4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].indexOf(s.slice(0, -1)))
const [C, D, H, S, NT] = [0, 1, 2, 3, 4] as Trump[]

export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('cards', () => {
  it('has 45', () => expect(new Set(DECK).size).toBe(45))
  it('trump runs joker, right, left, ace', () => {
    const order = ['joker', 'JH', 'JD', 'AH', 'KH', '4H'].map(c)
    for (let k = 1; k < order.length; k++) expect(beats(order[k - 1], order[k], H)).toBe(true)
    expect(suitOf(c('JD'), H)).toBe(H)
    expect(suitOf(c('JS'), C)).toBe(C)
    expect(suitOf(c('JD'), S)).toBe(D)
    expect(strength(c('JD'), NT)).toBe(7)
  })
  it('the left bower must follow trump', () => expect(legalFrom([c('JD'), c('AS')], H as Suit, H)).toEqual([c('JD')]))
  it('without trump the joker waits for a void, then wins', () => {
    expect(legalFrom([JOKER, c('4S')], S as Suit, NT)).toEqual([c('4S')])
    expect(legalFrom([JOKER, c('4S')], D as Suit, NT)).toEqual([JOKER, c('4S')])
    expect(trickWinner([c('AD'), JOKER, c('KD')], NT)).toBe(1)
    expect(trickWinner([JOKER, c('AD')], NT)).toBe(0)
  })
})

describe('bids and scores', () => {
  it('uses the usual table', () => {
    expect(bidOf(6, S).value).toBe(40)
    expect(bidOf(7, H).value).toBe(200)
    expect(bidOf(10, NT).value).toBe(520)
    expect(ALL_BIDS.length).toBe(26)
  })
  it('nullo is between 8 spades and 8 clubs', () => {
    const k = ALL_BIDS.indexOf(NULLO)
    expect([bidName(ALL_BIDS[k - 1]), bidName(ALL_BIDS[k + 1])]).toEqual(['8 spades', '8 clubs'])
  })
  it('taking all ten on a made bid earns 100 more', () => {
    expect(handPoints(bidOf(8, H), 0, 10)).toEqual({ made: true, points: [400, 0] })
    expect(handPoints(bidOf(8, H), 0, 9)).toEqual({ made: true, points: [300, 10] })
    expect(handPoints(NULLO, 0, 10)).toEqual({ made: false, points: [-250, 100] })
  })
  it('scores add up from hand to hand', () => {
    const rand = seeded(77)
    let g = newGame(rand)
    let sum = [0, 0]
    while (g.phase !== 'gameOver') {
      if (g.phase === 'handDone') g = apply(g, { type: 'next' }, rand)
      else g = apply(g, rulesAction(g), rand)
      if (g.result && g.phase !== 'trickDone') {
        sum = [sum[0] + g.result.points[0], sum[1] + g.result.points[1]]
        expect(g.scores).toEqual(sum)
      }
    }
  })
  it('defenders always score their tricks', () => {
    expect(handPoints(bidOf(7, H), 0, 8)).toEqual({ made: true, points: [200, 20] })
    expect(handPoints(bidOf(7, H), 1, 6)).toEqual({ made: false, points: [40, -200] })
    expect(handPoints(NULLO, 0, 0)).toEqual({ made: true, points: [250, 0] })
    expect(handPoints(NULLO, 0, 2)).toEqual({ made: false, points: [-250, 20] })
  })
})

describe('a hand', () => {
  it('bids once around, takes the kitty and the bidder leads', () => {
    let g: Game = { ...newGame(seeded(3)), dealer: 3, turn: 0 }
    g = apply(g, { type: 'call', call: bidOf(6, H) })
    expect(() => apply(g, { type: 'call', call: bidOf(6, D) })).toThrow()
    g = apply(g, { type: 'call', call: 'pass' })
    g = apply(g, { type: 'call', call: NULLO })
    expect(allowedBids(g)[0].value).toBe(260)
    g = apply(g, { type: 'call', call: 'pass' })
    expect([g.phase, g.turn, g.hands[2].length]).toEqual(['discard', 2, 15])
    g = apply(g, { type: 'discard', cards: g.hands[2].slice(0, 5) })
    expect([g.phase, g.turn, g.out, g.hands[2].length]).toEqual(['play', 2, 0, 10])
  })
  it('deals again when everyone passes', () => {
    let g = newGame(seeded(4))
    const dealer = g.dealer
    for (let k = 0; k < 4; k++) g = apply(g, { type: 'call', call: 'pass' })
    expect([g.phase, g.dealer]).toEqual(['bidding', (dealer + 1) % 4])
  })
  it('whole games end, with every card accounted for', () => {
    for (let n = 0; n < 150; n++) {
      const rand = seeded(n + 50)
      let g = newGame(rand)
      let hands = 0
      while (g.phase !== 'gameOver') {
        const before = g.scores
        if (g.phase === 'handDone') {
          const r = g.result!
          expect(r.tricks[0] + r.tricks[1]).toBe(10)
          expect(new Set([...g.played.map((p) => p.card), ...g.discards]).size).toBe(g.out === null ? 45 : 35)
          expect(++hands).toBeLessThan(300)
          g = apply(g, { type: 'next' }, rand)
          expect(g.scores).toEqual(before)
        } else g = apply(g, rulesAction(g), rand)
      }
    }
  })
})

// The plain answer: try everything, with the rules in cards.ts.
function plain(hands: Card[][], turn: number, trick: { seat: number; card: Card }[], led: Suit | null, p: Position): number {
  const size = p.out === null ? 4 : 3
  if (trick.length === size) {
    const w = trick[trickWinner(trick.map((x) => x.card), p.trump)].seat
    const won = w % 2 === p.team ? 1 : 0
    return won + (hands[w].length === 0 ? 0 : plain(hands, w, [], null, p))
  }
  const most = (turn % 2 === p.team) !== p.nullo
  let best = most ? -1 : 99
  for (const card of legalFrom(hands[turn], led, p.trump)) {
    const names = led === null && card === JOKER && p.trump === NT ? ([0, 1, 2, 3] as Suit[]) : [led ?? (suitOf(card, p.trump) as Suit)]
    for (const name of names) {
      const v = plain(...step(hands, turn, trick, card, name, p), p)
      best = most ? Math.max(best, v) : Math.min(best, v)
    }
  }
  return best
}
function step(hands: Card[][], turn: number, trick: { seat: number; card: Card }[], card: Card, name: Suit, p: Position): [Card[][], number, { seat: number; card: Card }[], Suit] {
  let n = (turn + 1) % 4
  if (n === p.out) n = (n + 1) % 4
  return [hands.map((h, s) => (s === turn ? h.filter((x) => x !== card) : h)), n, [...trick, { seat: turn, card }], name]
}

describe('the solver agrees with a plain search', () => {
  it('card by card, on random deals of up to three each, from any point in a trick', () => {
    const solve = loadSolver()
    const rand = seeded(9)
    const pick = (n: number) => Math.floor(rand() * n)
    let checked = 0
    for (let n = 0; n < 1500; n++) {
      const size = 1 + pick(3)
      // Few cards from few suits make closer fights, and the joker is common.
      const deck = DECK.filter((x) => x === JOKER || x % 11 > 2).sort(() => rand() - 0.5)
      if (rand() < 0.5) deck.unshift(...deck.splice(deck.indexOf(JOKER), 1))
      let hands: Card[][] = [0, 1, 2, 3].map((s) => deck.filter((_, k) => k % 4 === s).slice(0, size))
      const nullo = rand() < 0.25
      const team = pick(2)
      const out = nullo ? team + 2 * pick(2) : null
      if (out !== null) hands[out] = []
      const p: Position = { owner: new Uint8Array(45), trump: nullo ? NT : (pick(5) as Trump), nullo, out, team, leader: 0, trick: [], led: null, left: size, perCard: true }
      do p.leader = pick(4)
      while (p.leader === out)
      let turn = p.leader
      let trick: { seat: number; card: Card }[] = []
      let led: Suit | null = null
      for (let k = pick(out === null ? 4 : 3); k > 0; k--) {
        const legal = legalFrom(hands[turn], led, p.trump)
        const card = legal[pick(legal.length)]
        const name: Suit = led ?? (suitOf(card, p.trump) === 4 ? (pick(4) as Suit) : (suitOf(card, p.trump) as Suit))
        ;[hands, turn, trick, led] = step(hands, turn, trick, card, name, p)
      }
      p.owner.fill(4)
      hands.forEach((h, s) => h.forEach((x) => (p.owner[x] = s)))
      p.trick = trick.map((x) => x.card)
      p.led = led
      const answer = solve(p)
      const legal = legalFrom(hands[turn], led, p.trump)
      for (const x of DECK) {
        if (!legal.includes(x)) {
          expect(answer[x]).toBe(-1)
        } else if (x === JOKER && led === null && p.trump === NT) {
          for (const s of [0, 1, 2, 3] as Suit[]) expect(answer[45 + s]).toBe(plain(...step(hands, turn, trick, x, s, p), p))
        } else {
          expect(answer[x]).toBe(plain(...step(hands, turn, trick, x, led ?? (suitOf(x, p.trump) as Suit), p), p))
        }
        checked++
      }
      if (trick.length === 0) expect(solve({ ...p, perCard: false })[0]).toBe(plain(hands, turn, [], null, p))
    }
    expect(checked).toBeGreaterThan(1000)
  }, 120000)

  it('the bots know what a hand is worth at this score', () => {
    // Defenders at 480 win with two tricks, so a bid that gives them up is a loss.
    expect(gain(bidOf(7, H), 1, 8, 0, [480, -220])).toBeGreaterThan(0)
    expect(gain(bidOf(7, H), 1, 8, 0, [0, 0])).toBeLessThan(0)
    // A bid the solver only just makes is worth less than one with a trick to spare.
    expect(expected(bidOf(7, H), 0, 7, 0, [0, 0])).toBeLessThan(expected(bidOf(7, H), 0, 8, 0, [0, 0]))
    expect(expected(bidOf(7, H), 0, 7, 0, [0, 0])).toBeCloseTo(-expected(bidOf(7, H), 0, 7, 1, [0, 0]))
  })
  it('both sides reaching 500 is a win for the bidders', () => {
    expect(winnerAt([500, 510], 0)).toBe(0)
    expect(winnerAt([500, 510], 1)).toBe(1)
    expect(winnerAt([-500, 0], 0)).toBe(1)
    expect(winnerAt([490, -490], 0)).toBe(null)
  })
})

