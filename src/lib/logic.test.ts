import { describe, expect, it } from 'vitest'
import { roundRobin, standings } from './league'
import { nextRotatingRound } from './pairing'
import { bracketOrder, champion, firstRound, knockoutEntrants, knockoutSizes, nextRound, winner } from './knockout'
import type { Fixture, Match, Player } from './types'

function seeded(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let nextId = 0
function asMatch(f: Fixture, home: number | null = null, away: number | null = null, pens?: [number, number]): Match {
  return {
    ...f,
    id: `m${nextId++}`,
    tournament_id: 't',
    home_score: home,
    away_score: away,
    home_pens: pens?.[0] ?? null,
    away_pens: pens?.[1] ?? null,
  }
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`)
const players = (n: number): Player[] => ids(n).map((id) => ({ id, tournament_id: 't', name: id.toUpperCase() }))
const pairKey = (a: string, b: string) => [a, b].sort().join('|')

describe('roundRobin', () => {
  it.each([2, 3, 4, 5, 8])('%i players meet each other exactly once per leg', (n) => {
    const fx = roundRobin(ids(n), 1)
    expect(fx).toHaveLength((n * (n - 1)) / 2)
    const seen = new Set(fx.map((f) => pairKey(f.home_ids[0], f.away_ids[0])))
    expect(seen.size).toBe(fx.length)
  })

  it('nobody plays twice in one round', () => {
    const fx = roundRobin(ids(7), 1)
    const byRound = new Map<number, string[]>()
    for (const f of fx) byRound.set(f.round, [...(byRound.get(f.round) ?? []), ...f.home_ids, ...f.away_ids])
    for (const list of byRound.values()) expect(new Set(list).size).toBe(list.length)
  })

  it('second leg swaps home and away', () => {
    const fx = roundRobin(ids(4), 2)
    expect(fx).toHaveLength(12)
    const first = fx.filter((f) => f.round <= 3)
    const second = fx.filter((f) => f.round > 3)
    for (const f of first) {
      expect(second.some((s) => s.home_ids[0] === f.away_ids[0] && s.away_ids[0] === f.home_ids[0])).toBe(true)
    }
  })
})

describe('standings', () => {
  const rule = { win: 3, draw: 1, loss: 0 }

  it('ranks by points, then goal difference', () => {
    const [a, b, c] = ['p1', 'p2', 'p3']
    const matches = [
      asMatch({ stage: 'league', round: 1, slot: 0, home_ids: [a], away_ids: [b] }, 1, 0),
      asMatch({ stage: 'league', round: 2, slot: 0, home_ids: [c], away_ids: [b] }, 5, 0),
      asMatch({ stage: 'league', round: 3, slot: 0, home_ids: [a], away_ids: [c] }, 2, 2),
      asMatch({ stage: 'league', round: 4, slot: 0, home_ids: [a], away_ids: [c] }), // not played
    ]
    const table = standings(players(3), matches, rule)
    expect(table.map((r) => [r.playerId, r.points, r.goalDiff, r.played])).toEqual([
      ['p3', 4, 5, 2],
      ['p1', 4, 1, 2],
      ['p2', 0, -6, 2],
    ])
  })

  it('credits every player of a 2v2 side', () => {
    const m = asMatch({ stage: 'league', round: 1, slot: 0, home_ids: ['p1', 'p2'], away_ids: ['p3', 'p4'] }, 3, 1)
    const table = standings(players(4), [m], rule)
    expect(table.filter((r) => r.points === 3).map((r) => r.playerId).sort()).toEqual(['p1', 'p2'])
    expect(table.find((r) => r.playerId === 'p3')).toMatchObject({ lost: 1, goalsFor: 1, goalsAgainst: 3 })
  })

  it('ignores knockout games', () => {
    const m = asMatch({ stage: 'knockout', round: 1, slot: 0, home_ids: ['p1'], away_ids: ['p2'] }, 3, 1)
    expect(standings(players(2), [m], rule).every((r) => r.played === 0)).toBe(true)
  })
})

describe('nextRotatingRound', () => {
  it('needs at least four players', () => {
    expect(nextRotatingRound(ids(3), [])).toEqual([])
  })

  it('uses every player once per round when the count is a multiple of 4', () => {
    const round = nextRotatingRound(ids(8), [], seeded(1))
    expect(round).toHaveLength(2)
    const used = round.flatMap((f) => [...f.home_ids, ...f.away_ids])
    expect(new Set(used).size).toBe(8)
    expect(round.every((f) => f.round === 1 && f.home_ids.length === 2 && f.away_ids.length === 2)).toBe(true)
  })

  it('rotates sit-outs so game counts stay level', () => {
    const rng = seeded(7)
    const all: Fixture[] = []
    for (let r = 0; r < 5; r++) all.push(...nextRotatingRound(ids(5), all, rng))
    const counts = new Map<string, number>()
    for (const f of all) for (const id of [...f.home_ids, ...f.away_ids]) counts.set(id, (counts.get(id) ?? 0) + 1)
    expect([...counts.values()]).toEqual([4, 4, 4, 4, 4])
    expect(all.map((f) => f.round)).toEqual([1, 2, 3, 4, 5])
  })

  it('does not repeat a partnership until it has to', () => {
    // 4 players have 3 possible splits, so the first 3 rounds must all differ.
    const rng = seeded(3)
    const all: Fixture[] = []
    for (let r = 0; r < 3; r++) all.push(...nextRotatingRound(ids(4), all, rng))
    const partnerships = all.flatMap((f) => [pairKey(f.home_ids[0], f.home_ids[1]), pairKey(f.away_ids[0], f.away_ids[1])])
    expect(new Set(partnerships).size).toBe(6)
  })
})

describe('knockout', () => {
  it('seeds a bracket so top seeds meet late', () => {
    expect(bracketOrder(4)).toEqual([1, 4, 2, 3])
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6])
  })

  it('offers sizes that fit the player count', () => {
    expect(knockoutSizes('1v1', 6)).toEqual([2, 4])
    expect(knockoutSizes('2v2', 9)).toEqual([4, 8])
    expect(knockoutSizes('2v2', 3)).toEqual([])
  })

  it('makes balanced 2v2 teams: best with worst qualifier', () => {
    expect(knockoutEntrants(ids(8), '2v2')).toEqual([
      ['p1', 'p8'],
      ['p2', 'p7'],
      ['p3', 'p6'],
      ['p4', 'p5'],
    ])
  })

  it('needs penalties to settle a draw', () => {
    const f: Fixture = { stage: 'knockout', round: 1, slot: 0, home_ids: ['p1'], away_ids: ['p2'] }
    expect(winner(asMatch(f))).toBeNull()
    expect(winner(asMatch(f, 1, 1))).toBeNull()
    expect(winner(asMatch(f, 1, 1, [4, 5]))).toBe('away')
    expect(winner(asMatch(f, 2, 1))).toBe('home')
  })

  it('plays a 4-player bracket through to a champion', () => {
    const semis = firstRound(knockoutEntrants(ids(4), '1v1'))
    expect(semis.map((f) => [f.home_ids[0], f.away_ids[0]])).toEqual([
      ['p1', 'p4'],
      ['p2', 'p3'],
    ])
    const s1 = asMatch(semis[0], 0, 1) // p4 wins
    const s2 = asMatch(semis[1], 2, 2, [3, 1]) // p2 wins on penalties
    expect(nextRound([s1])).toBeNull()
    expect(nextRound([s1, asMatch(semis[1])])).toBeNull()

    const final = nextRound([s2, s1])!
    expect(final).toEqual([{ stage: 'knockout', round: 2, slot: 0, home_ids: ['p4'], away_ids: ['p2'] }])

    const all = [s1, s2, asMatch(final[0], 1, 3)]
    expect(champion(all)).toEqual(['p2'])
    expect(nextRound([all[2]])).toBeNull()
  })
})
