// The Rattle engine, as a long-running process: one command a line in, one
// answer a line out, answered in order.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'

export class Engine {
  private proc: ChildProcessWithoutNullStreams
  private waiting: ((line: string) => void)[] = []
  private dead = false

  constructor(path: string) {
    this.proc = spawn(path, [], { stdio: ['pipe', 'pipe', 'pipe'] })
    createInterface({ input: this.proc.stdout }).on('line', (line) => this.waiting.shift()?.(line))
    this.proc.on('exit', () => this.stop())
    this.proc.on('error', () => this.stop())
  }

  private stop() {
    this.dead = true
    for (const answer of this.waiting.splice(0)) answer('error: the engine stopped')
  }

  get running(): boolean {
    return !this.dead
  }

  ask(command: string): Promise<string> {
    if (this.dead) return Promise.resolve('error: the engine stopped')
    return new Promise((resolve) => {
      this.waiting.push(resolve)
      this.proc.stdin.write(command + '\n')
    })
  }
}

/** The engine at `path`, or null if there's no program there. */
export function startEngine(path: string): Engine | null {
  return existsSync(path) ? new Engine(path) : null
}

/**
 * Several engine processes, so questions that don't depend on each other run at
 * the same time on different cores. Each question goes to the least busy one.
 */
export class EnginePool {
  private engines: Engine[]
  private load: number[]

  constructor(path: string, size: number) {
    this.engines = Array.from({ length: size }, () => new Engine(path))
    this.load = this.engines.map(() => 0)
  }

  get size(): number {
    return this.engines.length
  }

  async ask(command: string): Promise<string> {
    let k = 0
    for (let j = 1; j < this.engines.length; j++) {
      if (this.engines[j].running && (this.load[j] < this.load[k] || !this.engines[k].running)) k = j
    }
    this.load[k]++
    try {
      return await this.engines[k].ask(command)
    } finally {
      this.load[k]--
    }
  }
}

/** A pool at `path`, with one process per spare core, or null if there's no program there. */
export function startPool(path: string, size: number): EnginePool | null {
  return existsSync(path) ? new EnginePool(path, Math.max(1, size)) : null
}
