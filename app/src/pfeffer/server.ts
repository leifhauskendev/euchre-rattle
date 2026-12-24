// The Pfeffer game server, if this page came from one: it holds the game, and
// its bots ask the proved Rattle engine. The connection is one for the whole
// page, so the game is still there after a look at the other one.

import { useSyncExternalStore } from 'react'
import type { Action, Game } from './engine/game.ts'

let game: Game | null = null
let socket: WebSocket | null = null
let tried = false
const listeners = new Set<() => void>()

function set(g: Game | null) {
  game = g
  listeners.forEach((f) => f())
}

function connect() {
  if (tried) return
  tried = true
  if (!location.protocol.startsWith('http') || /(^|\.)(claude\.ai|claudeusercontent\.com)$/.test(location.hostname)) return
  try {
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
  } catch {
    return
  }
  socket.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data)
      if (m.type === 'state') set(m.game)
    } catch {
      // Not a message from the game server.
    }
  }
  socket.onclose = () => set(null)
}

const subscribe = (f: () => void) => {
  connect()
  listeners.add(f)
  return () => void listeners.delete(f)
}

/** The server's game, or null without a server. */
export const useServerGame = () => useSyncExternalStore(subscribe, () => game)
export const sendToServer = (a: Action) => socket?.send(JSON.stringify(a))
