import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import * as api from '../lib/api'
import { isPlayed, roundRobin, standings } from '../lib/league'
import { nextRotatingRound } from '../lib/pairing'
import { champion, firstRound, knockoutEntrants, knockoutSizes, roundName, totalRounds } from '../lib/knockout'
import type { Format, Match, Player, Tournament } from '../lib/types'
import { LeagueTable } from '../components/LeagueTable'
import { MatchCard, sideName } from '../components/MatchCard'
import { StageBadge } from '../components/StageBadge'

type Tab = 'table' | 'matches' | 'knockout' | 'players' | 'settings'

export function TournamentPage() {
  const { id = '' } = useParams()
  // A new key per tournament resets the tab and data when you move between tournaments.
  return <TournamentView key={id} id={id} />
}

function TournamentView({ id }: { id: string }) {
  const { session } = useAuth()
  const uid = session?.user.id
  const [t, setT] = useState<Tournament | null | undefined>(undefined)
  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [member, setMember] = useState(false)
  const pinKey = `score-pin:${id}`
  const [pin, setPin] = useState<string | null>(() => localStorage.getItem(pinKey))
  const forgetPin = useCallback(() => {
    localStorage.removeItem(pinKey)
    setPin(null)
  }, [pinKey])
  const [tab, setTab] = useState<Tab | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.loadTournament(id)
      setT(data.tournament)
      setPlayers(data.players)
      setMatches(data.matches)
      setMember(uid ? await api.isMember(id, uid) : false)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id, uid])

  // Live updates: reload when anyone changes this tournament, its players or matches.
  useEffect(() => {
    load()
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(load, 150)
    }
    const channel = supabase
      .channel(`tournament-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${id}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `tournament_id=eq.${id}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments', filter: `id=eq.${id}` }, refresh)
      .subscribe()
    return () => {
      clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [id, load])

  const names = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players])
  const league = useMemo(() => matches.filter((m) => m.stage === 'league'), [matches])
  const knockout = useMemo(() => matches.filter((m) => m.stage === 'knockout'), [matches])
  const table = useMemo(
    () => (t ? standings(players, league, { win: t.points_win, draw: t.points_draw, loss: t.points_loss }) : []),
    [t, players, league],
  )

  if (error) return <p className="error">{error}</p>
  if (t === undefined) return <p className="muted">Loading…</p>
  if (t === null)
    return (
      <p>
        Tournament not found. <Link to="/">Go home</Link>
      </p>
    )

  const owner = uid === t.owner_id
  const canEdit = member
  // Members save directly. Everyone else can save scores with the tournament's PIN.
  const usePin = !member && pin !== null
  const canScore = member || usePin
  const defaultTab: Tab = t.stage === 'setup' ? 'players' : t.stage === 'knockout' ? 'knockout' : 'table'
  const active = tab ?? defaultTab

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try {
      await fn()
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const saveScore = async (m: Match, score: api.Score) => {
    try {
      if (usePin) await api.pinSaveScore(m.id, pin!, score)
      else await api.saveScore(m.id, score)
      if (m.stage === 'knockout') await api.advanceKnockout(t.id, usePin ? pin! : undefined)
    } catch (e) {
      if (e instanceof api.PinError && e.pinRejected) forgetPin()
      throw e
    } finally {
      await load()
    }
  }

  const koChampion = champion(knockout)
  const leagueWinner = t.stage === 'finished' && knockout.length === 0 && table[0]?.played ? [table[0].playerId] : null
  const winnerIds = koChampion ?? leagueWinner

  const tabs: [Tab, string][] = [
    ['table', 'Table'],
    ['matches', 'Matches'],
    ...(knockout.length ? ([['knockout', 'Knockout']] as [Tab, string][]) : []),
    ['players', 'Players'],
    ...(owner ? ([['settings', 'Settings']] as [Tab, string][]) : []),
  ]

  return (
    <section>
      <div className="row between wrap">
        <div>
          <h1 className="tight">{t.name}</h1>
          <div className="muted small">
            {t.format === '1v1' ? '1v1 league' : 'Rotating 2v2 league'} · {t.points_win}/{t.points_draw}/{t.points_loss} pts ·{' '}
            {players.length} players
          </div>
        </div>
        <StageBadge stage={t.stage} />
      </div>

      {winnerIds && (
        <div className="champion">
          <span className="trophy">🏆</span>
          <div>
            <div className="muted small">Champion{winnerIds.length > 1 ? 's' : ''}</div>
            <strong>{sideName(winnerIds, names)}</strong>
          </div>
        </div>
      )}

      {!member && t.stage !== 'setup' && t.stage !== 'finished' && (
        <PinBar
          tournamentId={t.id}
          unlocked={usePin}
          onUnlock={(p) => {
            localStorage.setItem(pinKey, p)
            setPin(p)
          }}
          onLock={forgetPin}
        />
      )}

      <nav className="tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={active === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>

      {active === 'table' && (
        <>
          <LeagueTable rows={table} />
          {owner && t.stage === 'league' && (
            <EndLeague tournament={t} table={table} league={league} players={players} onDone={load} onError={setError} />
          )}
        </>
      )}

      {active === 'matches' && (
        <LeagueMatches
          tournament={t}
          players={players}
          league={league}
          names={names}
          canScore={canScore && t.stage === 'league'}
          canManage={canEdit && t.stage === 'league'}
          onSave={saveScore}
          run={run}
        />
      )}

      {active === 'knockout' && (
        <Bracket matches={knockout} names={names} canEdit={canScore && t.stage === 'knockout'} onSave={saveScore} />
      )}

      {active === 'knockout' && owner && t.stage === 'knockout' && koChampion && (
        <div className="card">
          <p>The final is decided.</p>
          <button onClick={() => run(() => api.setStage(t.id, 'finished'))}>Finish tournament</button>
        </div>
      )}

      {active === 'players' && (
        <PlayersPanel tournament={t} players={players} league={league} canEdit={canEdit} owner={owner} run={run} />
      )}

      {active === 'settings' && owner && <Settings tournament={t} hasKnockout={knockout.length > 0} run={run} />}
    </section>
  )
}

