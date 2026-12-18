import type { Fixture, Format, Match } from './types'

/** Seed order for a bracket, e.g. 8 → [1, 8, 4, 5, 2, 7, 3, 6]. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2]
  while (order.length < size) {
    const next = order.length * 2 + 1
    order = order.flatMap((s) => [s, next - s])
  }
  return order.slice(0, size)
}

/** How many players can qualify for a knockout. 2v2 needs at least two teams. */
export function knockoutSizes(format: Format, playerCount: number): number[] {
  const options = format === '1v1' ? [2, 4, 8, 16, 32] : [4, 8, 16, 32]
  return options.filter((n) => n <= playerCount)
}

/**
 * Turns qualified players (best first) into knockout entrants.
 * 1v1: each player is an entrant.
 * 2v2: the best player teams up with the lowest qualifier, 2nd with 2nd-lowest, and so on,
 *      so the teams are balanced. Team order follows the better player's seed.
 */
export function knockoutEntrants(seeds: string[], format: Format): string[][] {
  if (format === '1v1') return seeds.map((id) => [id])
  const teams: string[][] = []
  for (let i = 0; i < seeds.length / 2; i++) teams.push([seeds[i], seeds[seeds.length - 1 - i]])
  return teams
}

/** First knockout round. Top seed meets the lowest seed. */
export function firstRound(entrants: string[][]): Fixture[] {
  const order = bracketOrder(entrants.length)
  const fixtures: Fixture[] = []
  for (let i = 0; i < order.length; i += 2) {
    fixtures.push({
      stage: 'knockout',
      round: 1,
      slot: i / 2,
      home_ids: entrants[order[i] - 1],
      away_ids: entrants[order[i + 1] - 1],
    })
  }
  return fixtures
}

/** The winning side, or null if the match is not decided (no score, or a draw with no penalties). */
export function winner(m: Match): 'home' | 'away' | null {
  if (m.home_score === null || m.away_score === null) return null
  if (m.home_score > m.away_score) return 'home'
  if (m.home_score < m.away_score) return 'away'
  if (m.home_pens === null || m.away_pens === null || m.home_pens === m.away_pens) return null
  return m.home_pens > m.away_pens ? 'home' : 'away'
}

export function winnerIds(m: Match): string[] | null {
  const w = winner(m)
  if (!w) return null
  return w === 'home' ? m.home_ids : m.away_ids
}

/**
 * The next round, once every match in `roundMatches` has a winner.
 * Winners of slots 0 and 1 meet in slot 0, winners of 2 and 3 in slot 1, and so on.
 * Returns null if the round is not finished or it was the final.
 */
export function nextRound(roundMatches: Match[]): Fixture[] | null {
  if (roundMatches.length < 2) return null
  const sorted = [...roundMatches].sort((a, b) => a.slot - b.slot)
  const winners = sorted.map(winnerIds)
  if (winners.some((w) => w === null)) return null
  const round = sorted[0].round + 1
  const fixtures: Fixture[] = []
  for (let i = 0; i < winners.length; i += 2) {
    fixtures.push({ stage: 'knockout', round, slot: i / 2, home_ids: winners[i]!, away_ids: winners[i + 1]! })
  }
  return fixtures
}

export function totalRounds(knockoutMatches: Match[]): number {
  const firstRoundGames = knockoutMatches.filter((m) => m.round === 1).length
  return firstRoundGames ? Math.log2(firstRoundGames) + 1 : 0
}

export function roundName(round: number, total: number): string {
  const left = total - round
  if (left === 0) return 'Final'
  if (left === 1) return 'Semi-finals'
  if (left === 2) return 'Quarter-finals'
  return `Round of ${2 ** (left + 1)}`
}

/** The knockout winner's player ids, once the final is decided. */
export function champion(knockoutMatches: Match[]): string[] | null {
  const total = totalRounds(knockoutMatches)
  const final = knockoutMatches.find((m) => m.round === total && m.slot === 0)
  return final ? winnerIds(final) : null
}
