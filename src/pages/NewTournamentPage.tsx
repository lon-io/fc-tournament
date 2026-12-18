import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { createTournament } from '../lib/api'
import type { Format } from '../lib/types'

export function NewTournamentPage() {
  const { session, ready } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [format, setFormat] = useState<Format>('1v1')
  const [legs, setLegs] = useState(1)
  const [win, setWin] = useState(3)
  const [draw, setDraw] = useState(1)
  const [loss, setLoss] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (ready && !session) return <Navigate to="/login?next=/new" replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const t = await createTournament({
        name: name.trim(),
        format,
        legs,
        points_win: win,
        points_draw: draw,
        points_loss: loss,
      })
      navigate(`/t/${t.id}`)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <section className="card narrow">
      <h1>New tournament</h1>
      <form onSubmit={submit} className="stack">
        <label>
          Name
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Friday FC League" />
        </label>

        <fieldset>
          <legend>Format</legend>
          <div className="choice">
            <label className={format === '1v1' ? 'selected' : ''}>
              <input type="radio" name="format" checked={format === '1v1'} onChange={() => setFormat('1v1')} />
              <strong>1v1 league</strong>
              <span className="muted small">Everyone plays everyone.</span>
            </label>
            <label className={format === '2v2' ? 'selected' : ''}>
              <input type="radio" name="format" checked={format === '2v2'} onChange={() => setFormat('2v2')} />
              <strong>Rotating 2v2</strong>
              <span className="muted small">Random new teammates each round. Needs 4+ players.</span>
            </label>
          </div>
        </fieldset>

        {format === '1v1' && (
          <label>
            Times each pair plays
            <select value={legs} onChange={(e) => setLegs(Number(e.target.value))}>
              <option value={1}>Once</option>
              <option value={2}>Twice (home and away)</option>
              <option value={3}>Three times</option>
              <option value={4}>Four times</option>
            </select>
          </label>
        )}

        <fieldset>
          <legend>Points</legend>
          <div className="row">
            <label>
              Win
              <input type="number" min={0} max={10} value={win} onChange={(e) => setWin(Number(e.target.value))} />
            </label>
            <label>
              Draw
              <input type="number" min={0} max={10} value={draw} onChange={(e) => setDraw(Number(e.target.value))} />
            </label>
            <label>
              Loss
              <input type="number" min={0} max={10} value={loss} onChange={(e) => setLoss(Number(e.target.value))} />
            </label>
          </div>
        </fieldset>

        {error && <p className="error">{error}</p>}
        <button disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create tournament'}</button>
      </form>
    </section>
  )
}
