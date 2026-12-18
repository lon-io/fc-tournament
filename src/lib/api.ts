import { supabase } from './supabase'
import { nextRound } from './knockout'
import type { Fixture, Format, Match, Player, Stage, Tournament } from './types'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

export async function myTournaments(userId: string): Promise<Tournament[]> {
  const rows = check(
    await supabase
      .from('tournament_members')
      .select('tournament:tournaments(*)')
      .eq('user_id', userId),
  ) as unknown as { tournament: Tournament | null }[]
  return rows
    .map((r) => r.tournament)
    .filter((t): t is Tournament => t !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export interface NewTournament {
  name: string
  format: Format
  legs: number
  points_win: number
  points_draw: number
  points_loss: number
}

export async function createTournament(input: NewTournament): Promise<Tournament> {
  return check(await supabase.from('tournaments').insert(input).select().single()) as Tournament
}

export async function loadTournament(id: string) {
  const [t, p, m] = await Promise.all([
    supabase.from('tournaments').select('*').eq('id', id).maybeSingle(),
    supabase.from('players').select('*').eq('tournament_id', id).order('created_at'),
    supabase.from('matches').select('*').eq('tournament_id', id).order('stage').order('round').order('slot'),
  ])
  return {
    tournament: check(t) as Tournament | null,
    players: check(p) as Player[],
    matches: check(m) as Match[],
  }
}

export async function isMember(tournamentId: string, userId: string): Promise<boolean> {
  const rows = check(
    await supabase
      .from('tournament_members')
      .select('user_id')
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId),
  )
  return (rows ?? []).length > 0
}

export async function loadInvite(tournamentId: string): Promise<{ code: string; score_pin: string | null } | null> {
  return check(
    await supabase.from('tournament_invites').select('code, score_pin').eq('tournament_id', tournamentId).maybeSingle(),
  ) as { code: string; score_pin: string | null } | null
}

export async function setScorePin(tournamentId: string, pin: string | null) {
  check(await supabase.from('tournament_invites').update({ score_pin: pin }).eq('tournament_id', tournamentId))
}

const pinMessages: Record<string, string> = {
  bad_pin: 'Wrong PIN.',
  locked: 'Too many wrong PINs. Try again in 10 minutes.',
  no_pin: 'The organiser has turned off PIN score entry.',
  closed: 'This stage is closed for results.',
  invalid: 'That score is not valid.',
  needs_pens: 'A knockout draw needs a penalty winner.',
  not_found: 'This match no longer exists.',
}

/** Thrown when a PIN call fails. `pinRejected` means the saved PIN should be forgotten. */
export class PinError extends Error {
  constructor(public status: string) {
    super(pinMessages[status] ?? `Could not save (${status}).`)
  }
  get pinRejected() {
    return this.status === 'bad_pin' || this.status === 'no_pin'
  }
}

async function pinCall(fn: string, args: Record<string, unknown>) {
  const status = check(await supabase.rpc(fn, args)) as string
  if (status !== 'ok') throw new PinError(status)
}

export async function unlockScores(tournamentId: string, pin: string) {
  await pinCall('unlock_scores', { t: tournamentId, pin })
}

export async function pinSaveScore(matchId: string, pin: string, score: Score) {
  await pinCall('pin_save_score', {
    match_id: matchId,
    pin,
    new_home: score.home_score,
    new_away: score.away_score,
    new_home_pens: score.home_pens,
    new_away_pens: score.away_pens,
  })
}

export async function joinTournament(tournamentId: string, code: string): Promise<boolean> {
  return check(await supabase.rpc('join_tournament', { t: tournamentId, invite_code: code })) as boolean
}

export async function addPlayer(tournamentId: string, name: string) {
  check(await supabase.from('players').insert({ tournament_id: tournamentId, name }))
}

export async function removePlayer(id: string) {
  check(await supabase.from('players').delete().eq('id', id))
}

export async function setStage(tournamentId: string, stage: Stage) {
  check(await supabase.from('tournaments').update({ stage }).eq('id', tournamentId))
}

export async function updateTournament(tournamentId: string, fields: Partial<NewTournament>) {
  check(await supabase.from('tournaments').update(fields).eq('id', tournamentId))
}

export async function deleteTournament(tournamentId: string) {
  check(await supabase.from('tournaments').delete().eq('id', tournamentId))
}

export async function addFixtures(tournamentId: string, fixtures: Fixture[]) {
  if (!fixtures.length) return
  check(await supabase.from('matches').insert(fixtures.map((f) => ({ ...f, tournament_id: tournamentId }))))
}

export async function deleteMatches(ids: string[]) {
  if (!ids.length) return
  check(await supabase.from('matches').delete().in('id', ids))
}

export interface Score {
  home_score: number | null
  away_score: number | null
  home_pens: number | null
  away_pens: number | null
}

export async function saveScore(matchId: string, score: Score) {
  check(await supabase.from('matches').update(score).eq('id', matchId))
}

const sameSide = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])

/**
 * Creates (or corrects) later knockout rounds after a result changes.
 * A later match that already has a score is left alone.
 * The unique (tournament, stage, round, slot) key stops two people creating the same match.
 */
export async function advanceKnockout(tournamentId: string, pin?: string) {
  const { matches } = await loadTournament(tournamentId)
  const ko = matches.filter((m) => m.stage === 'knockout')
  const maxRound = Math.max(0, ...ko.map((m) => m.round))

  // A newly created round can itself be complete only after more results, so one pass per round is enough.
  for (let round = 1; round <= maxRound; round++) {
    const fixtures = nextRound(ko.filter((m) => m.round === round))
    if (!fixtures) continue
    for (const f of fixtures) {
      const existing = ko.find((m) => m.round === f.round && m.slot === f.slot)
      const differs =
        !existing ||
        (existing.home_score === null &&
          (!sameSide(existing.home_ids, f.home_ids) || !sameSide(existing.away_ids, f.away_ids)))
      if (pin) {
        // No account: the database checks the PIN and only fills unplayed matches.
        if (differs) {
          await pinCall('pin_set_knockout_match', {
            t: tournamentId,
            pin,
            match_round: f.round,
            match_slot: f.slot,
            home: f.home_ids,
            away: f.away_ids,
          })
        }
      } else if (!existing) {
        const res = await supabase
          .from('matches')
          .upsert({ ...f, tournament_id: tournamentId }, { onConflict: 'tournament_id,stage,round,slot', ignoreDuplicates: true })
          .select()
        const created = (check(res) as Match[])[0]
        if (created) ko.push(created)
      } else if (
        existing.home_score === null &&
        (!sameSide(existing.home_ids, f.home_ids) || !sameSide(existing.away_ids, f.away_ids))
      ) {
        check(
          await supabase.from('matches').update({ home_ids: f.home_ids, away_ids: f.away_ids }).eq('id', existing.id),
        )
        existing.home_ids = f.home_ids
        existing.away_ids = f.away_ids
      }
    }
  }
}