/* ---------- Score PIN for people without an account ---------- */

function PinBar({
  tournamentId,
  unlocked,
  onUnlock,
  onLock,
}: {
  tournamentId: string
  unlocked: boolean
  onUnlock: (pin: string) => void
  onLock: () => void
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (unlocked) {
    return (
      <div className="notice small row between">
        <span>Score entry is unlocked on this device.</span>
        <button className="ghost small" onClick={onLock}>
          Lock
        </button>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="notice small row between">
        <span className="muted">View only.</span>
        <button className="ghost small" onClick={() => setOpen(true)}>
          Enter scores with PIN
        </button>
      </div>
    )
  }

  return (
    <form
      className="notice small row wrap"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await api.unlockScores(tournamentId, value.trim())
          onUnlock(value.trim())
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <input
        className="pin-input"
        aria-label="Score PIN"
        autoComplete="off"
        inputMode="numeric"
        placeholder="PIN"
        value={value}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
      />
      <button disabled={busy || value.trim().length < 4}>{busy ? 'Checking…' : 'Unlock'}</button>
      <button type="button" className="ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error && <span className="error">{error}</span>}
    </form>
  )
}

/* ---------- Players and starting the league ---------- */

function PlayersPanel({
  tournament: t,
  players,
  league,
  canEdit,
  owner,
  run,
}: {
  tournament: Tournament
  players: Player[]
  league: Match[]
  canEdit: boolean
  owner: boolean
  run: (fn: () => Promise<void>) => Promise<void>
}) {
  const [name, setName] = useState('')
  // In a rotating 2v2 league a late player just joins the next round. In 1v1 the fixtures are fixed.
  const canAdd = canEdit && (t.stage === 'setup' || (t.stage === 'league' && t.format === '2v2'))
  const minPlayers = t.format === '1v1' ? 2 : 4

  const startLeague = () =>
    run(async () => {
      const ids = players.map((p) => p.id)
      const fixtures = t.format === '1v1' ? roundRobin(ids, t.legs) : nextRotatingRound(ids, [])
      await api.addFixtures(t.id, fixtures)
      await api.setStage(t.id, 'league')
    })

  const used = new Set(league.flatMap((m) => [...m.home_ids, ...m.away_ids]))

  return (
    <div className="stack">
      {canAdd && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            const n = name.trim()
            if (!n) return
            run(() => api.addPlayer(t.id, n)).then(() => setName(''))
          }}
        >
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Player name" />
          <button disabled={!name.trim()}>Add</button>
        </form>
      )}

      <ul className="players">
        {players.map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            {canEdit && !used.has(p.id) && t.stage !== 'finished' && (
              <button className="ghost small" onClick={() => run(() => api.removePlayer(p.id))}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {!players.length && <p className="muted">No players yet.</p>}

      {t.stage === 'setup' && owner && (
        <div className="card">
          <p className="small muted">
            {t.format === '1v1'
              ? `Everyone plays everyone ${t.legs === 1 ? 'once' : `${t.legs} times`}. Starting creates all fixtures.`
              : 'Starting creates round 1 with random pairs. You create each next round when you are ready.'}{' '}
            You can still change the format in Settings before you start.
          </p>
          <button disabled={players.length < minPlayers} onClick={startLeague}>
            Start league
          </button>
          {players.length < minPlayers && <span className="muted small"> Needs at least {minPlayers} players.</span>}
        </div>
      )}
    </div>
  )
}

/* ---------- League matches ---------- */

function LeagueMatches({
  tournament: t,
  players,
  league,
  names,
  canScore,
  canManage,
  onSave,
  run,
}: {
  tournament: Tournament
  players: Player[]
  league: Match[]
  names: Map<string, string>
  canScore: boolean
  canManage: boolean
  onSave: (m: Match, s: api.Score) => Promise<void>
  run: (fn: () => Promise<void>) => Promise<void>
}) {
  const rounds = useMemo(() => {
    const byRound = new Map<number, Match[]>()
    for (const m of league) byRound.set(m.round, [...(byRound.get(m.round) ?? []), m])
    return [...byRound.entries()].sort((a, b) => a[0] - b[0])
  }, [league])

  const lastRound = rounds.at(-1)
  const lastRoundUnplayed = lastRound ? lastRound[1].every((m) => !isPlayed(m)) : false
  const rotating = t.format === '2v2'
  const resting = (roundMatches: Match[]) => {
    const playing = new Set(roundMatches.flatMap((m) => [...m.home_ids, ...m.away_ids]))
    return players.filter((p) => !playing.has(p.id)).map((p) => p.name)
  }
  const played = league.filter(isPlayed).length

  return (
    <div className="stack">
      {league.length > 0 && (
        <p className="muted small">
          {played} of {league.length} matches played
        </p>
      )}
      {!league.length && <p className="muted">No matches yet. Start the league from the Players tab.</p>}

      {rounds.map(([round, ms]) => {
        const rest = resting(ms)
        return (
          <div key={round} className="round">
            <h3>Round {round}</h3>
            {ms.map((m) => (
              <MatchCard key={m.id} match={m} names={names} editable={canScore} onSave={onSave} />
            ))}
            {rest.length > 0 && <p className="muted small">Resting: {rest.join(', ')}</p>}
          </div>
        )
      })}

      {rotating && canManage && (
        <div className="row">
          <button
            disabled={players.length < 4}
            onClick={() =>
              run(() =>
                api.addFixtures(
                  t.id,
                  nextRotatingRound(
                    players.map((p) => p.id),
                    league,
                  ),
                ),
              )
            }
          >
            Create next round
          </button>
          {lastRound && lastRoundUnplayed && (
            <button className="ghost" onClick={() => run(() => api.deleteMatches(lastRound[1].map((m) => m.id)))}>
              Undo round {lastRound[0]}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------- Ending the league ---------- */

function EndLeague({
  tournament: t,
  table,
  league,
  players,
  onDone,
  onError,
}: {
  tournament: Tournament
  table: ReturnType<typeof standings>
  league: Match[]
  players: Player[]
  onDone: () => Promise<void>
  onError: (msg: string) => void
}) {
  const sizes = knockoutSizes(t.format, players.length)
  const [size, setSize] = useState<number>(sizes.includes(4) ? 4 : sizes[0] ?? 0)
  const [busy, setBusy] = useState(false)
  const unplayed = league.filter((m) => !isPlayed(m)).length

  const act = async (fn: () => Promise<void>) => {
    const warning = unplayed ? `${unplayed} league matches have no result and will not count. ` : ''
    if (!window.confirm(`${warning}End the league now?`)) return
    setBusy(true)
    try {
      await fn()
      await onDone()
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const startKnockout = () =>
    act(async () => {
      if (unplayed) await api.deleteMatches(league.filter((m) => !isPlayed(m)).map((m) => m.id))
      const seeds = table.slice(0, size).map((r) => r.playerId)
      await api.addFixtures(t.id, firstRound(knockoutEntrants(seeds, t.format)))
      await api.setStage(t.id, 'knockout')
    })

  const finish = () =>
    act(async () => {
      if (unplayed) await api.deleteMatches(league.filter((m) => !isPlayed(m)).map((m) => m.id))
      await api.setStage(t.id, 'finished')
    })

  return (
    <div className="card stack">
      <h3 className="tight">End the league</h3>
      {sizes.length > 0 ? (
        <>
          <label className="row">
            Top
            <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {sizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            players go to a knockout
          </label>
          {t.format === '2v2' && (
            <p className="muted small">
              Knockout teams are balanced: 1st plays with {ordinal(size)}, 2nd with {ordinal(size - 1)}, and so on.
            </p>
          )}
          <div className="row wrap">
            <button disabled={busy || !size} onClick={startKnockout}>
              Start knockout
            </button>
            <button className="ghost" disabled={busy} onClick={finish}>
              Finish without knockout
            </button>
          </div>
        </>
      ) : (
        <button className="ghost" disabled={busy} onClick={finish}>
          Finish league
        </button>
      )}
    </div>
  )
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

/* ---------- Knockout bracket ---------- */

function Bracket({
  matches,
  names,
  canEdit,
  onSave,
}: {
  matches: Match[]
  names: Map<string, string>
  canEdit: boolean
  onSave: (m: Match, s: api.Score) => Promise<void>
}) {
  const total = totalRounds(matches)
  const rounds = Array.from({ length: total }, (_, i) => i + 1)
  return (
    <div className="bracket">
      {rounds.map((r) => {
        const ms = matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot)
        return (
          <div key={r} className="bracket-round">
            <h3>{roundName(r, total)}</h3>
            {ms.length ? (
              ms.map((m) => <MatchCard key={m.id} match={m} names={names} editable={canEdit} knockout onSave={onSave} />)
            ) : (
              <p className="muted small">Waiting for earlier results.</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ---------- Owner settings ---------- */

function Settings({
  tournament: t,
  hasKnockout,
  run,
}: {
  tournament: Tournament
  hasKnockout: boolean
  run: (fn: () => Promise<void>) => Promise<void>
}) {
  const navigate = useNavigate()
  const [code, setCode] = useState<string | null>(null)
  const [savedPin, setSavedPin] = useState<string | null>(null)
  const [pinDraft, setPinDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [format, setFormat] = useState<Format>(t.format)
  const [legs, setLegs] = useState(t.legs)
  const [win, setWin] = useState(t.points_win)
  const [draw, setDraw] = useState(t.points_draw)
  const [loss, setLoss] = useState(t.points_loss)

  useEffect(() => {
    api.loadInvite(t.id).then((invite) => {
      setCode(invite?.code ?? null)
      setSavedPin(invite?.score_pin ?? null)
      setPinDraft(invite?.score_pin ?? '')
    })
  }, [t.id])

  const savePin = (value: string | null) =>
    run(async () => {
      await api.setScorePin(t.id, value)
      setSavedPin(value)
      setPinDraft(value ?? '')
    })

  const link = code ? `${window.location.origin}${window.location.pathname}#/join/${t.id}/${code}` : ''
  const viewLink = `${window.location.origin}${window.location.pathname}#/t/${t.id}`
  const setup = t.stage === 'setup'

  return (
    <div className="stack">
      <div className="card stack">
        <h3 className="tight">Invite</h3>
        <p className="small muted">People who open this link and log in can add players and enter results.</p>
        <div className="row">
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            className="ghost"
            disabled={!link}
            onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="small muted">
          View-only link (no login needed): <a href={viewLink}>{viewLink}</a>
        </p>
      </div>

      <div className="card stack">
        <h3 className="tight">Score PIN</h3>
        <p className="small muted">
          Anyone with this PIN can enter scores from the tournament link, with no account. They cannot add players,
          create rounds or change the tournament. {savedPin ? 'PIN entry is on.' : 'PIN entry is off.'}
        </p>
        <div className="row">
          <input
            aria-label="Score PIN"
            autoComplete="off"
            maxLength={20}
            placeholder="4–20 characters"
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value)}
          />
          <button
            disabled={pinDraft.trim().length < 4 || pinDraft.trim() === savedPin}
            onClick={() => savePin(pinDraft.trim())}
          >
            {savedPin ? 'Change PIN' : 'Set PIN'}
          </button>
          {savedPin && (
            <button className="ghost" onClick={() => savePin(null)}>
              Turn off
            </button>
          )}
        </div>
        <p className="small muted">Changing the PIN or turning it off locks every device that used the old PIN.</p>
      </div>

      <div className="card stack">
        <h3 className="tight">Rules</h3>
        {!setup && <p className="small muted">Format is fixed once the league starts. Points can still change.</p>}
        <label>
          Format
          <select value={format} disabled={!setup} onChange={(e) => setFormat(e.target.value as Format)}>
            <option value="1v1">1v1 league</option>
            <option value="2v2">Rotating 2v2</option>
          </select>
        </label>
        {format === '1v1' && (
          <label>
            Times each pair plays
            <select value={legs} disabled={!setup} onChange={(e) => setLegs(Number(e.target.value))}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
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
        <div>
          <button
            onClick={() =>
              run(() =>
                api.updateTournament(t.id, {
                  ...(setup ? { format, legs } : {}),
                  points_win: win,
                  points_draw: draw,
                  points_loss: loss,
                }),
              )
            }
          >
            Save rules
          </button>
        </div>
      </div>

      <div className="card stack danger">
        <h3 className="tight">Danger zone</h3>
        <div className="row wrap">
          {t.stage === 'knockout' && (
            <button
              className="ghost"
              onClick={() => {
                if (window.confirm('Delete the knockout and go back to the league?'))
                  run(async () => {
                    const { matches } = await api.loadTournament(t.id)
                    await api.deleteMatches(matches.filter((m) => m.stage === 'knockout').map((m) => m.id))
                    await api.setStage(t.id, 'league')
                  })
              }}
            >
              Cancel knockout
            </button>
          )}
          {t.stage === 'finished' && (
            <button className="ghost" onClick={() => run(() => api.setStage(t.id, hasKnockout ? 'knockout' : 'league'))}>
              Reopen
            </button>
          )}
          <button
            className="danger"
            onClick={() => {
              if (window.confirm(`Delete "${t.name}" and all its results? This cannot be undone.`))
                run(async () => {
                  await api.deleteTournament(t.id)
                  navigate('/')
                })
            }}
          >
            Delete tournament
          </button>
        </div>
      </div>
    </div>
  )
}
