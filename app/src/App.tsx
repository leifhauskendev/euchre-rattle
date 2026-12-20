import { useEffect, useState } from 'react'
import { type Card, type Trump, SUITS, SUIT_NAME, SUIT_SYMBOL, cardId, sameCard } from './engine/cards'
import {
  type Game,
  type Seat,
  RULES,
  SEAT_NAME,
  allowedCalls,
  bidName,
  call,
  chooseTrump,
  collect,
  exchange,
  legalCards,
  newGame,
  nextHand,
  partnerOf,
  play,
  teamOf,
} from './engine/game'
import { botCall, botGive, botPlay, botTrump } from './engine/bots'

const BOT_DELAY = 650
const TRICK_PAUSE = 1300

/** What the computer does next, if it isn't your move. */
function botStep(g: Game): Game | null {
  switch (g.phase) {
    case 'bidding':
      return g.turn === 0 ? null : call(g, botCall(g))
    case 'trump':
      return g.turn === 0 ? null : chooseTrump(g, botTrump(g))
    case 'exchange':
      return g.turn === 0 ? null : exchange(g, botGive(g))
    case 'play':
      return g.turn === 0 ? null : play(g, botPlay(g))
    case 'trickDone':
      return collect(g)
    default:
      return null
  }
}

export type Hot = {
  data?: { game?: Game }
  ready?: (start: (data: { game?: Game }) => void) => void
  snapshot?: (f: () => unknown) => void
}
export const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot

export default function App({ saved }: { saved?: Game }) {
  // A game in progress survives the page being republished.
  const [game, setGame] = useState<Game>(() => saved ?? newGame())

  useEffect(() => {
    hot?.snapshot?.(() => ({ game }))
  }, [game])

  useEffect(() => {
    const step = botStep(game)
    if (!step) return
    const id = setTimeout(() => setGame(step), game.phase === 'trickDone' ? TRICK_PAUSE : BOT_DELAY)
    return () => clearTimeout(id)
  }, [game])

  return (
    <div className="app">
      <Scoreboard g={game} />
      <TableView g={game} />
      <Controls g={game} set={setGame} />
      <HandView g={game} set={setGame} />
      <Log g={game} />
    </div>
  )
}

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  const red = card.suit === 'D' || card.suit === 'H'
  return (
    <span className={`card ${red ? 'red' : ''} ${small ? 'small' : ''}`} aria-label={`${card.rank} of ${SUIT_NAME[card.suit]}`}>
      <span className="rank">{card.rank}</span>
      <span className="suit">{SUIT_SYMBOL[card.suit]}</span>
    </span>
  )
}

