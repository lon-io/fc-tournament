import type { Fixture, Match, Player, PointsRule } from './types'

export function isPlayed(m: Pick<Match, 'home_score' | 'away_score'>): boolean {
  return m.home_score !== null && m.away_score !== null
}

/**
 * 1v1 round robin (circle method). Every player meets every other player once per leg.
 * With an odd number of players, one player rests each round.
 * Leg 2 repeats leg 1 with home and away swapped.
 */
export function roundRobin(ids: string[], legs = 1): Fixture[] {
  if (ids.length < 2) return []
  let ring: (string | null)[] = [...ids]
  if (ring.length % 2) ring.push(null)
  const n = ring.length

  const rounds: [string, string][][] = []
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = []
    for (let i = 0; i < n / 2; i++) {
      const a = ring[i]
      const b = ring[n - 1 - i]
      if (a && b) pairs.push(r % 2 ? [b, a] : [a, b])
    }
    rounds.push(pairs)
    ring = [ring[0], ring[n - 1], ...ring.slice(1, n - 1)]
  }

  const fixtures: Fixture[] = []
  for (let leg = 0; leg < legs; leg++) {
    rounds.forEach((pairs, r) => {
      pairs.forEach(([a, b], slot) => {
        const [home, away] = leg % 2 ? [b, a] : [a, b]
        fixtures.push({
          stage: 'league',
          round: leg * (n - 1) + r + 1,
          slot,
          home_ids: [home],
          away_ids: [away],
        })
      })
    })
  }
  return fixtures
}

export interface Row {
  playerId: string
  name: string
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDiff: number
  points: number
}

/**
 * League table per player. In 2v2 each player on a side gets that side's result,
 * so the table ranks players, not partnerships.
 * Order: points, goal difference, goals for, wins, then name.
 */
export function standings(players: Player[], matches: Match[], rule: PointsRule): Row[] {
  const rows = new Map<string, Row>(
    players.map((p) => [
      p.id,
      { playerId: p.id, name: p.name, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0 },
    ]),
  )

  const credit = (ids: string[], scored: number, conceded: number) => {
    for (const id of ids) {
      const row = rows.get(id)
      if (!row) continue
      row.played++
      row.goalsFor += scored
      row.goalsAgainst += conceded
      if (scored > conceded) {
        row.won++
        row.points += rule.win
      } else if (scored === conceded) {
        row.drawn++
        row.points += rule.draw
      } else {
        row.lost++
        row.points += rule.loss
      }
    }
  }

  for (const m of matches) {
    if (m.stage !== 'league' || !isPlayed(m)) continue
    credit(m.home_ids, m.home_score!, m.away_score!)
    credit(m.away_ids, m.away_score!, m.home_score!)
  }

  const table = [...rows.values()]
  for (const r of table) r.goalDiff = r.goalsFor - r.goalsAgainst
  return table.sort(
    (a, b) =>
      b.points - a.points ||
      b.goalDiff - a.goalDiff ||
      b.goalsFor - a.goalsFor ||
      b.won - a.won ||
      a.name.localeCompare(b.name),
  )
}
