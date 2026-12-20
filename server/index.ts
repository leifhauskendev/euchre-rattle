// The Pfeffer game server. It serves the table, holds each game, and plays the
// three bots with the Rattle engine. Seat 0, the browser, sees only its own hand.
//
//   PFEFFER_ENGINE=~/cli PORT=8080 npm start

import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import { type Action, type Game, apply, newGame, viewFor, yours } from '../app/src/engine/game.ts'
import { availableParallelism } from 'node:os'
import { startPool } from './engine.ts'
import { type Asker, type Voids, engineCall, engineGive, enginePlay, engineTrump, noVoids, noteVoid, prepareBids } from './bots.ts'

const here = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 8080)
const ENGINE = process.env.PFEFFER_ENGINE ?? join(homedir(), 'cli')
const PAGE = process.env.PFEFFER_PAGE ?? join(here, '..', 'app', 'dist', 'index.html')

/** A bot move shows for at least this long, so you can follow it. */
const BOT_PAUSE = Number(process.env.BOT_PAUSE ?? 500)
const TRICK_PAUSE = Number(process.env.TRICK_PAUSE ?? 1300)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The next move by a bot, or null when it's seat 0's turn or the hand is over. */
async function botMove(engine: Asker | null, g: Game, voids: Voids): Promise<Action | null> {
  if (g.phase === 'trickDone') return { type: 'collect' }
  if (g.turn === 0) return null
  switch (g.phase) {
    case 'bidding':
      return { type: 'call', call: await engineCall(engine, g) }
    case 'trump':
      return { type: 'trump', trump: await engineTrump(engine, g) }
    case 'exchange':
      return { type: 'give', card: engineGive(g) }
    case 'play':
      return { type: 'play', card: await enginePlay(engine, g, voids) }
    default:
      return null
  }
}

/** One game, for one browser connection. */
class Table {
  game: Game = newGame()
  voids: Voids = noVoids()
  busy = false

  constructor(
    private socket: WebSocket,
    private engine: Asker | null,
  ) {
    prepareBids(this.engine, this.game)
    this.send()
    void this.run()
  }

  send() {
    if (this.socket.readyState === this.socket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'state', game: viewFor(this.game) }))
    }
  }

  step(a: Action) {
    if (a.type === 'play') noteVoid(this.voids, this.game, a.card)
    const before = this.game.phase
    this.game = apply(this.game, a)
    if (this.game.phase === 'bidding' && before !== 'bidding') {
      this.voids = noVoids()
      prepareBids(this.engine, this.game)
    }
  }

  /** Plays the bots until it's seat 0's turn. */
  async run() {
    if (this.busy) return
    this.busy = true
    try {
      for (;;) {
        const started = Date.now()
        const a = await botMove(this.engine, this.game, this.voids)
        if (!a) break
        const wait = (a.type === 'collect' ? TRICK_PAUSE : BOT_PAUSE) - (Date.now() - started)
        if (wait > 0) await sleep(wait)
        if (this.socket.readyState !== this.socket.OPEN) return
        this.step(a)
        this.send()
      }
    } finally {
      this.busy = false
    }
  }

  receive(text: string) {
    let a: Action
    try {
      a = JSON.parse(text)
    } catch {
      return
    }
    if (this.busy || !yours(this.game, a)) return this.send()
    try {
      this.step(a)
    } catch {
      // Not a legal move: show the true state again.
    }
    this.send()
    void this.run()
  }
}

// One engine process per core, leaving one for everything else, up to 8.
const PROCESSES = Number(process.env.PFEFFER_PROCESSES ?? Math.min(8, Math.max(1, availableParallelism() - 1)))
const engine = startPool(ENGINE, PROCESSES)
console.log(engine ? `Engine: ${ENGINE}, ${engine.size} processes` : `No engine at ${ENGINE}: the bots will use rules of thumb`)

const server = createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    try {
      const page = readFileSync(PAGE)
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(page)
    } catch {
      res.writeHead(500, { 'content-type': 'text/plain' })
      res.end(`Build the table first: cd app && npm run build (looked for ${PAGE})`)
    }
    return
  }
  res.writeHead(404)
  res.end()
})

const sockets = new WebSocketServer({ server, path: '/ws' })
sockets.on('connection', (socket) => {
  const table = new Table(socket, engine)
  socket.on('message', (data) => table.receive(String(data)))
})

server.listen(PORT, () => console.log(`Pfeffer at http://localhost:${PORT}`))