function Scoreboard({ g }: { g: Game }) {
  const contract = g.high && g.phase !== 'bidding'
  return (
    <header className="scoreboard">
      <div className="team">
        <span className="label">Us</span>
        <span className="score">{g.scores[0]}</span>
      </div>
      <div className="contract">
        {contract ? (
          <>
            <span>
              {SEAT_NAME[g.high!.seat]} bid <b>{bidName(g.high!.bid)}</b>
            </span>
            {g.phase !== 'trump' && (
              <span>
                Trump: <b>{g.trump ? `${SUIT_SYMBOL[g.trump]} ${SUIT_NAME[g.trump]}` : 'No-trump'}</b>
              </span>
            )}
            <span className="tricks">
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
  const out = g.sittingOut === seat
  const onTurn = g.turn === seat && ['bidding', 'trump', 'exchange', 'play'].includes(g.phase)
  return (
    <div className={`seat seat-${seat} ${onTurn ? 'on-turn' : ''} ${out ? 'out' : ''}`}>
      <span className="name">
        {SEAT_NAME[seat]}
        {g.dealer === seat && <span className="chip">D</span>}
      </span>
      {seat !== 0 && (
        <span className="backs" aria-label={`${g.hands[seat].length} cards`}>
          {g.hands[seat].map((_, i) => (
            <span key={i} className="back" />
          ))}
        </span>
      )}
      <span className="call">{out ? 'Sits out' : c ? (c === 'pass' ? 'Pass' : `Bid ${bidName(c)}`) : '\u00a0'}</span>
    </div>
  )
}

function TableView({ g }: { g: Game }) {
  const plays = g.trick
  const winner = g.phase === 'trickDone' ? g.lastTrick!.winner : null
  return (
    <main className="table">
      <SeatView g={g} seat={2} />
      <SeatView g={g} seat={1} />
      <div className="center">
        {([0, 1, 2, 3] as Seat[]).map((s) => {
          const p = plays.find((x) => x.seat === s)
          return (
            <div key={s} className={`slot slot-${s} ${winner === s ? 'won' : ''}`}>
              {p && <CardFace card={p.card} />}
            </div>
          )
        })}
      </div>
      <SeatView g={g} seat={3} />
      <SeatView g={g} seat={0} />
    </main>
  )
}

function Controls({ g, set }: { g: Game; set: (g: Game) => void }) {
  const yours = g.turn === 0
  if (g.phase === 'bidding' && yours) {
    const stuck = g.dealer === 0 && g.high === null
    return (
      <section className="controls">
        <p>{stuck ? "Everyone passed, so you're stuck: bid at least 4." : 'Your bid:'}</p>
        <div className="buttons">
          {allowedCalls(g).map((c) => (
            <button key={String(c)} className={c === 'pass' ? 'secondary' : ''} onClick={() => set(call(g, c))}>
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
      <section className="controls">
        <p>You won the bid. Name trump:</p>
        <div className="buttons">
          {options.map((t) => (
            <button key={String(t)} className={t === 'D' || t === 'H' ? 'red' : ''} onClick={() => set(chooseTrump(g, t))}>
              {t ? `${SUIT_SYMBOL[t]} ${SUIT_NAME[t]}` : 'No-trump'}
            </button>
          ))}
        </div>
      </section>
    )
  }
  if (g.phase === 'exchange' && yours) {
    return (
      <section className="controls">
        <p>Pfeffer! Tap a card to pass to Partner. They'll send back their best card and sit out.</p>
      </section>
    )
  }
  if (g.phase === 'play' && yours) {
    return (
      <section className="controls quiet">
        <p>{g.trick.length === 0 ? 'Your lead.' : 'Your play.'}</p>
      </section>
    )
  }
  if (g.phase === 'handDone' || g.phase === 'gameOver') {
    const r = g.result!
    const bidTeam = teamOf(r.bidder)
    const fmt = (n: number) => (n > 0 ? `+${n}` : String(n))
    return (
      <section className="controls result">
        <p>
          <b>{r.made ? 'Made it.' : 'Set!'}</b> {SEAT_NAME[r.bidder]} bid {bidName(r.bid)}, and {bidTeam === 0 ? 'your side' : 'their side'} took{' '}
          {r.tricks[bidTeam]}.
        </p>
        <p>
          Us {fmt(r.points[0])} · Them {fmt(r.points[1])}
        </p>
        {g.phase === 'gameOver' ? (
          <>
            <p className="final">{g.winner === 0 ? 'Your side wins the game!' : 'Their side wins the game.'}</p>
            <button onClick={() => set(newGame())}>New game</button>
          </>
        ) : (
          <button onClick={() => set(nextHand(g))}>Next hand</button>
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
    <section className="controls quiet">
      <p>{waiting}</p>
    </section>
  )
}

function HandView({ g, set }: { g: Game; set: (g: Game) => void }) {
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
          onClick={() => set(giving ? exchange(g, c) : play(g, c))}
        >
          <CardFace card={c} />
        </button>
      ))}
    </section>
  )
}

function Log({ g }: { g: Game }) {
  const lines = g.log.slice(-6)
  return (
    <footer className="log">
      {lines.map((l, i) => (
        <p key={g.log.length - lines.length + i}>{l}</p>
      ))}
    </footer>
  )
}
