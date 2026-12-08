import { defaultRules } from '../domain/rules'
import { applyAction, createSeries, recordGameResult } from '../domain/series'
import type { ChampionId, DraftError, Result, SeriesState, SideAssignment, TeamId } from '../domain/types'

export interface SessionSetup {
  readonly seriesLength: 1 | 3 | 5
  readonly fearlessMode: 'off' | 'soft' | 'hard'
  readonly teamNames: Readonly<Record<TeamId, string>>
  readonly startingBlueTeam: TeamId
}

export type SessionEvent =
  | { readonly type: 'action'; readonly championId: ChampionId }
  | { readonly type: 'result'; readonly winner: TeamId; readonly nextSides?: SideAssignment }

export interface Session {
  readonly version: 1
  readonly setup: SessionSetup
  readonly pool: readonly ChampionId[]
  readonly ddragonVersion: string
  readonly events: readonly SessionEvent[]
}

export type SessionErrorCode = 'INVALID_SESSION' | 'INVALID_EVENT' | DraftError

export interface SessionError {
  readonly code: SessionErrorCode
  readonly index: number
  readonly message: string
}

export type SessionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: SessionError }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isTeamId = (value: unknown): value is TeamId => value === 'A' || value === 'B'
const isSide = (value: unknown): value is 'blue' | 'red' => value === 'blue' || value === 'red'

function failure(code: SessionErrorCode, message: string, index = -1): SessionResult<never> {
  return { ok: false, error: { code, index, message } }
}

function isSideAssignment(value: unknown): value is SideAssignment {
  return isRecord(value) && isSide(value.A) && isSide(value.B) && value.A !== value.B
}

function validateSession(value: unknown): SessionResult<Session> {
  if (!isRecord(value) || value.version !== 1) {
    return failure('INVALID_SESSION', 'Session must be an object with version 1.')
  }
  const setup = value.setup
  if (
    !isRecord(setup) ||
    ![1, 3, 5].includes(setup.seriesLength as number) ||
    !['off', 'soft', 'hard'].includes(setup.fearlessMode as string) ||
    !isRecord(setup.teamNames) ||
    typeof setup.teamNames.A !== 'string' ||
    typeof setup.teamNames.B !== 'string' ||
    !isTeamId(setup.startingBlueTeam)
  ) {
    return failure('INVALID_SESSION', 'Session setup is invalid.')
  }
  if (
    !Array.isArray(value.pool) ||
    !value.pool.every(champion => typeof champion === 'string' && champion.trim().length > 0) ||
    new Set(value.pool).size !== value.pool.length ||
    typeof value.ddragonVersion !== 'string' || value.ddragonVersion.trim().length === 0 ||
    !Array.isArray(value.events)
  ) {
    return failure('INVALID_SESSION', 'Session pool, Data Dragon version, or events are invalid.')
  }

  const events: SessionEvent[] = []
  for (let index = 0; index < value.events.length; index += 1) {
    const event = value.events[index]
    if (isRecord(event) && event.type === 'action' && typeof event.championId === 'string' && event.championId.trim().length > 0) {
      events.push({ type: 'action', championId: event.championId })
    } else if (isRecord(event) && event.type === 'result' && isTeamId(event.winner)) {
      if (event.nextSides !== undefined && !isSideAssignment(event.nextSides)) {
        return failure('INVALID_EVENT', 'Result event has an invalid side assignment.', index)
      }
      events.push({
        type: 'result',
        winner: event.winner,
        ...(event.nextSides === undefined ? {} : { nextSides: { ...event.nextSides } as SideAssignment }),
      })
    } else {
      return failure('INVALID_EVENT', 'Session contains an unknown or invalid event.', index)
    }
  }

  return {
    ok: true,
    value: {
      version: 1,
      setup: {
        seriesLength: setup.seriesLength as SessionSetup['seriesLength'],
        fearlessMode: setup.fearlessMode as SessionSetup['fearlessMode'],
        teamNames: { A: setup.teamNames.A, B: setup.teamNames.B },
        startingBlueTeam: setup.startingBlueTeam,
      },
      pool: [...value.pool] as ChampionId[],
      ddragonVersion: value.ddragonVersion,
      events,
    },
  }
}

function initialSeries(session: Session): SeriesState {
  const rules = {
    ...defaultRules,
    seriesLength: session.setup.seriesLength,
    fearlessMode: session.setup.fearlessMode,
  }
  const created = createSeries(rules, session.pool)
  const sides: SideAssignment = session.setup.startingBlueTeam === 'A'
    ? { A: 'blue', B: 'red' }
    : { A: 'red', B: 'blue' }
  return { ...created, games: [{ ...created.games[0], sides }] }
}

export function createSession(
  setup: SessionSetup,
  pool: readonly ChampionId[],
  ddragonVersion: string,
): Session {
  return {
    version: 1,
    setup: { ...setup, teamNames: { ...setup.teamNames } },
    pool: [...new Set(pool)],
    ddragonVersion,
    events: [],
  }
}

export function appendEvent(session: Session, event: SessionEvent): Session {
  const copiedEvent: SessionEvent = event.type === 'result' && event.nextSides
    ? { ...event, nextSides: { ...event.nextSides } }
    : { ...event }
  return { ...session, events: [...session.events, copiedEvent] }
}

export function undo(session: Session): Session {
  return { ...session, events: session.events.slice(0, -1) }
}

export function replaySession(input: Session): SessionResult<SeriesState> {
  const validated = validateSession(input)
  if (!validated.ok) return validated
  const session = validated.value
  let series = initialSeries(session)

  for (let index = 0; index < session.events.length; index += 1) {
    const event = session.events[index]
    const result: Result<SeriesState> = event.type === 'action'
      ? applyAction(series, event.championId)
      : recordGameResult(series, event.winner, event.nextSides)
    if (!result.ok) {
      return failure(result.error, `Event ${index + 1} could not be replayed: ${result.error}.`, index)
    }
    series = result.value
  }

  return { ok: true, value: series }
}

export function serializeSession(session: Session): string {
  return JSON.stringify(session)
}

export function parseSession(text: string): SessionResult<Session> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return failure('INVALID_SESSION', 'Import is not valid JSON.')
  }
  const validated = validateSession(value)
  if (!validated.ok) return validated
  const replayed = replaySession(validated.value)
  return replayed.ok ? validated : replayed
}