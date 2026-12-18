import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { myTournaments } from '../lib/api'
import type { Tournament } from '../lib/types'
import { StageBadge } from '../components/StageBadge'

export function HomePage() {
  const { session, ready } = useAuth()
  const [list, setList] = useState<Tournament[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!session) return
    myTournaments(session.user.id).then(setList, (e: Error) => setError(e.message))
  }, [session])

  if (!ready) return null

  if (!session) {
    return (
      <section className="hero">
        <h1>Settle it on the pitch.</h1>
        <p className="lead">Run your FC league night: 1v1 or rotating 2v2, a live table, and a knockout to finish.</p>
        <ul className="features">
          <li>
            <strong>Rotating 2v2</strong>
            <span>New random teammates every round. The table ranks players, not partners.</span>
          </li>
          <li>
            <strong>Live table</strong>
            <span>Points, goals and goal difference update for everyone as soon as a result is in.</span>
          </li>
          <li>
            <strong>Knockout finish</strong>
            <span>When the league ends, send the top players into a bracket — or call it there.</span>
          </li>
        </ul>
        <Link className="button" to="/login">
          Get started
        </Link>
      </section>
    )
  }

  return (
    <section>
      <div className="row between">
        <h1>Your tournaments</h1>
        <Link className="button" to="/new">
          New tournament
        </Link>
      </div>
      {error && <p className="error">{error}</p>}
      {list === null && !error && <p className="muted">Loading…</p>}
      {list?.length === 0 && <p className="muted">No tournaments yet. Create one, or open an invite link from a friend.</p>}
      <div className="list">
        {list?.map((t) => (
          <Link key={t.id} to={`/t/${t.id}`} className="card link-card">
            <div>
              <strong>{t.name}</strong>
              <div className="muted small">{t.format === '1v1' ? '1v1 league' : 'Rotating 2v2 league'}</div>
            </div>
            <StageBadge stage={t.stage} />
          </Link>
        ))}
      </div>
    </section>
  )
}
