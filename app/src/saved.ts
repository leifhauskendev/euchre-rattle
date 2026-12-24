// Games in progress, so you can leave one, play the other and come back. They
// are kept on this device where the browser allows it, and in memory always.

export type GameId = 'pfeffer' | 'five-hundred'

type Hot = {
  data?: unknown
  ready?: (start: (data: unknown) => void) => void
  snapshot?: (f: () => unknown) => void
}
/** On claude.ai, carries what's on screen across an update of the page. */
export const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot

const kept = new Map<string, unknown>()
const key = (id: GameId) => `${id}-game-1`

export function read(name: string): unknown {
  if (kept.has(name)) return kept.get(name)
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null')
  } catch {
    return null
  }
}

export function write(name: string, value: unknown) {
  kept.set(name, value)
  try {
    localStorage.setItem(name, JSON.stringify(value))
  } catch {
    // Nothing is kept between visits here.
  }
}

/** The saved game, if there is one and it looks whole. */
export function savedGame<G extends { hands: unknown[]; scores: number[] }>(id: GameId): G | null {
  const g = read(key(id)) as G | null
  return g && Array.isArray(g.hands) && Array.isArray(g.scores) && 'phase' in g ? g : null
}

export const saveGame = (id: GameId, g: object) => write(key(id), g)

/** Takes back what the last version of the page handed over. */
export function restore(data: unknown) {
  const d = data as { playing?: GameId; games?: Partial<Record<GameId, object>> } | undefined
  if (!d?.games) return
  for (const id of ['pfeffer', 'five-hundred'] as const) if (d.games[id]) kept.set(key(id), d.games[id])
  kept.set('playing', d.playing ?? null)
}

export const snapshot = () => ({
  playing: read('playing'),
  games: { pfeffer: savedGame('pfeffer'), 'five-hundred': savedGame('five-hundred') },
})
