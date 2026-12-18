import { useEffect, useState, type FormEvent } from 'react'
import type { Match } from '../lib/types'
import type { Score } from '../lib/api'
import { winner } from '../lib/knockout'

interface Props {
  match: Match
  names: Map<string, string>
  editable: boolean
  knockout?: boolean
  onSave: (match: Match, score: Score) => Promise<void>
}

const toNum = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))))
const toStr = (v: number | null) => (v === null ? '' : String(v))

export function sideName(ids: string[], names: Map<string, string>) {
  return ids.map((id) => names.get(id) ?? '(removed)').join(' & ')
}

export function MatchCard({ match, names, editable, knockout = false, onSave }: Props) {
  const [editing, setEditing] = useState(false)
  const [home, setHome] = useState(toStr(match.home_score))
  const [away, setAway] = useState(toStr(match.away_score))
  const [homePens, setHomePens] = useState(toStr(match.home_pens))
  const [awayPens, setAwayPens] = useState(toStr(match.away_pens))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Another person may save a result while this card is open; keep it in sync when not editing.
  useEffect(() => {
    if (editing) return
    setHome(toStr(match.home_score))
    setAway(toStr(match.away_score))
    setHomePens(toStr(match.home_pens))
    setAwayPens(toStr(match.away_pens))
  }, [match, editing])

  const played = match.home_score !== null
  const w = knockout ? winner(match) : null
  const tied = home !== '' && home === away
  const needsPens = knockout && tied

  async function submit(e: FormEvent) {
    e.preventDefault()
    const score: Score = {
      home_score: toNum(home),
      away_score: toNum(away),
      home_pens: needsPens ? toNum(homePens) : null,
      away_pens: needsPens ? toNum(awayPens) : null,
    }
    if ((score.home_score === null) !== (score.away_score === null)) {
      setError('Enter both scores, or clear both.')
      return
    }
    if (needsPens && (score.home_pens === null || score.away_pens === null || score.home_pens === score.away_pens)) {
      setError('A knockout draw needs a penalty winner.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(match, score)
      setEditing(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <form className="match editing" onSubmit={submit}>
        <span className="side home">{sideName(match.home_ids, names)}</span>
        <span className="score-inputs">
          <input aria-label="Home score" inputMode="numeric" type="number" min={0} value={home} onChange={(e) => setHome(e.target.value)} autoFocus />
          <span>–</span>
          <input aria-label="Away score" inputMode="numeric" type="number" min={0} value={away} onChange={(e) => setAway(e.target.value)} />
        </span>
        <span className="side away">{sideName(match.away_ids, names)}</span>
        {needsPens && (
          <span className="pens">
            Pens
            <input aria-label="Home penalties" type="number" min={0} value={homePens} onChange={(e) => setHomePens(e.target.value)} />
            <span>–</span>
            <input aria-label="Away penalties" type="number" min={0} value={awayPens} onChange={(e) => setAwayPens(e.target.value)} />
          </span>
        )}
        <span className="actions">
          <button type="button" className="ghost" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </button>
          <button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </span>
        {error && <p className="error full">{error}</p>}
      </form>
    )
  }

  return (
    <div className={`match ${played ? 'played' : ''}`}>
      <span className={`side home ${w === 'home' ? 'won' : ''}`}>{sideName(match.home_ids, names)}</span>
      <span className="score">
        {played ? `${match.home_score} – ${match.away_score}` : 'vs'}
        {played && match.home_pens !== null && (
          <small className="muted">
            {' '}
            ({match.home_pens}–{match.away_pens} p)
          </small>
        )}
      </span>
      <span className={`side away ${w === 'away' ? 'won' : ''}`}>{sideName(match.away_ids, names)}</span>
      {editable && (
        <button className="ghost small edit" onClick={() => setEditing(true)}>
          {played ? 'Edit' : 'Enter score'}
        </button>
      )}
    </div>
  )
}
