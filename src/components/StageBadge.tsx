import type { Stage } from '../lib/types'

const labels: Record<Stage, string> = {
  setup: 'Setup',
  league: 'League',
  knockout: 'Knockout',
  finished: 'Finished',
}

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`badge badge-${stage}`}>{labels[stage]}</span>
}
