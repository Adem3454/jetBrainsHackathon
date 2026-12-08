import type { ReactNode } from 'react'
import type { Champion } from '../lib/data/champions'
import { championIconUrl } from '../lib/data/champions'
import type { Action, SeriesState, Side, TeamId } from '../lib/domain/types'
import { getActionSlotNumbers } from '../lib/presentation/draftSlotNumbers'

interface Props {
  series: SeriesState
  names: Record<TeamId, string>
  champions: Champion[]
  version: string
  children: ReactNode
}

export function DraftBoard({ series, names, champions, version, children }: Props) {
  const game = series.games[series.games.length - 1]
  const currentIndex = game.actions.length
  const step = series.rules.draftSequence[currentIndex]
  const slotNumbers = getActionSlotNumbers(series.rules.draftSequence)
  const championNames = new Map(champions.map(champion => [champion.id, champion.name]))
  const teamForSide = (side: Side): TeamId => game.sides.A === side ? 'A' : 'B'

  function slots(side: Side, action: Action) {
    return series.rules.draftSequence.flatMap((draftStep, index) => {
      if (draftStep.side !== side || draftStep.action !== action) return []
      const chosen = game.actions[index]
      const name = chosen && (championNames.get(chosen.championId) ?? chosen.championId)
      const current = index === currentIndex
      const slotNumber = slotNumbers[index]
      return [
        <li
          key={index}
          className={`slot slot-${action}${chosen ? ' slot-filled' : ''}${current ? ' slot-current' : ''}`}
          aria-label={chosen ? `${name}, ${action} ${slotNumber}` : `Empty ${action} slot ${slotNumber}`}
        >
          <span className="slot-number" aria-hidden="true">{slotNumber}</span>
          {chosen ? (
            <>
              {action === 'pick' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="pick-art"
                  src={`https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${encodeURIComponent(chosen.championId)}_0.jpg`}
                  alt={name}
                  width={112}
                  height={72}
                  onError={event => {
                    const fallback = championIconUrl(version, chosen.championId)
                    if (event.currentTarget.src !== fallback) {
                      event.currentTarget.dataset.fallback = 'true'
                      event.currentTarget.src = fallback
                    }
                  }}
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={championIconUrl(version, chosen.championId)} alt={name} width={40} height={40} />
              )}
              <span className="slot-name">{name}</span>
            </>
          ) : <span className="slot-empty">{current ? `Current ${action}` : action}</span>}
        </li>,
      ]
    })
  }

  const gameNumber = series.games.length
  const currentTeam = step ? teamForSide(step.side) : null

  return (
    <section className="board" aria-label="Draft board">
      <header className="board-header">
        <div className="board-heading">
          <h2>{names.A} {series.wins.A} - {series.wins.B} {names.B}</h2>
          <p>Game {gameNumber} of {series.rules.seriesLength} · Fearless mode: {series.rules.fearlessMode[0].toUpperCase()}{series.rules.fearlessMode.slice(1)}</p>
        </div>
        <p className="score" aria-label={`Series score: ${names.A} ${series.wins.A}, ${names.B} ${series.wins.B}`}>
          Best of {series.rules.seriesLength}
        </p>
      </header>
      <ol className="game-strip" aria-label="Games in this series">
        {Array.from({ length: series.rules.seriesLength }, (_, index) => {
          const number = index + 1
          const status = number === gameNumber ? 'Current' : number < gameNumber ? 'Complete' : 'Upcoming'
          return (
            <li className={number === gameNumber ? 'game-current' : ''} key={number}>
              <span aria-current={number === gameNumber ? 'step' : undefined}>Game {number}</span>
              <small>{status}</small>
            </li>
          )
        })}
      </ol>
      {step && currentTeam && (
        <p className={`turn turn-${step.side}`} role="status">
          Current step: {step.side === 'blue' ? 'Blue' : 'Red'} side {step.action === 'ban' ? 'bans' : 'picks'} · {names[currentTeam]}
        </p>
      )}
      <div className="board-columns">
        {(['blue', 'red'] as const).map(side => (
          <section
            className={`side side-${side}${step?.side === side ? ' side-current' : ''}`}
            key={side}
            aria-label={`${names[teamForSide(side)]}, ${side} side`}
          >
            <header className="side-heading">
              <h3>{names[teamForSide(side)]}</h3>
              <p>{side === 'blue' ? 'Blue' : 'Red'} side</p>
            </header>
            <div className="side-group">
              <h4>Bans</h4>
              <ol className="slots ban-slots">{slots(side, 'ban')}</ol>
            </div>
            <div className="side-group">
              <h4>Picks</h4>
              <ol className="slots pick-slots">{slots(side, 'pick')}</ol>
            </div>
          </section>
        ))}
        <div className="board-center">{children}</div>
      </div>
    </section>
  )
}