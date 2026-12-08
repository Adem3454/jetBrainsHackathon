import { useMemo, useState } from 'react'
import type { Champion } from '../lib/data/champions'
import { championIconUrl } from '../lib/data/champions'
import { getAvailableChampions } from '../lib/domain/series'
import type { ChampionId, SeriesState, TeamId } from '../lib/domain/types'
import { FearlessSeal } from './FearlessSeal'

interface Props {
  champions: Champion[]
  version: string
  series: SeriesState
  selected: ChampionId | null
  onSelect: (id: ChampionId) => void
  onConfirm: () => void
}

export function ChampionGrid({ champions, version, series, selected, onSelect, onConfirm }: Props) {
  const [search, setSearch] = useState('')
  const available = useMemo(() => new Set(getAvailableChampions(series)), [series])
  const game = series.games[series.games.length - 1]
  const step = series.rules.draftSequence[game.actions.length]
  const activeTeam = step ? (game.sides.A === step.side ? 'A' : 'B') : null
  const used = useMemo(() => new Map(game.actions.map(action => [action.championId, action.action] as const)), [game])
  const lockDetails = useMemo(() => {
    const locks = new Map<ChampionId, { gameNumber: number; teamId: TeamId }>()
    if (series.rules.fearlessMode === 'off' || series.rules.seriesLength === 1 || !activeTeam) return locks

    series.games.slice(0, -1).forEach((pastGame, gameIndex) => {
      for (const action of pastGame.actions) {
        if (action.action !== 'pick') continue
        if (series.rules.fearlessMode === 'soft' && action.teamId !== activeTeam) continue
        if (!locks.has(action.championId)) {
          locks.set(action.championId, { gameNumber: gameIndex + 1, teamId: action.teamId })
        }
      }
    })
    return locks
  }, [activeTeam, series])
  const filtered = useMemo(
    () => champions.filter(champion => champion.name.toLowerCase().includes(search.trim().toLowerCase())),
    [champions, search],
  )
  const selectedName = champions.find(champion => champion.id === selected)?.name

  return (
    <section className="panel champions" aria-labelledby="champions-heading">
      <div className="champions-header">
        <h2 id="champions-heading">Champions</h2>
        <label className="search-label">
          Search champions
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by name" />
        </label>
      </div>
      <div className="champion-grid-scroller">
        {filtered.length === 0 && <p className="no-champions">No champions found.</p>}
        <div className="champion-grid">
          {filtered.map(champion => {
            const legal = available.has(champion.id)
            const usedAction = used.get(champion.id)
            const isUsed = usedAction !== undefined
            const isLocked = !legal && !isUsed
            const lock = isLocked ? lockDetails.get(champion.id) : undefined
            const state = isUsed ? ' champion-used' : ''
            const locked = isLocked ? ' champion-locked' : ''
            const selectedClass = selected === champion.id ? ' champion-selected' : ''

            return (
              <button
                className={`champion${state}${locked}${selectedClass}`}
                type="button"
                key={champion.id}
                disabled={!legal}
                aria-pressed={selected === champion.id}
                onClick={() => onSelect(champion.id)}
              >
                {lock ? (
                  <FearlessSeal
                    version={version}
                    championId={champion.id}
                    championName={champion.name}
                    gameNumber={lock.gameNumber}
                    teamId={lock.teamId}
                  />
                ) : (
                  <span className="champion-art">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={championIconUrl(version, champion.id)} alt={champion.name} width={64} height={64} loading="lazy" />
                  </span>
                )}
                <span className="champion-name">{champion.name}</span>
                {usedAction && <small className="champion-state">{usedAction === 'ban' ? 'banned this game' : 'picked this game'}</small>}
                {!isUsed && isLocked && <small className="champion-state">locked (Fearless)</small>}
              </button>
            )
          })}
        </div>
        <div className="confirm-row">
          <span>{selectedName ? `Selected: ${selectedName}` : 'Select a champion'}</span>
          <button className="button-primary" type="button" onClick={onConfirm} disabled={!selected || !available.has(selected)}>
            Confirm pick
          </button>
        </div>
      </div>
    </section>
  )
}