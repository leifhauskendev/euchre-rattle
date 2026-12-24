import { useEffect, useState } from 'react'
import FiveHundred from './five-hundred/FiveHundred.tsx'
import { RULES as FIVE_HUNDRED } from './five-hundred/engine/game.ts'
import Pfeffer from './pfeffer/Pfeffer.tsx'
import { RULES as PFEFFER } from './pfeffer/engine/game.ts'
import { useServerGame } from './pfeffer/server.ts'
import { type GameId, hot, read, savedGame, snapshot, write } from './saved.ts'

/** To add a game, add it here and to `GameId`. */
const GAMES: Record<GameId, { name: string; about: string; Table: () => React.JSX.Element }> = {
  pfeffer: {
    name: 'Pfeffer',
    about: `Six cards each, nines and up. Bid 4, 5, 6 or pfeffer, and play to ${PFEFFER.target}.`,
    Table: Pfeffer,
  },
  'five-hundred': {
    name: 'Five Hundred',
    about: `Ten cards each, with a joker and a kitty. Bid 6 to 10 tricks or nullo, and play to ${FIVE_HUNDRED.target}.`,
    Table: FiveHundred,
  },
}
const IDS = Object.keys(GAMES) as GameId[]

export default function App() {
  // It opens on the game you had open last.
  const [playing, setPlaying] = useState<GameId | null>(() => {
    const id = read('playing') as GameId | null
    return id && IDS.includes(id) ? id : null
  })

  useEffect(() => hot?.snapshot?.(snapshot), [])
  useEffect(() => {
    write('playing', playing)
    window.scrollTo(0, 0)
  }, [playing])

  if (!playing) return <Picker pick={setPlaying} />
  const { name, Table } = GAMES[playing]
  return (
    <div className={`app ${playing}`}>
      <nav className="bar">
        <button className="link" onClick={() => setPlaying(null)}>
          ‹ Games
        </button>
        <h1>{name}</h1>
      </nav>
      <Table />
    </div>
  )
}

function Picker({ pick }: { pick: (id: GameId) => void }) {
  const server = useServerGame()
  return (
    <div className="app picker">
      <h1>Pick a game</h1>
      {IDS.map((id) => {
        const g = id === 'pfeffer' && server ? server : savedGame(id)
        const going = g && (g as { phase?: string }).phase !== 'gameOver'
        return (
          <button key={id} className="game" onClick={() => pick(id)}>
            <span className="game-name">{GAMES[id].name}</span>
            <span>{GAMES[id].about}</span>
            <span className="game-state">{going ? `Carry on: us ${g.scores[0]}, them ${g.scores[1]}`.replaceAll('-', '−') : 'New game'}</span>
          </button>
        )
      })}
    </div>
  )
}
