export const ROLES = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'] as const;
export const TEAM_IDS = ['team1', 'team2'] as const;
export const GAME_NUMBERS = [1, 2, 3, 4, 5] as const;

export type DraftMode = 'hard' | 'soft';
export type Side = 'blue' | 'red';
export type Role = (typeof ROLES)[number];
export type TeamId = (typeof TEAM_IDS)[number];
export type GameNumber = (typeof GAME_NUMBERS)[number];
export type BanSlot = 0 | 1 | 2 | 3 | 4;

export interface Champion {
  id: string;
  name: string;
}

export type ChampionSlot = Champion | null;
export type TeamPicks = Record<Role, ChampionSlot>;
export type GamePicks = Record<TeamId, TeamPicks>;
export type TeamBans = [ChampionSlot, ChampionSlot, ChampionSlot, ChampionSlot, ChampionSlot];
export type GameBans = Record<TeamId, TeamBans>;

export interface GameDraft {
  gameNumber: GameNumber;
  sideAssignment: Record<Side, TeamId>;
  picks: GamePicks;
  bans: GameBans;
  coachNotes: string;
}

export interface SeriesState {
  activeGame: GameNumber;
  draftMode: DraftMode;
  games: [GameDraft, GameDraft, GameDraft, GameDraft, GameDraft];
}