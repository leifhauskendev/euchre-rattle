import { useEffect, useState } from 'react'
import { saveGame, savedGame } from '../saved.ts'
import { CardFace, Log, Scoreboard, Sums, TableView } from '../table.tsx'
import { type Card, type Trump, SUITS, SUIT_NAME, SUIT_SYMBOL, cardId, sameCard } from './engine/cards.ts'
import {
  type Action,
  type Game,
  type Seat,
  RULES,
  SEAT_NAME,
  allowedCalls,
  apply,
  bidName,
  legalCards,
  newGame,
  partnerOf,
  teamOf,
} from './engine/game.ts'
import { botCall, botGive, botPlay, botTrump } from './engine/bots.ts'
import { sendToServer, useServerGame } from './server.ts'

const BOT_DELAY = 650
const TRICK_PAUSE = 1300

/** What the browser's own bots do next, if it isn't your move. */
function botAction(g: Game): Action | null {
  switch (g.phase) {
    case 'bidding':
      return g.turn === 0 ? null : { type: 'call', call: botCall(g) }
    case 'trump':
      return g.turn === 0 ? null : { type: 'trump', trump: botTrump(g) }
    case 'exchange':
      return g.turn === 0 ? null : { type: 'give', card: botGive(g) }
    case 'play':
      return g.turn === 0 ? null : { type: 'play', card: botPlay(g) }
    case 'trickDone':
      return { type: 'collect' }
    default:
      return null
  }
}

export default function Pfeffer() {
  const [local, setLocal] = useState<Game>(() => savedGame<Game>('pfeffer') ?? newGame())
  // The server's game is played instead of this page's own, never mixed with it.
  const remote = useServerGame()
  const game = remote ?? local

  useEffect(() => saveGame('pfeffer', local), [local])

  useEffect(() => {
    if (remote) return
    const a = botAction(local)
    if (!a) return
    const id = setTimeout(() => setLocal(apply(local, a)), local.phase === 'trickDone' ? TRICK_PAUSE : BOT_DELAY)
    return () => clearTimeout(id)
  }, [local, remote])

  const act = (a: Action) => (remote ? sendToServer(a) : setLocal(apply(local, a)))

  return (
    <>
      <Contract g={game} />
      <Seats g={game} />
      <Controls g={game} act={act} />
      <HandView g={game} act={act} />
      <Log log={game.log} />
      <p className="mode">{remote ? 'Bots: the proved Rattle engine' : 'Bots: offline rules of thumb'}</p>
    </>
  )
}

const Face = ({ card }: { card: Card }) => (
  <CardFace rank={card.rank} suit={SUIT_SYMBOL[card.suit]} red={card.suit === 'D' || card.suit === 'H'} label={`${card.rank} of ${SUIT_NAME[card.suit]}`} />
)

