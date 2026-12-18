export type Format = '1v1' | '2v2'
export type Stage = 'setup' | 'league' | 'knockout' | 'finished'
export type MatchStage = 'league' | 'knockout'

export interface Tournament {
  id: string
  owner_id: string
  name: string
  format: Format
  legs: number
  points_win: number
  points_draw: number
  points_loss: number
  stage: Stage
  created_at: string
}

export interface Player {
  id: string
  tournament_id: string
  name: string
}

/** A match before it is saved. A side holds one player id (1v1) or two (2v2). */
export interface Fixture {
  stage: MatchStage
  round: number
  slot: number
  home_ids: string[]
  away_ids: string[]
}

export interface Match extends Fixture {
  id: string
  tournament_id: string
  home_score: number | null
  away_score: number | null
  home_pens: number | null
  away_pens: number | null
}

export interface PointsRule {
  win: number
  draw: number
  loss: number
}

export type Rng = () => number
