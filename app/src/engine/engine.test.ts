import { describe, expect, it } from 'vitest'
import { type Card, type Rank, type Suit, cardId, effectiveSuit, isLegal, power, trickWinner } from './cards'
import { botCall, botGive, botPlay, botTrump } from './bots'
import { type Game, call, chooseTrump, collect, exchange, handPoints, newGame, nextHand, play } from './game'

const c = (s: string): Card => ({ rank: s.slice(0, -1) as Rank, suit: s.slice(-1) as Suit })

describe('bowers', () => {
  it('the left bower follows as trump', () => {
    expect(effectiveSuit(c('JD'), 'H')).toBe('H')
    expect(effectiveSuit(c('JS'), 'C')).toBe('C')
    expect(effectiveSuit(c('JD'), null)).toBe('D')
  })
  it('right bower beats left bower beats the ace of trump', () => {
    expect(power(c('JH'), 'H', 'D')).toBe(13)
    expect(power(c('JD'), 'H', 'D')).toBe(12)
    expect(power(c('AH'), 'H', 'D')).toBe(11)
  })
  it('in a trick led in the left bower printed suit, it still counts as trump', () => {
    expect(trickWinner([c('AD'), c('JD'), c('KD'), c('9D')], 'H')).toBe(1)
  })
})

describe('following suit', () => {
  const hand = [c('JD'), c('9S'), c('AC')]
  it('a trump lead must be followed with the left bower', () => {
    expect(isLegal(hand, c('9S'), 'H', 'H')).toBe(false)
    expect(isLegal(hand, c('JD'), 'H', 'H')).toBe(true)
  })
  it('the left bower does not count as its printed suit', () => {
    expect(isLegal(hand, c('9S'), 'D', 'H')).toBe(true)
  })
})

describe('trick winner', () => {
  it('highest of the led suit wins without trump', () => {
    expect(trickWinner([c('10S'), c('AS'), c('AH'), c('KS')], 'C')).toBe(1)
  })
  it('any trump beats the led suit', () => {
    expect(trickWinner([c('AS'), c('9C'), c('KS'), c('QS')], 'C')).toBe(1)
  })
  it('no-trump: aces high, jacks plain', () => {
    expect(trickWinner([c('JS'), c('QS'), c('AH'), c('9S')], null)).toBe(1)
  })
})

describe('scoring', () => {
  it('made bid: a point a trick each', () => {
    expect(handPoints(4, 0, [4, 2])).toEqual({ made: true, points: [4, 2] })
  })
  it('set bid: bidders lose 5, defenders keep their tricks', () => {
    expect(handPoints(5, 1, [2, 4])).toEqual({ made: false, points: [2, -5] })
  })
  it('a sweep sets the defenders', () => {
    expect(handPoints(4, 0, [6, 0])).toEqual({ made: true, points: [6, -5] })
  })
  it('pfeffer: +12 and defenders set, or -10', () => {
    expect(handPoints('pfeffer', 1, [0, 6])).toEqual({ made: true, points: [-5, 12] })
    expect(handPoints('pfeffer', 1, [1, 5])).toEqual({ made: false, points: [1, -10] })
  })
})

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

function step(g: Game): Game {
  switch (g.phase) {
    case 'bidding':
      return call(g, botCall(g))
    case 'trump':
      return chooseTrump(g, botTrump(g))
    case 'exchange':
      return exchange(g, botGive(g))
    case 'play':
      return play(g, botPlay(g))
    case 'trickDone':
      return collect(g)
    default:
      throw new Error(g.phase)
  }
}

describe('whole games between bots', () => {
  it('finish, play every card once a hand and add up', () => {
    let pfeffers = 0
    let noTrump = 0
    for (let n = 0; n < 300; n++) {
      const rand = seeded(n + 1)
      let g = newGame(rand)
      let hands = 0
      while (g.phase !== 'gameOver') {
        const played = new Set<string>()
        let total: [number, number] = [...g.scores]
        while (g.phase !== 'handDone' && g.phase !== 'gameOver') {
          if (g.phase === 'trickDone') g.lastTrick!.plays.forEach((p) => played.add(cardId(p.card)))
          g = step(g)
        }
        const r = g.result!
        if (r.bid === 'pfeffer') pfeffers++
        if (g.trump === null) noTrump++
        expect(played.size).toBe(r.bid === 'pfeffer' ? 18 : 24)
        expect(r.tricks[0] + r.tricks[1]).toBe(6)
        total = [total[0] + r.points[0], total[1] + r.points[1]]
        expect(g.scores).toEqual(total)
        hands++
        expect(hands).toBeLessThan(400)
        if (g.phase === 'handDone') g = nextHand(g, rand)
      }
      expect(Math.max(...g.scores)).toBeGreaterThanOrEqual(42)
    }
    expect(pfeffers).toBeGreaterThan(0)
    expect(noTrump).toBeGreaterThan(0)
  })
})
