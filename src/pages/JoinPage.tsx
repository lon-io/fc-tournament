import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { joinTournament } from '../lib/api'

export function JoinPage() {
  const { id = '', code = '' } = useParams()
  const { session, ready } = useAuth()
  const [result, setResult] = useState<'ok' | 'bad' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!session) return
    joinTournament(id, code).then(
      (ok) => setResult(ok ? 'ok' : 'bad'),
      (e: Error) => setError(e.message),
    )
  }, [session, id, code])

  if (!ready) return null
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(`/join/${id}/${code}`)}`} replace />
  if (result === 'ok') return <Navigate to={`/t/${id}`} replace />

  return (
    <section className="card narrow">
      <h1>Join tournament</h1>
      {result === null && !error && <p className="muted">Joining…</p>}
      {result === 'bad' && <p className="error">This invite link is not valid.</p>}
      {error && <p className="error">{error}</p>}
    </section>
  )
}
