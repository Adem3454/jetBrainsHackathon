import { describe, expect, it, vi } from 'vitest'
import { applyDraftAction, teamOnSide } from '../../lib/domain/draft'
import { defaultDraftSequence, defaultRules, loserGetsBlue } from '../../lib/domain/rules'
import { applyAction, createSeries, getAvailableChampions, getLockedChampions, recordGameResult } from '../../lib/domain/series'
import type { GameState, Result, RuleSet, SeriesState, Side, TeamId } from '../../lib/domain/types'

const pool = Array.from({ length: 80 }, (_, index) => `champion-${index + 1}`)

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Unexpected domain error: ${result.error}`)
  return result.value
}

function playDraft(series: SeriesState): SeriesState {
  let state = series
  while (state.games[state.games.length - 1].actions.length < state.rules.draftSequence.length) {
    const champion = getAvailableChampions(state)[0]
    if (!champion) throw new Error('No champion available to complete draft')
    state = value(applyAction(state, champion))
  }
  return state
}

function advanceToPick(series: SeriesState, reserved: readonly string[] = []): SeriesState {
  let state = series
  while (state.rules.draftSequence[state.games[state.games.length - 1].actions.length]?.action === 'ban') {
    const champion = getAvailableChampions(state).find(id => !reserved.includes(id))
    if (!champion) throw new Error('No champion available for ban')
    state = value(applyAction(state, champion))
  }
  return state
}

function gameTwo(rules: RuleSet = defaultRules): SeriesState {
  return value(recordGameResult(playDraft(createSeries(rules, pool)), 'A'))
}

describe('default draft rules', () => {
  it('uses the exact 20-step sequence and records the acting team', () => {
    const steps = [
      ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
      ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
      ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'],
      ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
    ] as const
    expect(defaultDraftSequence).toEqual(steps.map(([side, action]) => ({ side, action })))
    const finished = playDraft(createSeries(defaultRules, pool))
    expect(finished.games[0].actions).toEqual(steps.map(([side, action], index) => ({
      side, action, teamId: side === 'blue' ? 'A' : 'B', championId: pool[index],
    })))
    expect(finished.games[0].actions.filter(action => action.action === 'pick')).toHaveLength(10)
    expect(finished.games[0].actions.filter(action => action.action === 'ban')).toHaveLength(10)
    expect(finished.complete).toBe(false)
    expect(getAvailableChampions(finished)).toEqual([])
  })

  it('maps sides to team identities and gives the loser blue', () => {
    const game: GameState = { sides: { A: 'red', B: 'blue' }, actions: [] }
    expect(teamOnSide(game, 'blue')).toBe('B')
    expect(teamOnSide(game, 'red')).toBe('A')
    expect(loserGetsBlue(game, 'A')).toEqual({ A: 'red', B: 'blue' })
    expect(loserGetsBlue(game, 'B')).toEqual({ A: 'blue', B: 'red' })
  })
})

describe('validation and availability', () => {
  it('rejects unknown and already-used champions, preserving error precedence', () => {
    const start = createSeries(defaultRules, pool)
    expect(applyAction(start, 'missing')).toEqual({ ok: false, error: 'CHAMPION_NOT_IN_POOL' })
    const next = value(applyAction(start, pool[0]))
    expect(applyAction(next, pool[0])).toEqual({ ok: false, error: 'CHAMPION_ALREADY_USED_THIS_GAME' })
    expect(getAvailableChampions(next)).not.toContain(pool[0])
    expect(getAvailableChampions(next)).toEqual(pool.slice(1))
    expect(applyDraftAction(next.games[0], defaultRules, [], [pool[0]], pool[0]))
      .toEqual({ ok: false, error: 'CHAMPION_NOT_IN_POOL' })
    expect(applyDraftAction(next.games[0], defaultRules, pool, [pool[0]], pool[0]))
      .toEqual({ ok: false, error: 'CHAMPION_ALREADY_USED_THIS_GAME' })
  })

  it('rejects a result before the draft ends and actions after it ends', () => {
    const start = createSeries(defaultRules, pool)
    expect(recordGameResult(start, 'A')).toEqual({ ok: false, error: 'GAME_NOT_COMPLETE' })
    const finished = playDraft(start)
    expect(applyAction(finished, 'missing')).toEqual({ ok: false, error: 'DRAFT_COMPLETE' })
    expect(applyDraftAction(finished.games[0], defaultRules, pool, [], 'missing'))
      .toEqual({ ok: false, error: 'DRAFT_COMPLETE' })
  })

  it('deduplicates the pool in order and reports no choices when it is exhausted', () => {
    const start = createSeries(defaultRules, [pool[0], pool[1], pool[0]])
    expect(start.championPool).toEqual([pool[0], pool[1]])
    const exhausted = value(applyAction(value(applyAction(start, pool[0])), pool[1]))
    expect(getAvailableChampions(exhausted)).toEqual([])
    expect(recordGameResult(exhausted, 'A')).toEqual({ ok: false, error: 'GAME_NOT_COMPLETE' })
  })

  it.each([false, true])('enforces locked bans with allowBanLockedChampions=%s', allowBanLockedChampions => {
    const state = gameTwo({ ...defaultRules, allowBanLockedChampions })
    const locked = state.games[0].actions.find(action => action.action === 'pick')!.championId
    expect(getAvailableChampions(state).includes(locked)).toBe(allowBanLockedChampions)
    if (allowBanLockedChampions) {
      const afterBan = value(applyAction(state, locked))
      expect(afterBan.games[1].actions[0]).toMatchObject({ action: 'ban', championId: locked })
      expect(getAvailableChampions(afterBan)).not.toContain(locked)
    } else {
      expect(applyAction(state, locked)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
    }
    const atPick = advanceToPick(state, [locked])
    expect(getAvailableChampions(atPick)).not.toContain(locked)
    expect(applyAction(atPick, locked)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
  })
})

describe('fearless locks', () => {
  it('hard-locks both teams’ picks after a side swap but never carries bans', () => {
    const state = gameTwo()
    const first = state.games[0]
    const picks = first.actions.filter(action => action.action === 'pick').map(action => action.championId)
    const bans = first.actions.filter(action => action.action === 'ban').map(action => action.championId)
    expect(state.games[1].sides).toEqual({ A: 'red', B: 'blue' })
    expect(getLockedChampions(state)).toEqual(picks)
    expect(getLockedChampions(state, 'A')).toEqual(picks)
    expect(getLockedChampions(state, 'B')).toEqual(picks)
    expect(getAvailableChampions(state)).toEqual(pool.filter(id => !picks.includes(id)))
    for (const ban of bans) expect(getAvailableChampions(state)).toContain(ban)
    for (const pick of picks) expect(applyAction(state, pick)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
  })

  it('soft-locks by team identity rather than side, including bans and availability', () => {
    const state = gameTwo({ ...defaultRules, fearlessMode: 'soft' })
    const first = state.games[0]
    const aPicks = first.actions.filter(action => action.action === 'pick' && action.teamId === 'A').map(action => action.championId)
    const bPicks = first.actions.filter(action => action.action === 'pick' && action.teamId === 'B').map(action => action.championId)
    expect(aPicks).toHaveLength(5)
    expect(bPicks).toHaveLength(5)
    expect(getLockedChampions(state, 'A')).toEqual(aPicks)
    expect(getLockedChampions(state, 'B')).toEqual(bPicks)
    expect(getLockedChampions(state)).toEqual(first.actions.filter(action => action.action === 'pick').map(action => action.championId))
    expect(state.games[1].sides).toEqual({ A: 'red', B: 'blue' })
    const bannedOwnLock = value(applyAction(state, bPicks[0]))
    expect(bannedOwnLock.games[1].actions[0]).toMatchObject({ teamId: 'B', action: 'ban', championId: bPicks[0] })
    expect(getAvailableChampions(state)).toContain(bPicks[0])
    expect(getAvailableChampions(state)).toContain(aPicks[0])
    const bannedOpponentPick = value(applyAction(state, aPicks[0]))
    expect(bannedOpponentPick.games[1].actions[0]).toMatchObject({ teamId: 'B', action: 'ban' })
    const atPick = advanceToPick(state, [aPicks[0], bPicks[0]])
    expect(applyAction(atPick, bPicks[0])).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
    const picked = value(applyAction(atPick, aPicks[0]))
    expect(picked.games[1].actions[6]).toMatchObject({ teamId: 'B', action: 'pick', championId: aPicks[0] })
    expect(getAvailableChampions(picked)).not.toContain(aPicks[1])
    expect(getAvailableChampions(picked)).toContain(bPicks[1])
    expect(applyAction(picked, aPicks[1])).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
    expect(value(applyAction(picked, bPicks[1])).games[1].actions[7].teamId).toBe('A')
  })

  it('allows banning a soft lock while restricting picks to the opponent', () => {
    const rules = { ...defaultRules, fearlessMode: 'soft' as const }
    const firstGame = playDraft(createSeries(rules, pool))
    const x = firstGame.games[0].actions.find(action => action.action === 'pick' && action.teamId === 'A')!.championId

    const nextWithAOnBlue = value(recordGameResult(firstGame, 'A', { A: 'blue', B: 'red' }))
    const bannedByA = value(applyAction(nextWithAOnBlue, x))
    expect(bannedByA.games[1].actions[0]).toMatchObject({ teamId: 'A', action: 'ban', championId: x })

    const aPickTurn = advanceToPick(nextWithAOnBlue, [x])
    expect(teamOnSide(aPickTurn.games[1], 'blue')).toBe('A')
    expect(applyAction(aPickTurn, x)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })

    const nextWithBOnBlue = value(recordGameResult(firstGame, 'A', { A: 'red', B: 'blue' }))
    const bPickTurn = advanceToPick(nextWithBOnBlue, [x])
    expect(teamOnSide(bPickTurn.games[1], 'blue')).toBe('B')
    const pickedByB = value(applyAction(bPickTurn, x))
    expect(pickedByB.games[1].actions[6]).toMatchObject({ teamId: 'B', action: 'pick', championId: x })
  })

  it('rejects bans of soft locks shared by both teams unless overridden', () => {
    const prepareGameThree = (allowBanLockedChampions: boolean) => {
      const rules = { ...defaultRules, fearlessMode: 'soft' as const, allowBanLockedChampions }
      let state = value(recordGameResult(playDraft(createSeries(rules, pool)), 'A'))
      const x = state.games[0].actions.find(action => action.action === 'pick' && action.teamId === 'A')!.championId
      state = advanceToPick(state, [x])
      state = value(applyAction(state, x))
      state = playDraft(state)
      state = value(recordGameResult(state, 'B'))
      return { state, x }
    }

    const { state, x } = prepareGameThree(false)
    expect(getLockedChampions(state, 'A')).toContain(x)
    expect(getLockedChampions(state, 'B')).toContain(x)
    expect(applyAction(state, x)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })

    const override = prepareGameThree(true)
    expect(getAvailableChampions(override.state)).toContain(override.x)
    expect(value(applyAction(override.state, override.x)).games[2].actions[0])
      .toMatchObject({ action: 'ban', championId: override.x })
  })

  it('rejects bans and picks of hard locks for either team', () => {
    const firstGame = playDraft(createSeries(defaultRules, pool))
    const x = firstGame.games[0].actions.find(action => action.action === 'pick')!.championId

    for (const sides of [{ A: 'blue', B: 'red' }, { A: 'red', B: 'blue' }] as const) {
      const state = value(recordGameResult(firstGame, 'A', sides))
      const banTeam = sides.A === 'blue' ? 'A' : 'B'
      expect(state.games[1].sides).toEqual(sides)
      expect(applyAction(state, x)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })

      const pickTurn = advanceToPick(state, [x])
      expect(teamOnSide(pickTurn.games[1], 'blue')).toBe(banTeam)
      expect(applyAction(pickTurn, x)).toEqual({ ok: false, error: 'CHAMPION_LOCKED' })
    }
  })

  it('deduplicates soft locks when both teams pick the same champion in different games', () => {
    let state = gameTwo({ ...defaultRules, fearlessMode: 'soft' })
    const shared = state.games[0].actions.find(action => action.action === 'pick' && action.teamId === 'A')!.championId
    state = advanceToPick(state, [shared])
    state = value(applyAction(state, shared))
    state = playDraft(state)
    state = value(recordGameResult(state, 'B'))
    expect(getLockedChampions(state, 'A')).toContain(shared)
    expect(getLockedChampions(state, 'B')).toContain(shared)
    expect(getLockedChampions(state).filter(champion => champion === shared)).toHaveLength(1)
  })

  it.each(['off', 'hard', 'soft'] as const)('does not lock in BO1 with %s mode', fearlessMode => {
    const state = playDraft(createSeries({ ...defaultRules, seriesLength: 1, fearlessMode }, pool))
    expect(getLockedChampions(state)).toEqual([])
    const done = value(recordGameResult(state, 'A'))
    expect(getLockedChampions(done, 'A')).toEqual([])
    expect(done.complete).toBe(true)
  })

  it('does not carry locks in off mode across games', () => {
    const state = gameTwo({ ...defaultRules, fearlessMode: 'off' })
    expect(getLockedChampions(state)).toEqual([])
    expect(getLockedChampions(state, 'A')).toEqual([])
    expect(getAvailableChampions(state)).toEqual(pool)
    const previouslyPicked = state.games[0].actions.find(action => action.action === 'pick')!.championId
    const atPick = advanceToPick(state, [previouslyPicked])
    expect(value(applyAction(atPick, previouslyPicked)).games[1].actions[6].championId).toBe(previouslyPicked)
  })

  it('accumulates 40 distinct hard locks before game five and excludes current picks', () => {
    let state = createSeries(defaultRules, pool)
    for (const winner of ['A', 'B', 'A', 'B'] as const) {
      const before = getLockedChampions(state)
      state = playDraft(state)
      expect(getLockedChampions(state)).toEqual(before)
      state = value(recordGameResult(state, winner))
    }
    expect(state.wins).toEqual({ A: 2, B: 2 })
    expect(state.games).toHaveLength(5)
    const picks = state.games.slice(0, 4).flatMap(game => game.actions.filter(action => action.action === 'pick').map(action => action.championId))
    expect(new Set(picks).size).toBe(40)
    expect(getLockedChampions(state)).toEqual(picks)
    expect(getAvailableChampions(state)).toEqual(pool.filter(id => !picks.includes(id)))
  })
})

describe('series transitions', () => {
  it.each([
    { length: 3 as const, winners: ['A', 'B', 'A'] as TeamId[], finalWins: { A: 2, B: 1 } },
    { length: 5 as const, winners: ['A', 'B', 'A', 'B', 'A'] as TeamId[], finalWins: { A: 3, B: 2 } },
    { length: 3 as const, winners: ['B', 'B'] as TeamId[], finalWins: { A: 0, B: 2 } },
  ])('finishes BO$length at a majority', ({ length, winners, finalWins }) => {
    let state = createSeries({ ...defaultRules, seriesLength: length }, pool)
    winners.forEach((winner, index) => {
      state = playDraft(state)
      state = value(recordGameResult(state, winner))
      expect(state.complete).toBe(index === winners.length - 1)
      expect(state.games[index].winner).toBe(winner)
      expect(state.games).toHaveLength(index === winners.length - 1 ? index + 1 : index + 2)
    })
    expect(state.wins).toEqual(finalWins)
    expect(getAvailableChampions(state)).toEqual([])
    expect(applyAction(state, 'missing')).toEqual({ ok: false, error: 'SERIES_COMPLETE' })
    expect(recordGameResult(state, 'B')).toEqual({ ok: false, error: 'SERIES_COMPLETE' })
    expect(getLockedChampions(state)).toHaveLength((winners.length - 1) * 10)
  })

  it('calls custom sidePolicy with the finished game and winner, unless explicit sides are supplied', () => {
    const sidePolicy = vi.fn(() => ({ A: 'red', B: 'blue' } as const))
    const rules = { ...defaultRules, sidePolicy }
    const finished = playDraft(createSeries(rules, pool))
    const next = value(recordGameResult(finished, 'B'))
    expect(sidePolicy).toHaveBeenCalledOnce()
    expect(sidePolicy).toHaveBeenCalledWith({ ...finished.games[0], winner: 'B' }, 'B')
    expect(next.games[1].sides).toEqual({ A: 'red', B: 'blue' })
    expect(value(applyAction(next, getAvailableChampions(next)[0])).games[1].actions[0].teamId).toBe('B')
    const explicit = { A: 'blue', B: 'red' } as const
    const overridden = value(recordGameResult(finished, 'B', explicit))
    expect(overridden.games[1].sides).toEqual(explicit)
    expect(overridden.games[1].sides).not.toBe(explicit)
    expect(sidePolicy).toHaveBeenCalledOnce()
  })

  it('supports an empty custom draft sequence', () => {
    const rules = { ...defaultRules, seriesLength: 3 as const, draftSequence: [] }
    const start = createSeries(rules, pool)
    expect(getAvailableChampions(start)).toEqual([])
    expect(applyAction(start, pool[0])).toEqual({ ok: false, error: 'DRAFT_COMPLETE' })
    const second = value(recordGameResult(start, 'A'))
    expect(second.complete).toBe(false)
    expect(value(recordGameResult(second, 'A')).complete).toBe(true)
  })

  it('copies inputs and leaves previous states unchanged across successful and failed operations', () => {
    const sequence = [{ side: 'blue' as Side, action: 'pick' as const }]
    const inputPool = [pool[0], pool[1], pool[0]]
    const rules = { ...defaultRules, draftSequence: sequence }
    const start = createSeries(rules, inputPool)
    expect(start.rules).not.toBe(rules)
    expect(start.rules.draftSequence).not.toBe(sequence)
    expect(start.rules.draftSequence[0]).not.toBe(sequence[0])
    expect(start.championPool).not.toBe(inputPool)
    sequence[0].side = 'red'
    inputPool.push(pool[2])
    expect(start.rules.draftSequence[0].side).toBe('blue')
    expect(start.championPool).toEqual([pool[0], pool[1]])
    const snapshot = structuredClone({ ...start, rules: { ...start.rules, sidePolicy: undefined } })
    const drafted = value(applyAction(start, pool[0]))
    expect({ ...start, rules: { ...start.rules, sidePolicy: undefined } }).toEqual(snapshot)
    expect(drafted).not.toBe(start)
    expect(drafted.games).not.toBe(start.games)
    expect(drafted.games[0]).not.toBe(start.games[0])
    expect(drafted.games[0].actions).not.toBe(start.games[0].actions)
    expect(applyAction(start, 'missing')).toEqual({ ok: false, error: 'CHAMPION_NOT_IN_POOL' })
    const result = value(recordGameResult(drafted, 'A'))
    expect(drafted.games[0].winner).toBeUndefined()
    expect(drafted.wins).toEqual({ A: 0, B: 0 })
    expect(result.games[0].winner).toBe('A')
    expect(result.wins).toEqual({ A: 1, B: 0 })
    expect(result.games).not.toBe(drafted.games)
    expect(result.wins).not.toBe(drafted.wins)
  })
})