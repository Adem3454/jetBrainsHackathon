import { useState } from 'react'
import { applyAction, recordGameResult } from '../lib/domain/series'
import { appendEvent, createSession, replaySession, undo as undoSession } from '../lib/session'
import type { Session } from '../lib/session'
import type { ChampionId, DraftError, SideAssignment, TeamId } from '../lib/domain/types'
import type { Setup } from './SetupPanel'

const errorMessages: Record<DraftError, string> = {
  CHAMPION_NOT_IN_POOL: 'That champion is not in the champion pool.',
  CHAMPION_LOCKED: 'That champion is locked by Fearless rules.',
  CHAMPION_ALREADY_USED_THIS_GAME: 'That champion has already been used this game.',
  DRAFT_COMPLETE: 'The draft is already complete.',
  GAME_NOT_COMPLETE: 'The draft is not complete.',
  SERIES_COMPLETE: 'The series is already complete.',
}

export function useDraft() {
  const [session, setSession] = useState<Session | null>(null)
  const [selected, setSelected] = useState<ChampionId | null>(null)
  const [nextBlueTeam, setNextBlueTeam] = useState<TeamId | null>(null)
  const [error, setError] = useState<string | null>(null)
  const replay = session ? replaySession(session) : null
  const series = replay?.ok ? replay.value : null

  function start(setup: Setup, pool: ChampionId[], ddragonVersion: string) {
    setSession(createSession({
      seriesLength: setup.seriesLength,
      fearlessMode: setup.fearlessMode,
      teamNames: setup.names,
      startingBlueTeam: setup.blueTeam,
    }, pool, ddragonVersion))
    setSelected(null)
    setNextBlueTeam(null)
    setError(null)
  }

  function load(nextSession: Session) {
    const result = replaySession(nextSession)
    if (!result.ok) {
      setError(`${result.error.message} (event ${result.error.index + 1})`)
      return false
    }
    setSession(nextSession)
    setSelected(null)
    setNextBlueTeam(null)
    setError(null)
    return true
  }

  function select(champion: ChampionId) {
    setSelected(champion)
    setError(null)
  }

  function confirm() {
    if (!series || !selected) return
    const result = applyAction(series, selected)
    if (!result.ok) {
      setError(`${errorMessages[result.error]} (${result.error})`)
      return
    }
    setSession(previous => previous ? appendEvent(previous, { type: 'action', championId: selected }) : previous)
    setSelected(null)
    setError(null)
  }

  function chooseNextBlueTeam(teamId: TeamId | null) {
    setNextBlueTeam(teamId)
    setError(null)
  }

  function recordResult(winner: TeamId) {
    if (!series) return
    const nextSides: SideAssignment | undefined = nextBlueTeam === 'A'
      ? { A: 'blue', B: 'red' }
      : nextBlueTeam === 'B'
        ? { A: 'red', B: 'blue' }
        : undefined
    const result = recordGameResult(series, winner, nextSides)
    if (!result.ok) {
      setError(`${errorMessages[result.error]} (${result.error})`)
      return
    }
    setSession(previous => previous
      ? appendEvent(previous, { type: 'result', winner, ...(nextSides ? { nextSides } : {}) })
      : previous)
    setSelected(null)
    setNextBlueTeam(null)
    setError(null)
  }

  function undo() {
    setSession(previous => previous && previous.events.length > 0 ? undoSession(previous) : previous)
    setSelected(null)
    setNextBlueTeam(null)
    setError(null)
  }

  const game = series?.games[series.games.length - 1]
  return {
    session, series, selected, nextBlueTeam, error, start, load, select, confirm, chooseNextBlueTeam, recordResult, undo,
    canUndo: (session?.events.length ?? 0) > 0,
    complete: !!series && !!game && game.actions.length === series.rules.draftSequence.length,
  }
}