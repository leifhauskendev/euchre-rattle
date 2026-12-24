import { useEffect, useRef, useState } from 'react'
import { type Card, type Suit, type Trump, JOKER, NO_TRUMP, RANKS, SUIT_NAME, SUIT_SYMBOL, cardName, isRed, rankOf } from './engine/cards.ts'
import {
  type Action,
  type Game,
  type Seat,
  DENOMS,
  LEVELS,
  NULLO,
  RULES,
  SEAT_NAME,
  allowedBids,
  apply,
  bidName,
  bidOf,
  legalCards,
  mustName,
  nameable,
  newGame,
  teamOf,
  trumpOf,
  withRecord,
} from './engine/game.ts'
import { solverAction } from './engine/bots.ts'
import { type Pool, startPool } from './engine/pool.ts'
import { rulesAction } from './engine/rules-bot.ts'
import { Recorder } from './record.ts'

const BOT_DELAY = 600
const TRICK_PAUSE = 1400
const SAVE = 'five-hundred-game-1'

type Hot = {
  data?: { game?: Game }
  ready?: (start: (data: { game?: Game }) => void) => void
  snapshot?: (f: () => unknown) => void
}
export const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot

/** The game left on this device, if there is one. */
function stored(): Game | null {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE) ?? 'null')
    return g && Array.isArray(g.hands) && Array.isArray(g.taken) ? g : null
  } catch {
    return null
  }
}

/** Whether the computer moves next: a bot's turn, or a trick to clear. */
const automatic = (g: Game) => g.phase === 'trickDone' || (g.turn !== 0 && ['bidding', 'discard', 'play'].includes(g.phase))

async function botAction(g: Game, pool: Pool | null): Promise<Action> {
  if (!pool || g.phase === 'trickDone') return rulesAction(g)
  try {
    return await solverAction(g, {
      solve: pool.solve,
      play: { min: 12, max: 80, ms: 900 },
      bid: { min: 24, max: 96, ms: 1500 },
      batch: pool.threads * 2,
      rand: Math.random,
      passValue: -20,
      edge: 10,
      partnerEdge: 150,
    })
  } catch {
    return rulesAction(g)
  }
}

export default function App({ saved }: { saved?: Game }) {
  const [game, setGame] = useState<Game>(() => withRecord(saved ?? stored() ?? newGame()))
  // undefined while the solver is starting, null if it can't run here.
  const [pool, setPool] = useState<Pool | null | undefined>(undefined)

  const [saving, setSaving] = useState(false)
  const recorder = useRef<Recorder | null>(null)

  useEffect(() => {
    if (pool === undefined) return
    recorder.current ??= new Recorder(setSaving)
    recorder.current.save(game, pool ? 'solver' : 'rules')
  }, [game, pool])

  useEffect(() => {
    let live = true
    startPool().then((p) => live && setPool(p))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    hot?.snapshot?.(() => ({ game }))
    try {
      localStorage.setItem(SAVE, JSON.stringify(game))
    } catch {
      // Nothing is kept between visits here.
    }
  }, [game])

  const turnKey = `${game.record.game}-${game.record.hand}-${game.record.moves.length}-${game.phase}`
  useEffect(() => {
    if (!automatic(game) || pool === undefined) return
    let live = true
    const pause = new Promise((done) => setTimeout(done, game.phase === 'trickDone' ? TRICK_PAUSE : BOT_DELAY))
    Promise.all([botAction(game, pool), pause]).then(([a]) => live && setGame((g) => apply(g, a)))
    return () => {
      live = false
    }
    // Not on every change: flagging a move doesn't restart a bot's thinking.
  }, [turnKey, pool])

  const act = (a: Action) => setGame(apply(game, a))

  return (
    <div className="app">
      <Scoreboard g={game} />
      <TableView g={game} />
      <Yours key={turnKey} g={game} act={act} />
      <Log g={game} />
      {saving && (
        <div className="record">
          <span>Hand {game.record.hand} is saved for Claude to review.</span>
          <button className="secondary" disabled={game.record.moves.length === 0} onClick={() => act({ type: 'flag' })}>
            {game.record.flags.includes(game.record.moves.length) ? 'Flagged' : 'Flag last move'}
          </button>
        </div>
      )}
      <p className="mode">
        {pool === undefined ? 'Starting the bots…' : pool ? 'Bots: solver, playing for points' : "Bots: rules of thumb (the solver couldn't start here)"}
      </p>
    </div>
  )
}

function CardFace({ card }: { card: Card }) {
  if (card === JOKER) {
    return (
      <span className="card joker" role="img" aria-label="joker">
        <span className="rank">Joker</span>
        <span className="suit">★</span>
      </span>
    )
  }
  return (
    <span className={`card ${isRed(card) ? 'red' : ''}`} role="img" aria-label={cardName(card)}>
      <span className="rank">{RANKS[rankOf(card)]}</span>
      <span className="suit">{SUIT_SYMBOL[Math.floor(card / 11)]}</span>
    </span>
  )
}

