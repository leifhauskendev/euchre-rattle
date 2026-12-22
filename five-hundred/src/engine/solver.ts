// Runs the compiled solver. See solver/solver.c for what the numbers mean.

import { type Card, type Suit, type Trump } from './cards.ts'
import { SOLVER_WASM } from './solver-wasm.ts'

export type Position = {
  /** Who holds each card, 0 to 3, or 4 for out of play. */
  owner: Uint8Array
  trump: Trump
  nullo: boolean
  /** The seat sitting out, or null. */
  out: number | null
  /** The side whose tricks are counted: 0 or 1. */
  team: number
  leader: number
  trick: Card[]
  led: Suit | null
  /** Tricks left to play, with the one in progress. */
  left: number
  /** Whether to value each card, or, at the start of a trick, the whole position. */
  perCard: boolean
}

/** Per card: the tricks after playing it, -1 if it can't be, and 45 to 48 for a led joker by suit named. Otherwise one number. */
export type Answer = Int8Array

type Exports = { memory: WebAssembly.Memory; input: WebAssembly.Global; output: WebAssembly.Global; run(): number }

export function loadSolver(): (p: Position) => Answer {
  const bytes = Uint8Array.from(atob(SOLVER_WASM), (c) => c.charCodeAt(0))
  const x = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Exports
  const input = new Int32Array(x.memory.buffer, x.input.value as number, 64)
  const output = new Int32Array(x.memory.buffer, x.output.value as number, 64)
  return (p) => {
    input.set(p.owner)
    input[45] = p.trump
    input[46] = p.out ?? 9
    input[47] = p.nullo ? 1 : 0
    input[48] = p.team === 0 ? 5 : 10
    input[49] = p.leader
    input[50] = p.trick.length
    p.trick.forEach((c, k) => (input[51 + k] = c))
    input[54] = p.led ?? -1
    input[55] = p.left
    input[56] = p.perCard ? 1 : 0
    const r = x.run()
    return p.perCard ? Int8Array.from(output.subarray(0, 49)) : Int8Array.of(r)
  }
}
