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
