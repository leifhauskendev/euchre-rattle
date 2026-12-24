import { useEffect, useRef, useState } from 'react'
import { saveGame, savedGame } from '../saved.ts'
import { CardFace, Log, Scoreboard, Sums, TableView } from '../table.tsx'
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

/** Started once, and kept if you leave for another game and come back. */
let threads: Promise<Pool | null> | undefined

export default function FiveHundred() {
  const [game, setGame] = useState<Game>(() => withRecord(savedGame<Game>('five-hundred') ?? newGame()))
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
    threads ??= startPool()
    threads.then((p) => live && setPool(p))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => saveGame('five-hundred', game), [game])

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
    <>
      <Contract g={game} />
      <Seats g={game} />
      <Yours key={turnKey} g={game} act={act} />
      <Log log={game.log} />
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
    </>
  )
}

const Face = ({ card }: { card: Card }) =>
  card === JOKER ? (
    <CardFace rank="Joker" suit="★" joker label="joker" />
  ) : (
    <CardFace rank={RANKS[rankOf(card)]} suit={SUIT_SYMBOL[Math.floor(card / 11)]} red={isRed(card)} label={cardName(card)} />
  )

const trumpLabel = (t: Trump) => (t === NO_TRUMP ? 'No-trump' : `${SUIT_SYMBOL[t]} ${SUIT_NAME[t]}`)

function Contract({ g }: { g: Game }) {
  return (
    <Scoreboard scores={g.scores}>
      {g.high && g.phase !== 'bidding' ? (
        <>
          <span>
            {SEAT_NAME[g.high.seat]} bid <b>{bidName(g.high.bid)}</b> for {g.high.bid.value}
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
    </Scoreboard>
  )
}

function Seats({ g }: { g: Game }) {
  const seats = ([0, 1, 2, 3] as Seat[]).map((s) => {
    const c = g.calls[s]
    return {
      name: SEAT_NAME[s],
      cards: g.phase === 'discard' && g.turn === s ? 10 : g.hands[s].length,
      call: c ? (c === 'pass' ? 'Pass' : `Bid ${bidName(c)}`) : '',
      dealer: g.dealer === s,
      onTurn: g.turn === s && ['bidding', 'discard', 'play'].includes(g.phase),
      out: g.out === s,
    }
  })
  const trick = seats.map((_, s) => {
    const p = g.trick.find((x) => x.seat === s)
    return p ? <Face card={p.card} /> : null
  })
  const jokerLed = g.trick.length > 0 && g.trick[0].card === JOKER && trumpOf(g) === NO_TRUMP
  return (
    <TableView seats={seats} trick={trick} winner={g.phase === 'trickDone' ? g.lastWinner : null} tight={g.phase === 'bidding' || g.phase === 'discard'}>
      {jokerLed && g.led !== null && (
        <span className="named">
          Follow <b>{SUIT_SYMBOL[g.led]}</b>
        </span>
      )}
    </TableView>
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
              <Face card={c} />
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
        {LEVELS.filter((l) => DENOMS.some((t) => can(bidOf(l, t).value))).flatMap((l) =>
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
  const swept = r.made && !r.bid.nullo && r.tricks[team] === 10
  return (
    <>
      <p>
        <b>{r.made ? 'Made it.' : 'Set!'}</b> {SEAT_NAME[r.bidder]} bid {bidName(r.bid)}, and {team === 0 ? 'your side' : 'their side'} took {r.tricks[team]}.
        {swept && ` A sweep, for ${RULES.sweep} extra.`}
      </p>
      <Sums before={g.record.scores} points={r.points} after={g.scores} />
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
