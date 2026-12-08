import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import * as zlib from 'node:zlib'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAggregateBuilder } from '../../scripts/build-aggregates.mjs'
import { readFeedSessions } from '../../scripts/probe-grid.mjs'
import {
  assertNoForbiddenAggregateKeys,
  forbiddenAggregateKeys,
  inspectDataLicense,
} from '../../scripts/check-data-license.mjs'

function makeGame(seriesId: string, gameId: string, gameNumber: number, patch = '16.1') {
  return {
    title: 'lol',
    series_id: seriesId,
    session: '1',
    game_id: gameId,
    game_number: String(gameNumber),
    patch,
    finished: 'true',
    session_valid: 'true',
    winner_team_id: gameNumber === 1 ? 'team-a' : 'team-b',
    team1_id: 'team-a',
    team1_side: 'blue',
    team2_id: 'team-b',
    team2_side: 'red',
  }
}

function draftGame(
  game: ReturnType<typeof makeGame>,
  secondChampionId: string,
  firstChampionId = 'x',
  bannedChampionId = 'ban-z',
) {
  return {
    id: game.game_id,
    teams: [
      { id: 'team-a', side: 'blue' },
      { id: 'team-b', side: 'red' },
    ],
    draftActions: [
      { type: 'ban', drafter: { id: 'team-b', type: 'team' }, draftable: { id: bannedChampionId } },
      { type: 'pick', drafter: { id: 'team-a', type: 'team' }, draftable: { id: firstChampionId } },
      { type: 'pick', drafter: { id: 'team-b', type: 'team' }, draftable: { id: secondChampionId } },
    ],
  }
}

function makeFixture() {
  const games: ReturnType<typeof makeGame>[] = []
  const rosters: Array<Record<string, string>> = []
  const feedGamesBySeries = new Map<string, ReturnType<typeof draftGame>[]>()
  const addGame = (
    game: ReturnType<typeof makeGame>,
    teamBChampion = 'y',
    teamAChampion = 'x',
    bannedChampion = 'ban-z',
  ) => {
    games.push(game)
    rosters.push(
      { title: 'lol', series_id: game.series_id, session: game.session, game_id: game.game_id, team_id: 'team-a', character_id: teamAChampion },
      { title: 'lol', series_id: game.series_id, session: game.session, game_id: game.game_id, team_id: 'team-b', character_id: teamBChampion },
    )
    const seriesGames = feedGamesBySeries.get(game.series_id) ?? []
    seriesGames.push(draftGame(game, teamBChampion, teamAChampion, bannedChampion))
    feedGamesBySeries.set(game.series_id, seriesGames)
  }

  for (let series = 1; series <= 5; series += 1) {
    for (let gameNumber = 1; gameNumber <= 2; gameNumber += 1) {
      const game = makeGame(`series-${series}`, `game-${series}-${gameNumber}`, gameNumber)
      addGame(game, series === 1 ? 'rare' : 'y')
    }
  }

  addGame(makeGame('old-series', 'old-game', 1, '15.24'), 'y', 'rare', 'rare-ban')
  games.push(
    { ...makeGame('invalid-series', 'invalid-game', 1), session_valid: 'false' },
    { ...makeGame('unfinished-series', 'unfinished-game', 1), finished: 'false' },
  )
  rosters.push(
    { title: 'lol', series_id: 'invalid-series', session: '1', game_id: 'invalid-game', team_id: 'team-a', character_id: 'rare' },
    { title: 'lol', series_id: 'unfinished-series', session: '1', game_id: 'unfinished-game', team_id: 'team-a', character_id: 'rare' },
  )

  const builder = createAggregateBuilder({
    games,
    rosters,
    teams: [
      { title: 'lol', team_id: 'team-a', name: 'Team A' },
      { title: 'lol', team_id: 'team-b', name: 'Team B' },
    ],
    characters: [
      { title: 'lol', character_id: 'x', name: 'Aatrox' },
      { title: 'lol', character_id: 'y', name: 'Braum' },
      { title: 'lol', character_id: 'rare', name: 'Rare Champion' },
      { title: 'lol', character_id: 'ban-z', name: 'Zed' },
      { title: 'lol', character_id: 'rare-ban', name: 'Rare Ban Champion' },
    ],
  })

  for (const [seriesId, feedGames] of feedGamesBySeries) {
    builder.addFinalState(seriesId, '1', { games: feedGames })
  }

  return builder.finalize()
}

