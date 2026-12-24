// Solves batches on several threads, so the page stays smooth.

import SolverWorker from './solver.worker.ts?worker&inline'
import type { Solve } from './bots.ts'
import type { Answer, Position } from './solver.ts'

export type Pool = { solve: Solve; threads: number }

/** Starts the solver's threads, or gives null if they can't run here. */
export function startPool(): Promise<Pool | null> {
  const threads = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1))
  return new Promise((resolve) => {
    const waiting = new Map<number, (a: Answer[]) => void>()
    let workers: Worker[] = []
    let ready = 0
    let next = 0
    const fail = () => {
      workers.forEach((w) => w.terminate())
      resolve(null)
    }
    const solve: Solve = async (batch) => {
      const parts = await Promise.all(
        workers.map((w, k) => {
          const mine: Position[] = batch.filter((_, n) => n % workers.length === k)
          if (mine.length === 0) return Promise.resolve([] as Answer[])
          const id = next++
          return new Promise<Answer[]>((done) => {
            waiting.set(id, done)
            w.postMessage({ id, batch: mine })
          })
        }),
      )
      return batch.map((_, n) => parts[n % workers.length][Math.floor(n / workers.length)])
    }
    try {
      workers = Array.from({ length: threads }, () => new SolverWorker())
    } catch {
      return fail()
    }
    for (const w of workers) {
      w.onerror = fail
      w.onmessage = (e: MessageEvent<'ready' | { id: number; answers: Answer[] }>) => {
        if (e.data === 'ready') {
          if (++ready === threads) resolve({ solve, threads })
          return
        }
        waiting.get(e.data.id)?.(e.data.answers)
        waiting.delete(e.data.id)
      }
    }
    setTimeout(() => ready < threads && fail(), 8000)
  })
}
