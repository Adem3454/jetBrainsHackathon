import { championIconUrl } from '../lib/data/champions'
import type { TeamId } from '../lib/domain/types'

interface Props {
  version: string
  championId: string
  championName: string
  gameNumber: number
  teamId: TeamId
  compact?: boolean
}

export function FearlessSeal({ version, championId, championName, gameNumber, teamId, compact = false }: Props) {
  return (
    <span
      className={`fearless-seal${compact ? ' fearless-seal-compact' : ''}`}
      title={`Fearless lock from game ${gameNumber}, Team ${teamId}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={championIconUrl(version, championId)} alt={championName} width={compact ? 32 : 64} height={compact ? 32 : 64} />
      <span className="lock-chip">G{gameNumber} · {teamId}</span>
      <span className="sr-only">Fearless lock from game {gameNumber}, Team {teamId}</span>
    </span>
  )
}