function Contract({ g }: { g: Game }) {
  return (
    <Scoreboard scores={g.scores}>
      {g.high && g.phase !== 'bidding' ? (
        <>
          <span>
            {SEAT_NAME[g.high.seat]} bid <b>{bidName(g.high.bid)}</b>
          </span>
          {g.phase !== 'trump' && (
            <span>
              Trump: <b>{g.trump ? `${SUIT_SYMBOL[g.trump]} ${SUIT_NAME[g.trump]}` : 'No-trump'}</b>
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
      cards: g.hands[s].length,
      call: c ? (c === 'pass' ? 'Pass' : `Bid ${bidName(c)}`) : '',
      dealer: g.dealer === s,
      onTurn: g.turn === s && ['bidding', 'trump', 'exchange', 'play'].includes(g.phase),
      out: g.sittingOut === s,
    }
  })
  const trick = seats.map((_, s) => {
    const p = g.trick.find((x) => x.seat === s)
    return p ? <Face card={p.card} /> : null
  })
  return <TableView seats={seats} trick={trick} winner={g.phase === 'trickDone' ? g.lastTrick!.winner : null} />
}

function Controls({ g, act }: { g: Game; act: (a: Action) => void }) {
  const yours = g.turn === 0
  if (g.phase === 'bidding' && yours) {
    const stuck = g.dealer === 0 && g.high === null
    return (
      <section className="controls" aria-live="polite">
        <p>{stuck ? "Everyone passed, so you're stuck: bid at least 4." : 'Your bid:'}</p>
        <div className="buttons">
          {allowedCalls(g).map((c) => (
            <button key={String(c)} className={c === 'pass' ? 'secondary' : ''} onClick={() => act({ type: 'call', call: c })}>
              {c === 'pass' ? 'Pass' : c === 'pfeffer' ? 'Pfeffer' : c}
            </button>
          ))}
        </div>
      </section>
    )
  }
  if (g.phase === 'trump' && yours) {
    const options: Trump[] = [...SUITS, null]
    return (
      <section className="controls" aria-live="polite">
        <p>You won the bid. Name trump:</p>
        <div className="buttons">
          {options.map((t) => (
            <button key={String(t)} className={t === 'D' || t === 'H' ? 'red' : ''} onClick={() => act({ type: 'trump', trump: t })}>
              {t ? `${SUIT_SYMBOL[t]} ${SUIT_NAME[t]}` : 'No-trump'}
            </button>
          ))}
        </div>
      </section>
    )
  }
  if (g.phase === 'exchange' && yours) {
    return (
      <section className="controls" aria-live="polite">
        <p>Pfeffer! Tap a card to pass to Partner. They'll send back their best card and sit out.</p>
      </section>
    )
  }
  if (g.phase === 'play' && yours) {
    return (
      <section className="controls" aria-live="polite">
        <p className="muted">{g.trick.length === 0 ? 'Your lead.' : 'Your play.'}</p>
      </section>
    )
  }
  if (g.phase === 'handDone' || g.phase === 'gameOver') {
    const r = g.result!
    const bidTeam = teamOf(r.bidder)
    return (
      <section className="controls" aria-live="polite">
        <p>
          <b>{r.made ? 'Made it.' : 'Set!'}</b> {SEAT_NAME[r.bidder]} bid {bidName(r.bid)}, and {bidTeam === 0 ? 'your side' : 'their side'} took{' '}
          {r.tricks[bidTeam]}.
        </p>
        <Sums before={[g.scores[0] - r.points[0], g.scores[1] - r.points[1]]} points={r.points} after={g.scores} />
        {g.phase === 'gameOver' ? (
          <>
            <p className="final">{g.winner === 0 ? 'Your side wins the game!' : 'Their side wins the game.'}</p>
            <button onClick={() => act({ type: 'new' })}>New game</button>
          </>
        ) : (
          <button onClick={() => act({ type: 'next' })}>Next hand</button>
        )}
      </section>
    )
  }
  const waiting =
    g.phase === 'bidding'
      ? `${SEAT_NAME[g.turn]} is bidding…`
      : g.phase === 'trump'
        ? `${SEAT_NAME[g.turn]} is naming trump…`
        : g.phase === 'exchange'
          ? `${SEAT_NAME[g.turn]} is swapping a card with ${SEAT_NAME[partnerOf(g.turn)]}…`
          : g.phase === 'trickDone'
            ? `${SEAT_NAME[g.lastTrick!.winner]} take${g.lastTrick!.winner === 0 ? '' : 's'} the trick.`
            : g.sittingOut === 0
              ? `You sit out while Partner plays pfeffer.`
              : `${SEAT_NAME[g.turn]} is thinking…`
  return (
    <section className="controls" aria-live="polite">
      <p className="muted">{waiting}</p>
    </section>
  )
}

function HandView({ g, act }: { g: Game; act: (a: Action) => void }) {
  const hand = g.hands[0]
  const playing = g.phase === 'play' && g.turn === 0
  const giving = g.phase === 'exchange' && g.turn === 0
  const legal = playing ? legalCards(g) : []
  const usable = (c: Card) => giving || legal.some((l) => sameCard(l, c))
  return (
    <section className={`hand ${g.sittingOut === 0 ? 'out' : ''}`} aria-label="Your hand">
      {hand.map((c) => (
        <button
          key={cardId(c)}
          className={`hand-card ${playing || giving ? (usable(c) ? 'playable' : 'blocked') : ''}`}
          disabled={!usable(c)}
          onClick={() => act(giving ? { type: 'give', card: c } : { type: 'play', card: c })}
        >
          <Face card={c} />
        </button>
      ))}
    </section>
  )
}
