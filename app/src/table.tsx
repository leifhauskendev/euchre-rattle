// The parts of the table both games use. They know nothing about the rules.

import type { ReactNode } from 'react'

export function CardFace({ rank, suit, red, joker, label }: { rank: string; suit: string; red?: boolean; joker?: boolean; label: string }) {
  return (
    <span className={`card ${red ? 'red' : ''} ${joker ? 'joker' : ''}`} role="img" aria-label={label}>
      <span className="rank">{rank}</span>
      <span className="suit">{suit}</span>
    </span>
  )
}

/** Both scores, with the contract or anything else between them. */
export function Scoreboard({ scores, children }: { scores: [number, number]; children: ReactNode }) {
  return (
    <header className="scoreboard">
      <div className="team">
        <span className="label">Us</span>
        <span className="score">{scores[0]}</span>
      </div>
      <div className="contract">{children}</div>
      <div className="team">
        <span className="label">Them</span>
        <span className="score">{scores[1]}</span>
      </div>
    </header>
  )
}

export type SeatInfo = { name: string; cards: number; call: string; dealer: boolean; onTurn: boolean; out: boolean }

function SeatView({ seat, info }: { seat: number; info: SeatInfo }) {
  return (
    <div className={`seat seat-${seat} ${info.onTurn ? 'on-turn' : ''} ${info.out ? 'out' : ''}`}>
      <span className="name">
        {info.name}
        {info.dealer && (
          <span className="chip" title="Dealer">
            D
          </span>
        )}
      </span>
      {seat !== 0 && (
        <span className="backs" role="img" aria-label={`${info.cards} cards`}>
          {Array.from({ length: info.cards }, (_, k) => (
            <span key={k} className="back" />
          ))}
        </span>
      )}
      <span className="call">{info.out ? 'Sits out' : info.call || '\u00a0'}</span>
    </div>
  )
}

/** The four seats round the trick. `trick` and `seats` go by seat, 0 being you. */
export function TableView({
  seats,
  trick,
  winner,
  tight,
  children,
}: {
  seats: SeatInfo[]
  trick: (ReactNode | null)[]
  winner: number | null
  /** Hides the empty trick area on a phone, where the bids need the room. */
  tight?: boolean
  children?: ReactNode
}) {
  return (
    <main className={`table ${tight ? 'tight' : ''}`}>
      <SeatView seat={2} info={seats[2]} />
      <SeatView seat={1} info={seats[1]} />
      <div className="center">
        {[2, 1, 3, 0].map((s) => (
          <div key={s} className={`slot slot-${s} ${winner === s ? 'won' : ''}`}>
            {trick[s]}
          </div>
        ))}
        {children}
      </div>
      <SeatView seat={3} info={seats[3]} />
      <SeatView seat={0} info={seats[0]} />
    </main>
  )
}

/** What each side had, scored this hand and has now. */
export function Sums({ before, points, after }: Record<'before' | 'points' | 'after', [number, number]>) {
  const plain = (n: number) => String(n).replace('-', '−')
  const signed = (n: number) => (n < 0 ? `− ${-n}` : `+ ${n}`)
  return (
    <table className="sums">
      <tbody>
        {['Us', 'Them'].map((side, k) => (
          <tr key={side}>
            <th scope="row">{side}</th>
            <td>{plain(before[k])}</td>
            <td>{signed(points[k])}</td>
            <td>
              = <b>{plain(after[k])}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Log({ log }: { log: string[] }) {
  const lines = log.slice(-5)
  return (
    <footer className="log">
      {lines.map((l, k) => (
        <p key={log.length - lines.length + k}>{l}</p>
      ))}
    </footer>
  )
}
