import { useEffect, useRef, useState } from 'react'
import { type Card, type Trump, SUITS, SUIT_NAME, SUIT_SYMBOL, cardId, sameCard } from './engine/cards'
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
} from './engine/game'
import { botCall, botGive, botPlay, botTrump } from './engine/bots'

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

export type Hot = {
  data?: { game?: Game }
  ready?: (start: (data: { game?: Game }) => void) => void
  snapshot?: (f: () => unknown) => void
}
export const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot

/**
 * The game server, if this page came from one: it holds the game, and its bots
 * ask the proved Rattle engine. Without one, the page plays on its own, with
 * rule-of-thumb bots.
 */
function useServer(onState: (g: Game) => void): ((a: Action) => void) | null {
  const [send, setSend] = useState<((a: Action) => void) | null>(null)
  const latest = useRef(onState)
  latest.current = onState
  useEffect(() => {
    if (!location.protocol.startsWith('http') || location.hostname.endsWith('claude.ai')) return
    let ws: WebSocket
    try {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
    } catch {
      return
    }
    ws.onopen = () => setSend(() => (a: Action) => ws.send(JSON.stringify(a)))
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data)
        if (m.type === 'state') latest.current(m.game)
      } catch {
        // Not a message from the game server.
      }
    }
    ws.onclose = () => setSend(null)
    return () => ws.close()
  }, [])
  return send
}

export default function App({ saved }: { saved?: Game }) {
  // A game in progress survives the page being republished.
  const [game, setGame] = useState<Game>(() => saved ?? newGame())
  const server = useServer(setGame)

  useEffect(() => {
    hot?.snapshot?.(() => ({ game }))
  }, [game])

  useEffect(() => {
    if (server) return
    const a = botAction(game)
    if (!a) return
    const id = setTimeout(() => setGame(apply(game, a)), game.phase === 'trickDone' ? TRICK_PAUSE : BOT_DELAY)
    return () => clearTimeout(id)
  }, [game, server])

  const act = (a: Action) => (server ? server(a) : setGame(apply(game, a)))

  return (
    <div className="app">
      <Scoreboard g={game} />
      <TableView g={game} />
      <Controls g={game} act={act} />
      <HandView g={game} act={act} />
      <Log g={game} />
      <p className="mode">{server ? 'Bots: the proved Rattle engine' : 'Bots: offline rules of thumb'}</p>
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

function Controls({ g, act }: { g: Game; act: (a: Action) => void }) {
  const yours = g.turn === 0
  if (g.phase === 'bidding' && yours) {
    const stuck = g.dealer === 0 && g.high === null
    return (
      <section className="controls">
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
      <section className="controls">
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
    <section className="controls quiet">
      <p>{waiting}</p>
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
