import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App, { hot } from './App.tsx'
import type { Game } from './engine/game.ts'

function start(data: { game?: unknown } = {}) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App saved={data.game as Game | undefined} />
    </StrictMode>,
  )
}

if (hot?.ready) hot.ready(start)
else start(hot?.data ?? {})
