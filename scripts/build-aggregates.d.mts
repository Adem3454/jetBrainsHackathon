import type { CsvRecord } from './probe-grid.mjs'

export interface LeagueChampionAggregate {
  champion: string
  picks: number
  bans: number
  wins_when_picked: number
  games: number
  counts_by_side: { blue: number; red: number }
}

export interface TeamChampionAggregate {
  champion: string
  picks?: number
  wins?: number
  bans_made_by_team?: number
  bans_made_against_team?: number
  picks_game_1?: number
  picks_later_games?: number
  blue_pick_1?: number
  bans_in_first_ban_phase?: number
}

export interface TeamAggregate {
  team_id: string
  name: string
  games: number
  series: number
  wins: number
  blue_games: number
  red_games: number
  champions: TeamChampionAggregate[]
}

export interface ScopeAggregate {
  games: number
  series: number
  draft_coverage: {
    games_with_final_full_state: number
    games_with_draft_actions: number
    games_with_structured_draft: number
    games_missing_final_full_state: number
  }
  league: {
    champions: LeagueChampionAggregate[]
    loser_next_game_side: { blue: number; red: number }
  }
  teams: TeamAggregate[]
}

export interface AggregateDocument {
  metadata: {
    script_version: string
    scopes: string[]
    scope_counts: Record<'2026' | 'all', { games: number; series: number }>
    license_note: string
  }
  scopes: Record<'2026' | 'all', ScopeAggregate>
}

export function createAggregateBuilder(input: {
  games: CsvRecord[]
  rosters: CsvRecord[]
  teams: CsvRecord[]
  characters: CsvRecord[]
}): {
  hasEligibleSeries(seriesId: string): boolean
  hasEligibleSession(seriesId: string, sessionNumber: string): boolean
  addFinalState(seriesId: string, sessionNumber: string, finalState: unknown): void
  finalize(): AggregateDocument
}