import type { Fixture, Rng } from './types'

export function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

type Side = [string, string]

/**
 * Makes the next round of a rotating 2v2 league.
 *
 * - Players with the fewest games play first, so sit-outs rotate fairly when the
 *   player count is not a multiple of 4.
 * - Pairs are random, but repeated partners cost much more than repeated opponents,
 *   so the round with the fewest repeats wins.
 *
 * `existing` is every league match so far, played or not.
 */
export function nextRotatingRound(
  playerIds: string[],
  existing: Fixture[],
  rng: Rng = Math.random,
  attempts = 400,
): Fixture[] {
  const games = Math.floor(playerIds.length / 4)
  if (games === 0) return []

  const played = new Map<string, number>(playerIds.map((id) => [id, 0]))
  const partners = new Map<string, number>()
  const opponents = new Map<string, number>()
  let lastRound = 0

  for (const m of existing) {
    if (m.stage !== 'league') continue
    lastRound = Math.max(lastRound, m.round)
    for (const side of [m.home_ids, m.away_ids]) {
      for (const id of side) played.set(id, (played.get(id) ?? 0) + 1)
      if (side.length === 2) {
        const k = pairKey(side[0], side[1])
        partners.set(k, (partners.get(k) ?? 0) + 1)
      }
    }
    for (const a of m.home_ids) {
      for (const b of m.away_ids) {
        const k = pairKey(a, b)
        opponents.set(k, (opponents.get(k) ?? 0) + 1)
      }
    }
  }

  // Stable sort keeps the shuffle order among players with equal game counts.
  const queue = shuffle(playerIds, rng).sort((a, b) => played.get(a)! - played.get(b)!)
  const playing = queue.slice(0, games * 4)

  const sideCost = ([a, b]: Side) => (partners.get(pairKey(a, b)) ?? 0) * 10
  const matchCost = (home: Side, away: Side) => {
    let cost = sideCost(home) + sideCost(away)
    for (const a of home) for (const b of away) cost += opponents.get(pairKey(a, b)) ?? 0
    return cost
  }

  let best: [Side, Side][] = []
  let bestCost = Infinity
  for (let t = 0; t < attempts && bestCost > 0; t++) {
    const order = shuffle(playing, rng)
    const round: [Side, Side][] = []
    let cost = 0
    for (let g = 0; g < games; g++) {
      const [a, b, c, d] = order.slice(g * 4, g * 4 + 4)
      const options: [Side, Side][] = [
        [[a, b], [c, d]],
        [[a, c], [b, d]],
        [[a, d], [b, c]],
      ]
      let pick = options[0]
      let pickCost = Infinity
      for (const o of options) {
        const c2 = matchCost(o[0], o[1])
        if (c2 < pickCost) {
          pick = o
          pickCost = c2
        }
      }
      round.push(pick)
      cost += pickCost
    }
    if (cost < bestCost) {
      best = round
      bestCost = cost
    }
  }

  return best.map(([home, away], slot) => ({
    stage: 'league',
    round: lastRound + 1,
    slot,
    home_ids: home,
    away_ids: away,
  }))
}
