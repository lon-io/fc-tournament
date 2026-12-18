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

export async function inviteCode(tournamentId: string): Promise<string | null> {
  const row = check(
    await supabase.from('tournament_invites').select('code').eq('tournament_id', tournamentId).maybeSingle(),
  ) as { code: string } | null
  return row?.code ?? null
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
export async function advanceKnockout(tournamentId: string) {
  const { matches } = await loadTournament(tournamentId)
  const ko = matches.filter((m) => m.stage === 'knockout')
  const maxRound = Math.max(0, ...ko.map((m) => m.round))

  for (let round = 1; round <= maxRound; round++) {
    const fixtures = nextRound(ko.filter((m) => m.round === round))
    if (!fixtures) continue
    for (const f of fixtures) {
      const existing = ko.find((m) => m.round === f.round && m.slot === f.slot)
      if (!existing) {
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
