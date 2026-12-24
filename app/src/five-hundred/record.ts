// Saves each hand to the page's own private database, so Claude can look it up
// when you give feedback. Elsewhere, as on localhost, nothing is saved.

import { cardText } from './engine/cards.ts'
import { type Game, type HandRecord, SEAT_NAME, bidName } from './engine/game.ts'

type Doc = { set(data: object): Promise<unknown> }
type Db = { doc(path: string): Doc }
type Claude = { use?: (name: string) => Promise<unknown> }

const cards = (cs: number[]) => cs.map(cardText).join(' ')

export function handDoc(r: HandRecord, g: Game | null, bots: string) {
  return {
    game: r.game,
    hand: r.hand,
    at: Date.now(),
    bots,
    dealer: SEAT_NAME[r.dealer],
    dealt: Object.fromEntries(r.dealt.map((h, s) => [SEAT_NAME[s], cards(h)])),
    kitty: cards(r.kitty),
    scoresBefore: r.scores,
    moves: r.moves,
    flaggedAfterMoves: r.flags,
    phase: g ? g.phase : 'passed out',
    contract: g?.high ? `${SEAT_NAME[g.high.seat]}: ${bidName(g.high.bid)}` : null,
    tricks: g ? g.tricks : null,
    points: g?.result?.points ?? null,
    scoresAfter: g?.result ? g.scores : null,
  }
}

/** Saves hands one write at a time, a few seconds apart while one is being played. */
export class Recorder {
  private db: Promise<Db | null>
  private queue = new Map<string, () => object>()
  private written = new Set<string>()
  private busy = false
  private timer: ReturnType<typeof setTimeout> | undefined

  private onStatus: (saving: boolean) => void

  constructor(onStatus: (saving: boolean) => void) {
    this.onStatus = onStatus
    const claude = (window as unknown as { claude?: Claude }).claude
    this.db = claude?.use ? claude.use('db').then((d) => d as Db | null, () => null) : Promise.resolve(null)
  }

  save(g: Game, bots: string) {
    const id = (r: HandRecord) => `hands/${r.game}-${String(r.hand).padStart(3, '0')}`
    // The hand before was saved as it went, unless everyone passed.
    if (g.last && g.last.moves.length === 4 && g.last.moves.every((m) => / passes/.test(m)) && !this.written.has(id(g.last))) {
      const last = g.last
      this.written.add(id(last))
      this.queue.set(id(last), () => handDoc(last, null, bots))
    }
    if (g.record.moves.length > 0) this.queue.set(id(g.record), () => handDoc(g.record, g, bots))
    clearTimeout(this.timer)
    const now = g.result !== null || g.record.flags.length > 0
    this.timer = setTimeout(() => void this.flush(), now ? 0 : 2500)
  }

  private async flush() {
    if (this.busy) return
    this.busy = true
    try {
      const db = await this.db
      if (!db) return this.queue.clear()
      while (this.queue.size > 0) {
        const [path, make] = this.queue.entries().next().value!
        this.queue.delete(path)
        await db.doc(path).set(make())
        this.onStatus(true)
      }
    } catch {
      this.onStatus(false)
    } finally {
      this.busy = false
    }
  }
}
