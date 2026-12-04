import { create } from 'zustand';
import {
  GAME_NUMBERS,
  ROLES,
  TEAM_IDS,
  type ChampionSlot,
  type DraftMode,
  type GameDraft,
  type GameNumber,
  type SeriesState,
  type TeamId,
} from '../types/draft.ts';

export interface DraftStore extends SeriesState {
  setActiveGame: (gameNumber: number) => void;
  setDraftMode: (mode: DraftMode) => void;
  toggleDraftMode: () => void;
  swapSides: (gameNumber?: number) => void;
  setPick: (teamId: TeamId, role: (typeof ROLES)[number], champion: ChampionSlot, gameNumber?: number) => void;
  setBan: (teamId: TeamId, slot: number, champion: ChampionSlot, gameNumber?: number) => void;
  setCoachNotes: (notes: string, gameNumber?: number) => void;
  getLockedChampionIds: (teamId: TeamId, gameNumber?: number) => string[];
}

function isGameNumber(gameNumber: number): gameNumber is GameNumber {
  return Number.isInteger(gameNumber) && GAME_NUMBERS.includes(gameNumber as GameNumber);
}

function isBanSlot(slot: number): slot is 0 | 1 | 2 | 3 | 4 {
  return Number.isInteger(slot) && slot >= 0 && slot < 5;
}

function createEmptyPicks(): GameDraft['picks'] {
  const emptyTeamPicks = () => ({ TOP: null, JUNGLE: null, MID: null, ADC: null, SUPPORT: null });
  return { team1: emptyTeamPicks(), team2: emptyTeamPicks() };
}

function createEmptyBans(): GameDraft['bans'] {
  const emptyTeamBans = (): GameDraft['bans']['team1'] => [null, null, null, null, null];
  return { team1: emptyTeamBans(), team2: emptyTeamBans() };
}

function createGameDraft(gameNumber: GameNumber): GameDraft {
  return {
    gameNumber,
    sideAssignment: { blue: 'team1', red: 'team2' },
    picks: createEmptyPicks(),
    bans: createEmptyBans(),
    coachNotes: '',
  };
}

export function createInitialSeriesState(): SeriesState {
  return {
    activeGame: 1,
    draftMode: 'hard',
    games: GAME_NUMBERS.map(createGameDraft) as SeriesState['games'],
  };
}

export function selectLockedChampionIds(
  state: Pick<SeriesState, 'activeGame' | 'draftMode' | 'games'>,
  teamId: TeamId,
  gameNumber: number = state.activeGame,
): string[] {
  if (!isGameNumber(gameNumber)) {
    return [];
  }

  const lockedChampionIds = new Set<string>();
  const priorGames = state.games.slice(0, gameNumber - 1);

  for (const game of priorGames) {
    const teamsToCheck = state.draftMode === 'hard' ? TEAM_IDS : [teamId];

    for (const previousTeamId of teamsToCheck) {
      for (const role of ROLES) {
        const champion = game.picks[previousTeamId][role];
        if (champion) {
          lockedChampionIds.add(champion.id);
        }
      }
    }
  }

  return [...lockedChampionIds];
}

function replaceGame(
  games: SeriesState['games'],
  gameNumber: GameNumber,
  update: (game: GameDraft) => GameDraft,
): SeriesState['games'] {
  const nextGames = [...games] as SeriesState['games'];
  nextGames[gameNumber - 1] = update(games[gameNumber - 1]);
  return nextGames;
}

export const useDraftStore = create<DraftStore>()((set, get) => ({
  ...createInitialSeriesState(),

  setActiveGame: (gameNumber) => {
    if (isGameNumber(gameNumber)) {
      set({ activeGame: gameNumber });
    }
  },

  setDraftMode: (draftMode) => set({ draftMode }),

  toggleDraftMode: () =>
    set((state) => ({ draftMode: state.draftMode === 'hard' ? 'soft' : 'hard' })),

  swapSides: (requestedGameNumber) =>
    set((state) => {
      const gameNumber = requestedGameNumber ?? state.activeGame;
      if (!isGameNumber(gameNumber)) {
        return state;
      }

      return {
        games: replaceGame(state.games, gameNumber, (game) => ({
          ...game,
          sideAssignment: {
            blue: game.sideAssignment.red,
            red: game.sideAssignment.blue,
          },
        })),
      };
    }),

  setPick: (teamId, role, champion, requestedGameNumber) =>
    set((state) => {
      const gameNumber = requestedGameNumber ?? state.activeGame;
      if (!isGameNumber(gameNumber)) {
        return state;
      }

      const game = state.games[gameNumber - 1];
      if (champion) {
        const lockedIds = selectLockedChampionIds(state, teamId, gameNumber);
        const isLocked = lockedIds.includes(champion.id);
        const isAlreadyPicked = TEAM_IDS.some((pickedTeamId) =>
          ROLES.some((pickedRole) => {
            if (pickedTeamId === teamId && pickedRole === role) {
              return false;
            }
            return game.picks[pickedTeamId][pickedRole]?.id === champion.id;
          }),
        );

        if (isLocked || isAlreadyPicked) {
          return state;
        }
      }

      return {
        games: replaceGame(state.games, gameNumber, (currentGame) => ({
          ...currentGame,
          picks: {
            ...currentGame.picks,
            [teamId]: { ...currentGame.picks[teamId], [role]: champion },
          },
        })),
      };
    }),

  setBan: (teamId, slot, champion, requestedGameNumber) =>
    set((state) => {
      const gameNumber = requestedGameNumber ?? state.activeGame;
      if (!isGameNumber(gameNumber) || !isBanSlot(slot)) {
        return state;
      }

      return {
        games: replaceGame(state.games, gameNumber, (game) => {
          const teamBans = [...game.bans[teamId]] as GameDraft['bans']['team1'];
          teamBans[slot] = champion;
          return {
            ...game,
            bans: { ...game.bans, [teamId]: teamBans },
          };
        }),
      };
    }),

  setCoachNotes: (notes, requestedGameNumber) =>
    set((state) => {
      const gameNumber = requestedGameNumber ?? state.activeGame;
      if (!isGameNumber(gameNumber)) {
        return state;
      }

      return {
        games: replaceGame(state.games, gameNumber, (game) => ({ ...game, coachNotes: notes })),
      };
    }),

  getLockedChampionIds: (teamId, gameNumber) => {
    const state = get();
    return selectLockedChampionIds(state, teamId, gameNumber);
  },
}));