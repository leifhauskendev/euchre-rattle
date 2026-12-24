// Cards and rules of play for 500 with the 45-card American deck: fours to aces
// and a joker. A card is a number: suit * 11 + rank, and 44 for the joker.

export type Suit = 0 | 1 | 2 | 3
/** A suit, or 4 for no-trump. Nullo is played without trump too. */
export type Trump = Suit | 4
export type Card = number

export const JOKER: Card = 44
export const NO_TRUMP = 4
export const SUITS: Suit[] = [0, 1, 2, 3]
export const SUIT_NAME = ['Clubs', 'Diamonds', 'Hearts', 'Spades']
export const SUIT_SYMBOL = ['♣', '♦', '♥', '♠']
export const RANKS = ['4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
const JACK = 7
const ACE = 10

export const DECK: Card[] = Array.from({ length: 45 }, (_, c) => c)
export const rankOf = (c: Card) => c % 11
export const isAce = (c: Card) => c !== JOKER && rankOf(c) === ACE
export const isRed = (c: Card) => c !== JOKER && (Math.floor(c / 11) === 1 || Math.floor(c / 11) === 2)
export const cardName = (c: Card) =>
  c === JOKER ? 'joker' : `${RANKS[rankOf(c)]} of ${SUIT_NAME[Math.floor(c / 11)].toLowerCase()}`

/** The other suit of the same color, whose jack is the left bower. */
export const sisterSuit = (s: Suit): Suit => (3 - s) as Suit

/** The suit a card follows as. Without trump the joker is a suit of its own, 4. */
export function suitOf(c: Card, t: Trump): Suit | 4 {
  if (c === JOKER) return t
  const s = Math.floor(c / 11) as Suit
  return t !== NO_TRUMP && rankOf(c) === JACK && s === sisterSuit(t) ? t : s
}

/** A card's place in its suit: joker 13, right 12, left 11, and ranks 0 to 10. */
export function strength(c: Card, t: Trump): number {
  if (c === JOKER) return 13
  if (t !== NO_TRUMP && rankOf(c) === JACK) {
    const s = Math.floor(c / 11)
    if (s === t) return 12
    if (s === sisterSuit(t)) return 11
  }
  return rankOf(c)
}

/** Whether `c` takes a trick that `best` is winning. */
export function beats(c: Card, best: Card, t: Trump): boolean {
  if (best === JOKER) return false
  if (c === JOKER) return true
  const a = suitOf(c, t)
  const b = suitOf(best, t)
  return a === b ? strength(c, t) > strength(best, t) : a === t
}

/** Which of the cards, in play order, wins the trick. */
export function trickWinner(cards: Card[], t: Trump): number {
  let w = 0
  for (let k = 1; k < cards.length; k++) if (beats(cards[k], cards[w], t)) w = k
  return w
}

/**
 * The cards that may be played. `led` is null for the lead. You must follow
 * suit if you can. Without trump the joker follows nothing, so it can be
 * played only when you have none of the suit led.
 */
export function legalFrom(hand: Card[], led: Suit | null, t: Trump): Card[] {
  if (led === null) return hand
  const follow = hand.filter((c) => suitOf(c, t) === led)
  return follow.length > 0 ? follow : hand
}

/** Left to right: trump last, each suit from low to high. */
export function sortHand(hand: Card[], t: Trump): Card[] {
  // Alternating colors read more easily.
  const place = [0, 1, 3, 2]
  const key = (c: Card) => {
    const s = suitOf(c, t)
    return (s === t || s === 4 ? 9 : place[s]) * 20 + strength(c, t)
  }
  return [...hand].sort((a, b) => key(a) - key(b))
}

/** Short text for a card, such as 10D, or JOKER. */
export const cardText = (c: Card) => (c === JOKER ? 'JOKER' : RANKS[rankOf(c)] + 'CDHS'[Math.floor(c / 11)])
