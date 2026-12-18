import type { Row } from '../lib/league'

export function LeagueTable({ rows, qualifiers = 0 }: { rows: Row[]; qualifiers?: number }) {
  if (!rows.length) return <p className="muted">No players yet.</p>
  return (
    <div className="table-wrap">
      <table className="league">
        <thead>
          <tr>
            <th>#</th>
            <th className="left">Player</th>
            <th title="Played">P</th>
            <th title="Won">W</th>
            <th title="Drawn">D</th>
            <th title="Lost">L</th>
            <th title="Goals for" className="hide-sm">GF</th>
            <th title="Goals against" className="hide-sm">GA</th>
            <th title="Goal difference">GD</th>
            <th title="Points">Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.playerId} className={i < qualifiers ? 'qualifies' : ''}>
              <td>{i + 1}</td>
              <td className="left">{r.name}</td>
              <td>{r.played}</td>
              <td>{r.won}</td>
              <td>{r.drawn}</td>
              <td>{r.lost}</td>
              <td className="hide-sm">{r.goalsFor}</td>
              <td className="hide-sm">{r.goalsAgainst}</td>
              <td>{r.goalDiff > 0 ? `+${r.goalDiff}` : r.goalDiff}</td>
              <td className="pts">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
