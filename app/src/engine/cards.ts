// The rules of play, matching specs/Lib.antt in the Rattle crate line for line,
// so this file can be swapped for the proved engine later.

export type Suit = 'C' | 'D' | 'H' | 'S'
export type Rank = '9' | '10' | 'J' | 'Q' | 'K' | 'A'
export type Card = { suit: Suit; rank: Rank }
/** `null` means a no-trump hand. */
export type Trump = Suit | null

export const SUITS: Suit[] = ['C', 'D', 'H', 'S']
export const RANKS: Rank[] = ['9', '10', 'J', 'Q', 'K', 'A']

export const SUIT_NAME: Record<Suit, string> = { C: 'Clubs', D: 'Diamonds', H: 'Hearts', S: 'Spades' }
export const SUIT_SYMBOL: Record<Suit, string> = { C: '♣', D: '♦', H: '♥', S: '♠' }

export const cardId = (c: Card) => `${c.rank}${c.suit}`
export const sameCard = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank

export function fullDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })))
}

/** The other suit of the same color, whose jack is the left bower. */
export function partnerSuit(s: Suit): Suit {
  return ({ C: 'S', S: 'C', D: 'H', H: 'D' } as const)[s]
}

export function isRightBower(c: Card, trump: Trump): boolean {
  return trump !== null && c.rank === 'J' && c.suit === trump
}

export function isLeftBower(c: Card, trump: Trump): boolean {
  return trump !== null && c.rank === 'J' && c.suit === partnerSuit(trump)
}

/** The suit a card follows as: the left bower follows as trump. */
export function effectiveSuit(c: Card, trump: Trump): Suit {
  return trump !== null && isLeftBower(c, trump) ? trump : c.suit
}

export function isTrump(c: Card, trump: Trump): boolean {
  return trump !== null && effectiveSuit(c, trump) === trump
}

const PLAIN: Record<Rank, number> = { '9': 1, '10': 2, J: 3, Q: 4, K: 5, A: 6 }
const TRUMP: Record<Rank, number> = { '9': 7, '10': 8, J: 0, Q: 9, K: 10, A: 11 }

/**
 * How strong a card is in a trick led in `led`: right bower 13, left bower 12,
 * other trump 7 to 11, the led suit 1 to 6, anything else 0.
 */
export function power(c: Card, trump: Trump, led: Suit): number {
  if (trump === null) return c.suit === led ? PLAIN[c.rank] : 0
  if (isRightBower(c, trump)) return 13
  if (isLeftBower(c, trump)) return 12
  if (c.suit === trump) return TRUMP[c.rank]
  if (c.suit === led) return PLAIN[c.rank]
  return 0
}

/** Index of the winning card, in play order. A later card wins only if strictly stronger. */
export function trickWinner(cards: Card[], trump: Trump): number {
  const led = effectiveSuit(cards[0], trump)
  let best = 0
  let top = power(cards[0], trump, led)
  for (let i = 1; i < cards.length; i++) {
    const p = power(cards[i], trump, led)
    if (top < p) {
      best = i
      top = p
    }
  }
  return best
}

export function canFollow(hand: Card[], led: Suit, trump: Trump): boolean {
  return hand.some((c) => effectiveSuit(c, trump) === led)
}

/** `led` is null when this card leads the trick. */
export function isLegal(hand: Card[], c: Card, led: Suit | null, trump: Trump): boolean {
  if (led === null) return true
  return effectiveSuit(c, trump) === led || !canFollow(hand, led, trump)
}

/** Strength of a card for sorting a hand and for bots, ignoring the led suit. */
export function standing(c: Card, trump: Trump): number {
  if (isTrump(c, trump)) return 100 + power(c, trump, c.suit)
  return PLAIN[c.rank]
}

export function sortHand(hand: Card[], trump: Trump): Card[] {
  const order = (c: Card) => {
    const s = effectiveSuit(c, trump)
    const group = s === trump ? 4 : SUITS.indexOf(s)
    return group * 100 + (s === trump ? power(c, trump, s) : PLAIN[c.rank])
  }
  return [...hand].sort((a, b) => order(a) - order(b))
}
