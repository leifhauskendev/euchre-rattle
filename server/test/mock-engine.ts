// A stand-in for the Rattle engine's command line, for testing the server
// without it. It answers `choose` with the first legal card and `bidvalue`
// with a fixed number, in the same format.

import { createInterface } from 'node:readline'
import { type Card, type Rank, type Suit, type Trump, effectiveSuit, isLegal } from '../../app/src/pfeffer/engine/cards.ts'

const parse = (w: string): Card[] =>
  w === '-' ? [] : (w.match(/../g) ?? []).map((t) => ({ rank: (t[0] === 'T' ? '10' : t[0]) as Rank, suit: t[1] as Suit }))
const text = (c: Card) => (c.rank === '10' ? 'T' : c.rank) + c.suit

createInterface({ input: process.stdin }).on('line', (line) => {
  const w = line.trim().split(/\s+/)
  if (w[0] === 'bidvalue') {
    process.stdout.write(`${w[6] === '-' ? 380 : 300}\n`)
    return
  }
  if (w[0] === 'solve') {
    process.stdout.write(`${Math.floor(Math.random() * 7)}\n`)
    return
  }
  if (w[0] !== 'choose' && w[0] !== 'best') {
    process.stdout.write('error: unknown\n')
    return
  }
  const [trumpWord, leaderWord, outWord, ...rest] = w[0] === 'best' ? w.slice(1) : w.slice(4)
  const trump: Trump = trumpWord === 'N' ? null : (trumpWord as Suit)
  const hands = rest.slice(0, 4).map(parse)
  const trick = rest[4] ? parse(rest[4]) : []
  const out = outWord === '-' ? -1 : Number(outWord)
  let seat = Number(leaderWord)
  for (let k = 0; k < trick.length; k++) {
    do seat = (seat + 1) % 4
    while (seat === out)
  }
  const led = trick.length === 0 ? null : effectiveSuit(trick[0], trump)
  const legal = hands[seat].filter((c) => isLegal(hands[seat], c, led, trump))
  if (w[0] === 'best') {
    process.stdout.write(legal.map((c) => `${text(c)}:${Math.floor(Math.random() * 4)}`).join(' ') + '\n')
    return
  }
  process.stdout.write(legal.length ? `${text(legal[0])}\n` : 'error: no card\n')
})
