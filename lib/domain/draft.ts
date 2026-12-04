import type { ChampionId, GameState, Result, RuleSet, TeamId } from './types'

export function teamOnSide(game: GameState, side: 'blue' | 'red'): TeamId {
  return game.sides.A === side ? 'A' : 'B'
}

export function applyDraftAction(
  game: GameState,
  rules: RuleSet,
  championPool: readonly ChampionId[],
  lockedChampions: readonly ChampionId[],
  championId: ChampionId,
): Result<GameState> {
  const step = rules.draftSequence[game.actions.length]
  if (!step) return { ok: false, error: 'DRAFT_COMPLETE' }
  if (!championPool.includes(championId)) return { ok: false, error: 'CHAMPION_NOT_IN_POOL' }
  if (game.actions.some(action => action.championId === championId)) {
    return { ok: false, error: 'CHAMPION_ALREADY_USED_THIS_GAME' }
  }
  if (lockedChampions.includes(championId) && (step.action === 'pick' || !rules.allowBanLockedChampions)) {
    return { ok: false, error: 'CHAMPION_LOCKED' }
  }
  return {
    ok: true,
    value: {
      ...game,
      actions: [...game.actions, { ...step, teamId: teamOnSide(game, step.side), championId }],
    },
  }
}