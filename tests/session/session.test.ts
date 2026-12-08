import { describe, expect, it } from 'vitest'
import { defaultRules } from '../../lib/domain/rules'
import { applyAction, createSeries, getAvailableChampions, recordGameResult } from '../../lib/domain/series'
import type { SeriesState } from '../../lib/domain/types'
import {
  appendEvent,
  createSession,
  parseSession,
  replaySession,
  serializeSession,
  undo,
  type Session,
} from '../../lib/session'

const pool = Array.from({ length: 70 }, (_, index) => `champ-${String(index + 1).padStart(2, '0')}`)
const setup = {
  seriesLength: 3 as const,
  fearlessMode: 'soft' as const,
  teamNames: { A: 'Team A', B: 'Team B' },
  startingBlueTeam: 'B' as const,
}

function createTestSession(seriesLength: 1 | 3 | 5 = 3, fearlessMode: Session['setup']['fearlessMode'] = setup.fearlessMode): Session {
  return createSession({ ...setup, seriesLength, fearlessMode }, pool, '16.23.1')
}

function playDraft(session: Session, championOffset = 0): Session {
  return defaultRules.draftSequence.reduce((current, _step, index) => {
    const series = expectReplay(current)
    const game = series.games[series.games.length - 1]
    return game.actions.length > index
      ? current
      : appendEvent(current, { type: 'action', championId: pool[championOffset + index] })
  }, session)
}

function expectReplay(session: Session): SeriesState {
  const replayed = replaySession(session)
  expect(replayed.ok).toBe(true)
  if (!replayed.ok) throw new Error(replayed.error.message)
  return replayed.value
}

describe('session persistence', () => {
  it('replays action and result events to the same state as direct engine calls', () => {
    let session = createTestSession()
    session = playDraft(session)
    session = appendEvent(session, { type: 'result', winner: 'A', nextSides: { A: 'blue', B: 'red' } })

    const rules = { ...defaultRules, seriesLength: 3 as const, fearlessMode: 'soft' as const }
    const initial = createSeries(rules, pool)
    let direct: SeriesState = {
      ...initial,
      games: [{ ...initial.games[0], sides: { A: 'red', B: 'blue' } }],
    }
    for (const event of session.events) {
      if (event.type === 'action') {
        const applied = applyAction(direct, event.championId)
        expect(applied.ok).toBe(true)
        if (applied.ok) direct = applied.value
      } else {
        const recorded = recordGameResult(direct, event.winner, event.nextSides)
        expect(recorded.ok).toBe(true)
        if (recorded.ok) direct = recorded.value
      }
    }

    expect(expectReplay(session)).toEqual(direct)
    expect(direct.games[1].sides).toEqual({ A: 'blue', B: 'red' })
    expect(direct.games[1].actions).toEqual([])
    expect(direct.wins).toEqual({ A: 1, B: 0 })
  })

  it('starts the next game after a result, reusing bans but locking previous picks', () => {
    const completedSession = playDraft(createTestSession(3, 'hard'))
    const completedGame = expectReplay(completedSession).games[0]
    const firstBan = completedGame.actions[0].championId
    const firstPick = completedGame.actions.find(action => action.action === 'pick')!.championId
    const nextSession = appendEvent(completedSession, { type: 'result', winner: 'B' })
    const nextGame = expectReplay(nextSession)

    expect(nextGame.wins).toEqual({ A: 0, B: 1 })
    expect(nextGame.games).toHaveLength(2)
    expect(nextGame.games[1]).toEqual({ sides: { A: 'blue', B: 'red' }, actions: [] })
    expect(getAvailableChampions(nextGame)).toContain(firstBan)
    const reusedBan = applyAction(nextGame, firstBan)
    expect(reusedBan.ok).toBe(true)

    const secondGameAtPicks = defaultRules.draftSequence.slice(0, 6).reduce(
      (current, _step, index) => appendEvent(current, { type: 'action', championId: pool[30 + index] }),
      nextSession,
    )
    expect(getAvailableChampions(expectReplay(secondGameAtPicks))).not.toContain(firstPick)
  })

  it('undo drops only the last event without mutating the original session', () => {
    let session = createTestSession()
    session = appendEvent(session, { type: 'action', championId: pool[0] })
    const withTwoEvents = appendEvent(session, { type: 'action', championId: pool[1] })

    const undone = undo(withTwoEvents)
    expect(undone.events).toEqual(session.events)
    expect(withTwoEvents.events).toHaveLength(2)
    expect(expectReplay(undone).games[0].actions).toHaveLength(1)
  })

  it('rejects unsupported versions and unknown event types', () => {
    const valid = createTestSession()
    const wrongVersion = { ...valid, version: 2 }
    const unknownEvent = { ...valid, events: [{ type: 'pause' }] }

    expect(parseSession(JSON.stringify(wrongVersion))).toMatchObject({ ok: false, error: { code: 'INVALID_SESSION', index: -1 } })
    expect(parseSession(JSON.stringify(unknownEvent))).toMatchObject({ ok: false, error: { code: 'INVALID_EVENT', index: 0 } })
  })

  it('rejects illegal champions and events after the series is complete with event indices', () => {
    const illegalChampion = appendEvent(createTestSession(), { type: 'action', championId: 'not-in-pool' })
    const completed = appendEvent(playDraft(createTestSession(1)), { type: 'result', winner: 'A' })
    const afterComplete = appendEvent(completed, { type: 'action', championId: pool[21] })

    expect(parseSession(serializeSession(illegalChampion))).toMatchObject({
      ok: false,
      error: { code: 'CHAMPION_NOT_IN_POOL', index: 0 },
    })
    expect(parseSession(serializeSession(afterComplete))).toMatchObject({
      ok: false,
      error: { code: 'SERIES_COMPLETE', index: 21 },
    })
  })

  it('serializes and parses a session without changing its setup, pool or events', () => {
    const original = appendEvent(createTestSession(), { type: 'action', championId: pool[0] })
    const parsed = parseSession(serializeSession(original))

    expect(parsed).toEqual({ ok: true, value: original })
  })

  it('reports malformed JSON as a typed parse error', () => {
    expect(parseSession('{')).toMatchObject({ ok: false, error: { code: 'INVALID_SESSION', index: -1 } })
  })
})