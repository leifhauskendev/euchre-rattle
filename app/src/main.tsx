import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { hot, restore } from './saved.ts'

function start(data?: unknown) {
  restore(data)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

if (hot?.ready) hot.ready(start)
else start(hot?.data)
