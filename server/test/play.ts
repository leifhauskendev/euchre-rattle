// Plays whole games against the server as seat 0, over its WebSocket, with the
// stand-in engine, and checks that each one ends with a winner.

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { type Action, type Game, allowedCalls, legalCards } from '../../app/src/pfeffer/engine/game.ts'

const here = dirname(fileURLToPath(import.meta.url))
const PORT = 18000 + Math.floor(Math.random() * 1000)
const GAMES = 2

const server = spawn(join(here, '..', 'node_modules', '.bin', 'tsx'), [join(here, '..', 'index.ts')], {
  env: { ...process.env, PORT: String(PORT), BOT_PAUSE: '0', TRICK_PAUSE: '0', PFEFFER_ENGINE: join(here, 'mock-engine.sh') },
  stdio: ['ignore', 'pipe', 'inherit'],
})
await new Promise<void>((ready) => server.stdout!.on('data', (d) => String(d).includes('Pfeffer at') && ready()))

function myMove(g: Game): Action | null {
  if (g.phase === 'handDone') return { type: 'next' }
  if (g.turn !== 0) return null
  if (g.phase === 'bidding') return { type: 'call', call: allowedCalls(g)[0] }
  if (g.phase === 'trump') return { type: 'trump', trump: 'S' }
  if (g.phase === 'exchange') return { type: 'give', card: g.hands[0][0] }
  if (g.phase === 'play') return { type: 'play', card: legalCards(g)[0] }
  return null
}

for (let n = 0; n < GAMES; n++) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`)
  const result = await new Promise<Game>((done, fail) => {
    const timer = setTimeout(() => fail(new Error('the game took too long')), 600_000)
    let hidden = true
    ws.on('message', (data) => {
      const m = JSON.parse(String(data))
      const g: Game = m.game
      // The other hands must reach the browser face down.
      for (const s of [1, 2, 3]) if (g.hands[s].some((c) => !(c.suit === 'C' && c.rank === '9'))) hidden = false
      if (!hidden) fail(new Error('the server showed a hidden hand'))
      if (g.phase === 'gameOver') {
        clearTimeout(timer)
        return done(g)
      }
      const a = myMove(g)
      if (a) ws.send(JSON.stringify(a))
    })
  })
  ws.close()
  console.log(`game ${n + 1}: ${result.scores.join(' to ')}, ${result.winner === 0 ? 'your side' : 'their side'} won`)
}
server.kill()
console.log('ok')
