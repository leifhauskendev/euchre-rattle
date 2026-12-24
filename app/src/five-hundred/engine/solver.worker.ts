import { type Position, loadSolver } from './solver.ts'

const solve = loadSolver()
postMessage('ready')
onmessage = (e: MessageEvent<{ id: number; batch: Position[] }>) => {
  postMessage({ id: e.data.id, answers: e.data.batch.map(solve) })
}