const trumpLabel = (t: Trump) => (t === NO_TRUMP ? 'No-trump' : `${SUIT_SYMBOL[t]} ${SUIT_NAME[t]}`)

function Scoreboard({ g }: { g: Game }) {
  const settled = g.high && g.phase !== 'bidding'
  return (
    <header className="scoreboard">
      <div className="team">
        <span className="label">Us</span>
        <span className="score">{g.scores[0]}</span>
      </div>
      <div className="contract">
        {settled ? (
          <>
            <span>
              {SEAT_NAME[g.high!.seat]} bid <b>{bidName(g.high!.bid)}</b> for {g.high!.bid.value}
            </span>
            {trumpOf(g) !== NO_TRUMP && (
              <span>
                Trump: <b>{trumpLabel(trumpOf(g))}</b>
              </span>
            )}
            <span className="muted">
              Tricks {g.tricks[0]}–{g.tricks[1]}
            </span>
          </>
        ) : (
          <span>Playing to {RULES.target}</span>
        )}
      </div>
      <div className="team">
        <span className="label">Them</span>
        <span className="score">{g.scores[1]}</span>
      </div>
    </header>
  )
}

function SeatView({ g, seat }: { g: Game; seat: Seat }) {
  const c = g.calls[seat]
  const out = g.out === seat
  const onTurn = g.turn === seat && ['bidding', 'discard', 'play'].includes(g.phase)
  const count = g.phase === 'discard' && g.turn === seat ? 10 : g.hands[seat].length
  return (
    <div className={`seat seat-${seat} ${onTurn ? 'on-turn' : ''} ${out ? 'out' : ''}`}>
      <span className="name">
        {SEAT_NAME[seat]}
        {g.dealer === seat && (
          <span className="chip" title="Dealer">
            D
          </span>
        )}
      </span>
      {seat !== 0 && (
        <span className="backs" role="img" aria-label={`${count} cards`}>
          {Array.from({ length: count }, (_, k) => (
            <span key={k} className="back" />
          ))}
        </span>
      )}
      <span className="call">{out ? 'Sits out' : c ? (c === 'pass' ? 'Pass' : `Bid ${bidName(c)}`) : '\u00a0'}</span>
    </div>
  )
}

function TableView({ g }: { g: Game }) {
  const winner = g.phase === 'trickDone' ? g.lastWinner : null
  const jokerLed = g.trick.length > 0 && g.trick[0].card === JOKER && trumpOf(g) === NO_TRUMP
  return (
    <main className={`table ${g.phase === 'bidding' || g.phase === 'discard' ? 'before-play' : ''}`}>
      <SeatView g={g} seat={2} />
      <SeatView g={g} seat={1} />
      <div className="center">
        {([2, 1, 3, 0] as Seat[]).map((s) => {
          const p = g.trick.find((x) => x.seat === s)
          return (
            <div key={s} className={`slot slot-${s} ${winner === s ? 'won' : ''}`}>
              {p && <CardFace card={p.card} />}
            </div>
          )
        })}
        {jokerLed && g.led !== null && (
          <span className="named">
            Follow <b>{SUIT_SYMBOL[g.led]}</b>
          </span>
        )}
      </div>
      <SeatView g={g} seat={3} />
      <SeatView g={g} seat={0} />
    </main>
  )
}