describe('GRID LoL aggregate pipeline', () => {
  it('counts valid picks and bans by team and separates game-one from later picks', () => {
    const aggregate = makeFixture()
    const scope = aggregate.scopes['2026']
    const teamA = scope.teams.find((team) => team.team_id === 'team-a')!
    const teamB = scope.teams.find((team) => team.team_id === 'team-b')!
    const aatrox = teamA.champions.find((champion) => champion.champion === 'Aatrox')!
    const zedAgainstA = teamA.champions.find((champion) => champion.champion === 'Zed')!
    const zedByB = teamB.champions.find((champion) => champion.champion === 'Zed')!

    expect(aatrox).toMatchObject({
      picks: 10,
      wins: 5,
      picks_game_1: 5,
      picks_later_games: 5,
      blue_pick_1: 10,
    })
    expect(zedByB).toMatchObject({ bans_made_by_team: 10, bans_in_first_ban_phase: 10 })
    expect(zedAgainstA).toMatchObject({ bans_made_against_team: 10 })
    expect(scope.league.champions.find((champion) => champion.champion === 'Zed')).toMatchObject({ bans: 10 })
    expect(scope.league.champions.find((champion) => champion.champion === 'Aatrox')).toMatchObject({
      picks: 10,
      wins_when_picked: 5,
      counts_by_side: { blue: 10, red: 0 },
    })
  })

  it('uses the patch-16 scope and excludes invalid or unfinished games', () => {
    const aggregate = makeFixture()

    expect(aggregate.scopes['2026']).toMatchObject({ games: 10, series: 5 })
    expect(aggregate.scopes['2026'].draft_coverage).toEqual({
      games_with_final_full_state: 10,
      games_with_draft_actions: 10,
      games_with_structured_draft: 10,
      games_missing_final_full_state: 0,
    })
    expect(aggregate.scopes.all).toMatchObject({ games: 11, series: 6 })
    expect(aggregate.scopes['2026'].teams.find((team) => team.team_id === 'team-a')?.games).toBe(10)
    expect(aggregate.scopes.all.league.loser_next_game_side).toEqual({ blue: 0, red: 5 })
    expect(aggregate.metadata.scope_counts).toEqual({
      '2026': { games: 10, series: 5 },
      all: { games: 11, series: 6 },
    })
  })

  it('suppresses team/champion metrics below three, including the whole rare cell', () => {
    const aggregate = makeFixture()
    const teamB = aggregate.scopes['2026'].teams.find((team) => team.team_id === 'team-b')!

    expect(teamB.champions.some((champion) => champion.champion === 'Rare Champion')).toBe(false)
    expect(aggregate.scopes['2026'].league.champions.find((champion) => champion.champion === 'Rare Champion'))
      .toMatchObject({ picks: 2 })
  })

  it('suppresses overlapping-scope differences of one or two for team champion metrics', () => {
    const aggregate = makeFixture()
    const allTeamB = aggregate.scopes.all.teams.find((team) => team.team_id === 'team-b')!
    const yearTeamB = aggregate.scopes['2026'].teams.find((team) => team.team_id === 'team-b')!
    const allBraum = allTeamB.champions.find((champion) => champion.champion === 'Braum')!
    const yearBraum = yearTeamB.champions.find((champion) => champion.champion === 'Braum')!

    expect(allBraum).toHaveProperty('wins', 4)
    expect(allBraum).not.toHaveProperty('picks')
    expect(allBraum).not.toHaveProperty('picks_game_1')
    expect(allBraum).not.toHaveProperty('picks_later_games')
    expect(yearBraum).not.toHaveProperty('picks')
    expect(aggregate.scopes.all.teams.find((team) => team.team_id === 'team-a')?.champions
      .some((champion) => champion.champion === 'Rare Champion')).toBe(false)
  })

  it('contains no forbidden identifiers or player keys in the output', () => {
    const aggregate = makeFixture()

    expect(forbiddenAggregateKeys(aggregate)).toEqual([])
    expect(() => assertNoForbiddenAggregateKeys(aggregate)).not.toThrow()
  })

  it('makes the license guard reject forbidden keys in aggregate JSON', async () => {
    expect(() => assertNoForbiddenAggregateKeys({ scopes: [{ nested: { game_id: 'synthetic-only' } }] }))
      .toThrow(/game_id/)

    const fixtureRoot = await mkdtemp(path.join(process.cwd(), 'tests', 'data', '.license-guard-'))
    try {
      const aggregateDirectory = path.join(fixtureRoot, 'data', 'aggregates')
      await mkdir(aggregateDirectory, { recursive: true })
      await writeFile(path.join(aggregateDirectory, 'fixture.json'), JSON.stringify({ nested: { players: 1 } }))
      const violations = await inspectDataLicense(fixtureRoot, [])
      expect(violations.some((violation: string) => violation.includes('players'))).toBe(true)
      const pathViolations = await inspectDataLicense(fixtureRoot, [
        'cache/feed.ZST',
        '.local/grid/feed.csv',
        'copy/characters.csv',
      ])
      expect(pathViolations).toHaveLength(4)
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true })
    }
  })

  it('uses only final full states in synthetic feed sessions', async () => {
    const feedDirectory = await mkdtemp(path.join(process.cwd(), 'tests', 'data', '.synthetic-feed-'))
    const feedPath = path.join(feedDirectory, 'fixture.zst')
    const finalDraftActions = [{
      type: 'ban',
      drafter: { id: 'team-a' },
      draftable: { id: 'ban-z' },
    }]
    const envelopes = [{ events: [
      { type: 'grid-started-feed', includesFullState: false, seriesState: { games: [{ id: 'partial-game' }] } },
      { type: 'series-updated', includesFullState: false, seriesState: { games: [{ id: 'partial-game', draftActions: [{ type: 'ban' }] }] } },
      { type: 'grid-started-feed', includesFullState: false },
      { type: 'series-updated', includesFullState: true, seriesState: { games: [{ id: 'final-game', draftActions: finalDraftActions }] } },
    ] }]
    const zstdCompressSync = (zlib as unknown as {
      zstdCompressSync(input: Uint8Array): Buffer
    }).zstdCompressSync
    const compressed = zstdCompressSync(Buffer.from(envelopes.map((envelope) => JSON.stringify(envelope)).join('\n')))

    try {
      await writeFile(feedPath, compressed)
      const sessions = await readFeedSessions(feedPath)

      expect(sessions).toHaveLength(2)
      expect(sessions[0].finalState).toBeNull()
      const finalState = sessions[1].finalState as { games: Array<{ draftActions: unknown[] }> }
      expect(finalState.games[0].draftActions).toEqual(finalDraftActions)
    } finally {
      await rm(feedDirectory, { recursive: true, force: true })
    }
  })
})