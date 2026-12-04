import { applyDraftAction, teamOnSide } from './draft'
import type { ChampionId, GameState, Result, RuleSet, SeriesState, SideAssignment, TeamId } from './types'

export function createSeries(rules: RuleSet, championPool: readonly ChampionId[]): SeriesState {
  return {
    rules: { ...rules, draftSequence: rules.draftSequence.map(step => ({ ...step })) },
    championPool: [...new Set(championPool)],
    games: [{ sides: { A: 'blue', B: 'red' }, actions: [] }],
    wins: { A: 0, B: 0 },
    complete: false,
  }
}

export function getLockedChampions(series: SeriesState, teamId?: TeamId): ChampionId[] {
  if (series.rules.fearlessMode === 'off' || series.rules.seriesLength === 1) return []
  const champions = series.games.slice(0, -1).flatMap(game =>
    game.actions.filter(action =>
      action.action === 'pick' &&
      (series.rules.fearlessMode === 'hard' || teamId === undefined || action.teamId === teamId),
    ).map(action => action.championId),
  )
  return [...new Set(champions)]
}

function getLockedChampionsForStep(series: SeriesState, game: GameState, step: RuleSet['draftSequence'][number]): ChampionId[] {
  if (step.action === 'pick') {
    return getLockedChampions(series, teamOnSide(game, step.side))
  }
  const lockedByA = new Set(getLockedChampions(series, 'A'))
  return getLockedChampions(series, 'B').filter(champion => lockedByA.has(champion))
}

export function applyAction(series: SeriesState, championId: ChampionId): Result<SeriesState> {
  if (series.complete) return { ok: false, error: 'SERIES_COMPLETE' }
  const game = series.games[series.games.length - 1]
  const step = series.rules.draftSequence[game.actions.length]
  if (!step) return { ok: false, error: 'DRAFT_COMPLETE' }
  const locked = getLockedChampionsForStep(series, game, step)
  const result = applyDraftAction(game, series.rules, series.championPool, locked, championId)
  if (!result.ok) return result
  return { ok: true, value: { ...series, games: [...series.games.slice(0, -1), result.value] } }
}

export function getAvailableChampions(series: SeriesState): ChampionId[] {
  if (series.complete) return []
  const game = series.games[series.games.length - 1]
  const step = series.rules.draftSequence[game.actions.length]
  if (!step) return []
  const locked = new Set(getLockedChampionsForStep(series, game, step))
  const used = new Set(game.actions.map(action => action.championId))
  return series.championPool.filter(champion =>
    !used.has(champion) && (step.action === 'ban' && series.rules.allowBanLockedChampions || !locked.has(champion)),
  )
}

export function recordGameResult(series: SeriesState, winner: TeamId, nextSides?: SideAssignment): Result<SeriesState> {
  if (series.complete) return { ok: false, error: 'SERIES_COMPLETE' }
  const game = series.games[series.games.length - 1]
  if (game.actions.length < series.rules.draftSequence.length) return { ok: false, error: 'GAME_NOT_COMPLETE' }
  const finishedGame: GameState = { ...game, winner }
  const wins = { ...series.wins, [winner]: series.wins[winner] + 1 }
  const complete = wins[winner] > series.rules.seriesLength / 2
  const games = [...series.games.slice(0, -1), finishedGame]
  if (!complete) {
    const sides = nextSides ?? series.rules.sidePolicy(finishedGame, winner)
    games.push({ sides: { ...sides }, actions: [] })
  }
  return { ok: true, value: { ...series, wins, complete, games } }
}