/** Your controls and hand. It starts afresh at every turn. */
function Yours({ g, act }: { g: Game; act: (a: Action) => void }) {
  const [chosen, setChosen] = useState<Card[]>([])
  const [naming, setNaming] = useState(false)
  const yours = g.turn === 0
  const discarding = g.phase === 'discard' && yours
  const playing = g.phase === 'play' && yours
  const legal = legalCards(g)

  const tap = (c: Card) => {
    if (discarding) setChosen(chosen.includes(c) ? chosen.filter((x) => x !== c) : chosen.length < 5 ? [...chosen, c] : chosen)
    else if (mustName(g, c)) setNaming(!naming)
    else act({ type: 'play', card: c })
  }

  return (
    <>
      <section className="controls" aria-live="polite">
        {discarding ? (
          <>
            <p>The kitty's five cards are marked. Choose five to put back.</p>
            <button disabled={chosen.length !== 5} onClick={() => act({ type: 'discard', cards: chosen })}>
              {chosen.length === 5 ? 'Put them back' : `${chosen.length} of 5 chosen`}
            </button>
          </>
        ) : naming ? (
          <>
            <p>Which suit must the others follow?</p>
            <div className="buttons">
              {nameable(g).map((s: Suit) => (
                <button key={s} className={s === 1 || s === 2 ? 'red' : ''} onClick={() => act({ type: 'play', card: JOKER, named: s })}>
                  {SUIT_SYMBOL[s]} {SUIT_NAME[s]}
                </button>
              ))}
            </div>
          </>
        ) : g.phase === 'bidding' && yours ? (
          <Bidding g={g} act={act} />
        ) : g.phase === 'handDone' || g.phase === 'gameOver' ? (
          <Result g={g} act={act} />
        ) : (
          <p className="muted">{waiting(g)}</p>
        )}
      </section>
      <section className={`hand ${g.out === 0 ? 'out' : ''}`} aria-label="Your hand">
        {g.hands[0].map((c) => {
          const usable = discarding || (playing && legal.includes(c))
          const picked = chosen.includes(c) || (naming && c === JOKER)
          return (
            <button
              key={c}
              className={`hand-card ${usable ? 'playable' : playing ? 'blocked' : ''} ${picked ? 'picked' : ''} ${discarding && g.taken.includes(c) ? 'new' : ''}`}
              disabled={!usable}
              aria-pressed={discarding ? picked : undefined}
              onClick={() => tap(c)}
            >
              <CardFace card={c} />
            </button>
          )
        })}
      </section>
    </>
  )
}

function Bidding({ g, act }: { g: Game; act: (a: Action) => void }) {
  const open = allowedBids(g)
  const can = (value: number) => open.some((b) => b.value === value)
  return (
    <>
      <p>{g.high ? `Your one bid. Beat ${bidName(g.high.bid)}, or pass.` : 'Your one bid.'}</p>
      <div className="grid">
        {LEVELS.flatMap((l) =>
          DENOMS.map((t) => {
            const b = bidOf(l, t)
            return (
              <button
                key={b.value}
                className={t === 1 || t === 2 ? 'red' : ''}
                disabled={!can(b.value)}
                aria-label={`${bidName(b)}, ${b.value} points`}
                onClick={() => act({ type: 'call', call: b })}
              >
                {l}
                {t === NO_TRUMP ? ' NT' : SUIT_SYMBOL[t]}
                <small>{b.value}</small>
              </button>
            )
          }),
        )}
      </div>
      <div className="buttons">
        <button disabled={!can(NULLO.value)} onClick={() => act({ type: 'call', call: NULLO })}>
          Nullo <small>{NULLO.value}</small>
        </button>
        <button className="secondary" onClick={() => act({ type: 'call', call: 'pass' })}>
          Pass
        </button>
      </div>
    </>
  )
}

function Result({ g, act }: { g: Game; act: (a: Action) => void }) {
  const r = g.result!
  const team = teamOf(r.bidder)
  const plain = (n: number) => String(n).replace('-', '−')
  const signed = (n: number) => (n < 0 ? `− ${-n}` : `+ ${n}`)
  const swept = r.made && !r.bid.nullo && r.tricks[team] === 10
  return (
    <>
      <p>
        <b>{r.made ? 'Made it.' : 'Set!'}</b> {SEAT_NAME[r.bidder]} bid {bidName(r.bid)}, and {team === 0 ? 'your side' : 'their side'} took {r.tricks[team]}.
        {swept && ` A sweep, for ${RULES.sweep} extra.`}
      </p>
      <table className="sums">
        <tbody>
          {(['Us', 'Them'] as const).map((side, k) => (
            <tr key={side}>
              <th scope="row">{side}</th>
              <td>{plain(g.record.scores[k])}</td>
              <td>{signed(r.points[k])}</td>
              <td>
                = <b>{plain(g.scores[k])}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {g.phase === 'gameOver' && <p className="final">{g.winner === 0 ? 'Your side wins the game!' : 'Their side wins the game.'}</p>}
      <button onClick={() => act({ type: g.phase === 'gameOver' ? 'new' : 'next' })}>{g.phase === 'gameOver' ? 'New game' : 'Next hand'}</button>
    </>
  )
}

function waiting(g: Game): string {
  const who = SEAT_NAME[g.turn]
  if (g.phase === 'trickDone') return `${who} take${g.turn === 0 ? '' : 's'} the trick.`
  if (g.turn === 0) return g.trick.length === 0 ? 'Your lead.' : 'Your play.'
  if (g.phase === 'bidding') return `${who} is bidding…`
  if (g.phase === 'discard') return `${who} is putting five cards back…`
  return g.out === 0 ? `You sit out. ${who} is thinking…` : `${who} is thinking…`
}

function Log({ g }: { g: Game }) {
  const lines = g.log.slice(-5)
  return (
    <footer className="log">
      {lines.map((l, k) => (
        <p key={g.log.length - lines.length + k}>{l}</p>
      ))}
    </footer>
  )
}
