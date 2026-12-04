export type ChampionId = string
export type TeamId = 'A' | 'B'
export type Side = 'blue' | 'red'
export type Action = 'ban' | 'pick'
export type SideAssignment = Readonly<Record<TeamId, Side>>

export interface DraftStep {
  readonly side: Side
  readonly action: Action
}

export interface DraftAction extends DraftStep {
  readonly teamId: TeamId
  readonly championId: ChampionId
}

export interface GameState {
  readonly sides: SideAssignment
  readonly actions: readonly DraftAction[]
  readonly winner?: TeamId
}

export type DraftError =
  | 'CHAMPION_NOT_IN_POOL'
  | 'CHAMPION_LOCKED'
  | 'CHAMPION_ALREADY_USED_THIS_GAME'
  | 'DRAFT_COMPLETE'
  | 'GAME_NOT_COMPLETE'
  | 'SERIES_COMPLETE'

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DraftError }

export interface RuleSet {
  readonly seriesLength: 1 | 3 | 5
  readonly fearlessMode: 'off' | 'soft' | 'hard'
  readonly draftSequence: readonly DraftStep[]
  readonly allowBanLockedChampions: boolean
  readonly sidePolicy: (previousGame: GameState, winner: TeamId) => SideAssignment
}

export interface SeriesState {
  readonly rules: RuleSet
  readonly championPool: readonly ChampionId[]
  readonly games: readonly GameState[]
  readonly wins: Readonly<Record<TeamId, number>>
  readonly complete: boolean
}