import type { Champion } from '../lib/data/champions'
import { championIconUrl } from '../lib/data/champions'
import { getLockedChampions } from '../lib/domain/series'
import type { SeriesState, TeamId } from '../lib/domain/types'
import { FearlessSeal } from './FearlessSeal'

interface Props {
  series: SeriesState
  pool: readonly string[]
  champions: Champion[]
  version: string
  names: Record<TeamId, string>
}

export function PoolStatus({ series, pool, champions, version, names }: Props) {
  const game = series.games[series.games.length - 1]
  const championNames = new Map(champions.map(champion => [champion.id, champion.name]))
  const used = [...new Set(game.actions.map(action => action.championId))]
  const lockedA = getLockedChampions(series, 'A').filter(id => pool.includes(id))
  const lockedB = getLockedChampions(series, 'B').filter(id => pool.includes(id))
  const lockedShared = getLockedChampions(series).filter(id => pool.includes(id))

  function availableCount(team: TeamId) {
    const locked = new Set(getLockedChampions(series, team))
    const currentGameUsed = new Set(used)
    return pool.filter(id => !locked.has(id) && !currentGameUsed.has(id)).length
  }

  const bothLocked = new Set(lockedA.filter(id => lockedB.includes(id)))
  const unavailableForAll = new Set(used)
  if (!series.rules.allowBanLockedChampions) {
    for (const id of bothLocked) unavailableForAll.add(id)
  }
  const remainingSteps = Math.max(0, series.rules.draftSequence.length - game.actions.length)
  const potentiallyAvailable = pool.filter(id => !unavailableForAll.has(id)).length

  function lockDetails(id: string, teamId?: TeamId) {
    for (const [gameIndex, pastGame] of series.games.slice(0, -1).entries()) {
      const action = pastGame.actions.find(candidate =>
        candidate.action === 'pick' &&
        candidate.championId === id &&
        (series.rules.fearlessMode === 'hard' || teamId === undefined || candidate.teamId === teamId),
      )
      if (action) return { gameNumber: gameIndex + 1, teamId: action.teamId }
    }
    return null
  }

  function championList(ids: readonly string[], teamId?: TeamId) {
    if (ids.length === 0) return <p className="muted">None</p>
    return (
      <ul className="pool-champion-list">
        {ids.map(id => {
          const name = championNames.get(id) ?? id
          const lock = lockDetails(id, teamId)
          return (
            <li key={id}>
              {lock ? (
                <FearlessSeal
                  compact
                  version={version}
                  championId={id}
                  championName={name}
                  gameNumber={lock.gameNumber}
                  teamId={lock.teamId}
                />
              ) : (
                <span className="pool-icon">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={championIconUrl(version, id)} alt="" width={32} height={32} />
                </span>
              )}
              <span>{name}</span>
            </li>
          )
        })}
      </ul>
    )
  }

  function usedChampionList(ids: readonly string[]) {
    if (ids.length === 0) return <p className="muted">None</p>
    return (
      <ul className="pool-champion-list">
        {ids.map(id => (
          <li key={id}>
            <span className="pool-icon">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={championIconUrl(version, id)} alt="" width={32} height={32} />
            </span>
            <span>{championNames.get(id) ?? id}</span>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <details className="panel pool-status">
      <summary>
        <span>Pool status</span>
        <span className="pool-size">{pool.length} champions</span>
      </summary>
      <div className="pool-content">
        <div className="pool-summary">
          <p>Champion pool · {pool.length}</p>
          <div className="pool-counts">
            {(['A', 'B'] as const).map(team => (
              <section className="pool-team" key={team}>
                <h3>{names[team]} · {team}</h3>
                <dl>
                  <div><dt>Locked</dt><dd>{getLockedChampions(series, team).filter(id => pool.includes(id)).length}</dd></div>
                  <div><dt>Available</dt><dd>{availableCount(team)}</dd></div>
                </dl>
              </section>
            ))}
          </div>
        </div>
        <div className="pool-used">
          <h3>Used this game ({used.length})</h3>
          {usedChampionList(used)}
        </div>
        <div className="pool-lock-groups">
          {series.rules.fearlessMode === 'hard' ? (
            <div>
              <h3>Shared Fearless locks ({lockedShared.length})</h3>
              {championList(lockedShared)}
            </div>
          ) : series.rules.fearlessMode === 'soft' && series.rules.seriesLength !== 1 ? (
            (['A', 'B'] as const).map(team => (
              <div key={team}>
                <h3>{names[team]} Fearless locks ({team === 'A' ? lockedA.length : lockedB.length})</h3>
                {championList(team === 'A' ? lockedA : lockedB, team)}
              </div>
            ))
          ) : <p>No Fearless locks.</p>}
        </div>
        {potentiallyAvailable < remainingSteps && (
          <p className="pool-warning" role="status">
            Pool warning: only {potentiallyAvailable} champions remain available for {remainingSteps} remaining draft steps.
          </p>
        )}
      </div>
    </details>
  )
}