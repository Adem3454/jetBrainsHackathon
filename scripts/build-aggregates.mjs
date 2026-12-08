import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as zlib from 'node:zlib';
import { assertNoForbiddenAggregateKeys } from './check-data-license.mjs';
import {
  assertPathWithinDataDirectory,
  readCsvFile,
  readFeedSessions,
} from './probe-grid.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, '..');
const scriptVersion = '1.1.0';
const minimumTeamGames = 10;
const minimumTeamChampionCount = 3;
const scopeNames = ['2026', 'all'];
const licenseNote = "Derived from the GRID Sky's The Limit 2026 data under its hackathon license; not covered by this repo's MIT license.";

function parseBoolean(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return null;
}

function canonicalSide(value) {
  const normalized = String(value ?? '').toLowerCase();
  if (normalized.includes('blue')) return 'blue';
  if (normalized.includes('red')) return 'red';
  return null;
}

function sessionKey(seriesId, sessionNumber) {
  return `${seriesId}\u0000${sessionNumber}`;
}

function gameKey(row) {
  return `${sessionKey(row.series_id, row.session || '1')}\u0000${row.game_id}`;
}

function isInScope(row, scope) {
  return scope === 'all' || /^16(?:\.|$)/.test(String(row.patch ?? ''));
}

function teamSides(row) {
  return new Map([
    [String(row.team1_id ?? ''), canonicalSide(row.team1_side)],
    [String(row.team2_id ?? ''), canonicalSide(row.team2_side)],
  ]);
}

function teamIds(row) {
  return [String(row.team1_id ?? ''), String(row.team2_id ?? '')];
}

function championStats() {
  return {
    picks: 0,
    bans: 0,
    wins_when_picked: 0,
    games: 0,
    counts_by_side: { blue: 0, red: 0 },
  };
}

function teamChampionStats() {
  return {
    picks: 0,
    wins: 0,
    bans_made_by_team: 0,
    bans_made_against_team: 0,
    picks_game_1: 0,
    picks_later_games: 0,
    blue_pick_1: 0,
    bans_in_first_ban_phase: 0,
  };
}

function teamStats(teamId, name) {
  return {
    id: teamId,
    name,
    games: 0,
    seriesIds: new Set(),
    wins: 0,
    blueGames: 0,
    redGames: 0,
    champions: new Map(),
  };
}

function getTeamChampion(team, championId) {
  if (!team.champions.has(championId)) team.champions.set(championId, teamChampionStats());
  return team.champions.get(championId);
}

function getLeagueChampion(scope, championId) {
  if (!scope.champions.has(championId)) scope.champions.set(championId, championStats());
  return scope.champions.get(championId);
}

function actionType(action) {
  const value = action?.type ?? action?.action ?? action?.actionType;
  const name = typeof value === 'object' && value !== null
    ? value.type ?? value.action ?? value.name
    : value;
  if (typeof name !== 'string') return null;
  const normalized = name.toLowerCase();
  if (normalized === 'pick' || normalized.endsWith('-picked-character')) return 'pick';
  if (normalized === 'ban' || normalized.endsWith('-banned-character')) return 'ban';
  return null;
}

function draftChampionId(action) {
  const draftable = action?.draftable;
  const candidate = draftable && typeof draftable === 'object'
    ? draftable.id ?? draftable.characterId ?? draftable.character_id ?? draftable.character?.id
    : draftable;
  return candidate == null ? '' : String(candidate);
}

function draftTeamId(action) {
  const drafter = action?.drafter ?? action?.team ?? action?.actor;
  if (typeof drafter === 'string' || typeof drafter === 'number') return String(drafter);
  const id = drafter?.id ?? drafter?.teamId ?? drafter?.team_id ?? action?.teamId ?? action?.team_id;
  return id == null ? '' : String(id);
}

function finalGameId(game) {
  const id = game?.id ?? game?.gameId ?? game?.game_id;
  return id == null ? '' : String(id);
}

function countLoserNextGameSides(rows) {
  const bySession = new Map();
  for (const row of rows) {
    const key = sessionKey(row.series_id, row.session || '1');
    if (!bySession.has(key)) bySession.set(key, []);
    bySession.get(key).push(row);
  }

  const counts = { blue: 0, red: 0 };
  for (const games of bySession.values()) {
    games.sort((left, right) => Number(left.game_number) - Number(right.game_number));
    for (let index = 0; index < games.length - 1; index += 1) {
      const current = games[index];
      const next = games[index + 1];
      if (Number(next.game_number) !== Number(current.game_number) + 1) continue;

      const winner = String(current.winner_team_id ?? '');
      const [team1, team2] = teamIds(current);
      const loser = winner === team1 ? team2 : winner === team2 ? team1 : '';
      if (!loser) continue;

      const nextSide = teamSides(next).get(loser);
      if (nextSide === 'blue' || nextSide === 'red') counts[nextSide] += 1;
    }
  }
  return counts;
}

function applyDraftActions(scope, row, gameState, championNames) {
  const actions = Array.isArray(gameState?.draftActions) ? gameState.draftActions : [];
  const firstPickIndex = actions.findIndex((action) => actionType(action) === 'pick');
  const metadataSides = teamSides(row);
  const stateSides = new Map();
  for (const team of Array.isArray(gameState?.teams) ? gameState.teams : []) {
    const id = team?.id ?? team?.teamId ?? team?.team_id;
    if (id != null) stateSides.set(String(id), canonicalSide(team.side));
  }

  for (let index = 0; index < actions.length; index += 1) {
    const action = actions[index];
    const type = actionType(action);
    if (type !== 'ban') continue;

    const championId = draftChampionId(action);
    if (!championId || !championNames.has(championId)) continue;
    getLeagueChampion(scope, championId).bans += 1;

    const actingTeamId = draftTeamId(action);
    const [team1, team2] = teamIds(row);
    const opposingTeamId = actingTeamId === team1 ? team2 : actingTeamId === team2 ? team1 : '';
    if (!opposingTeamId) continue;

    const actingTeam = scope.teams.get(actingTeamId);
    const opposingTeam = scope.teams.get(opposingTeamId);
    if (!actingTeam || !opposingTeam) continue;
    getTeamChampion(actingTeam, championId).bans_made_by_team += 1;
    getTeamChampion(opposingTeam, championId).bans_made_against_team += 1;
    if (firstPickIndex >= 0 && index < firstPickIndex) {
      getTeamChampion(actingTeam, championId).bans_in_first_ban_phase += 1;
    }
  }

  if (firstPickIndex < 0) return;
  const firstPick = actions[firstPickIndex];
  const championId = draftChampionId(firstPick);
  const teamId = draftTeamId(firstPick);
  const side = stateSides.get(teamId) ?? metadataSides.get(teamId);
  const [team1, team2] = teamIds(row);
  if (side === 'blue' && (teamId === team1 || teamId === team2)
    && championId && championNames.has(championId)) {
    const team = scope.teams.get(teamId);
    if (team) getTeamChampion(team, championId).blue_pick_1 += 1;
  }
}

function visibleTeamChampion(championName, counts, suppressedFields = new Set()) {
  const values = { ...counts };
  if (values.picks_game_1 < minimumTeamChampionCount
    || values.picks_later_games < minimumTeamChampionCount
    || suppressedFields.has('picks')
    || suppressedFields.has('picks_game_1')
    || suppressedFields.has('picks_later_games')) {
    delete values.picks;
    delete values.picks_game_1;
    delete values.picks_later_games;
  } else if (values.picks < minimumTeamChampionCount) {
    delete values.picks;
  }

  for (const [key, count] of Object.entries(values)) {
    if (count < minimumTeamChampionCount || suppressedFields.has(key)) delete values[key];
  }

  if (Object.keys(values).length === 0) return null;
  return { champion: championName, ...values };
}

export function createAggregateBuilder({ games, rosters, teams, characters }) {
  const teamNames = new Map(teams
    .filter((team) => team.title === 'lol' && team.team_id)
    .map((team) => [String(team.team_id), team.name || 'Unknown']));
  const championNames = new Map(characters
    .filter((character) => character.title === 'lol' && character.character_id && character.name)
    .map((character) => [String(character.character_id), character.name]));
  const scopeStates = new Map(scopeNames.map((name) => [name, {
    games: 0,
    seriesIds: new Set(),
    gameRows: [],
    champions: new Map(),
    teams: new Map(),
    finalStateGames: new Set(),
    gamesWithDraftActions: new Set(),
    gamesWithStructuredDraft: new Set(),
  }]));
  const rowsBySession = new Map();
  const rostersByGame = new Map();
  const seenGameKeys = new Set();

  for (const roster of rosters) {
    if (roster.title !== 'lol' || !roster.game_id || !roster.team_id || !roster.character_id) continue;
    const key = gameKey(roster);
    if (!rostersByGame.has(key)) rostersByGame.set(key, new Map());
    const teamsForGame = rostersByGame.get(key);
    const teamId = String(roster.team_id);
    if (!teamsForGame.has(teamId)) teamsForGame.set(teamId, new Set());
    teamsForGame.get(teamId).add(String(roster.character_id));
  }

  for (const row of games) {
    if (row.title !== 'lol' || parseBoolean(row.session_valid) !== true
      || parseBoolean(row.finished) !== true || !row.series_id || !row.game_id) continue;
    const key = gameKey(row);
    if (seenGameKeys.has(key)) continue;
    seenGameKeys.add(key);

    const session = sessionKey(row.series_id, row.session || '1');
    if (!rowsBySession.has(session)) rowsBySession.set(session, new Map());
    const scopedRows = new Map();
    rowsBySession.get(session).set(String(row.game_id), scopedRows);

    for (const scopeName of scopeNames) {
      if (!isInScope(row, scopeName)) continue;
      const scope = scopeStates.get(scopeName);
      scopedRows.set(scopeName, row);
      scope.games += 1;
      scope.seriesIds.add(String(row.series_id));
      scope.gameRows.push(row);

      for (const teamId of teamIds(row)) {
        if (!teamId) continue;
        if (!scope.teams.has(teamId)) {
          scope.teams.set(teamId, teamStats(teamId, teamNames.get(teamId) || 'Unknown'));
        }
        const team = scope.teams.get(teamId);
        team.games += 1;
        team.seriesIds.add(String(row.series_id));
        if (String(row.winner_team_id ?? '') === teamId) team.wins += 1;
        const side = teamSides(row).get(teamId);
        if (side === 'blue') team.blueGames += 1;
        if (side === 'red') team.redGames += 1;
      }

      const championsForGame = rostersByGame.get(key);
      for (const [teamId, championIds] of championsForGame ?? []) {
        const team = scope.teams.get(teamId);
        if (!team || !teamIds(row).includes(teamId)) continue;
        const side = teamSides(row).get(teamId);
        for (const championId of championIds) {
          if (!championNames.has(championId)) continue;
          const leagueChampion = getLeagueChampion(scope, championId);
          leagueChampion.picks += 1;
          leagueChampion.games += 1;
          if (String(row.winner_team_id ?? '') === teamId) leagueChampion.wins_when_picked += 1;
          if (side === 'blue' || side === 'red') leagueChampion.counts_by_side[side] += 1;

          const teamChampion = getTeamChampion(team, championId);
          teamChampion.picks += 1;
          if (String(row.winner_team_id ?? '') === teamId) teamChampion.wins += 1;
          if (Number(row.game_number) === 1) teamChampion.picks_game_1 += 1;
          else if (Number(row.game_number) > 1) teamChampion.picks_later_games += 1;
        }
      }
    }
  }

  return {
    hasEligibleSeries(seriesId) {
      for (const key of rowsBySession.keys()) {
        if (key.startsWith(`${seriesId}\u0000`)) return true;
      }
      return false;
    },

    hasEligibleSession(seriesId, sessionNumber) {
      return rowsBySession.has(sessionKey(seriesId, sessionNumber));
    },

    addFinalState(seriesId, sessionNumber, finalState) {
      const rows = rowsBySession.get(sessionKey(seriesId, sessionNumber));
      if (!rows || !finalState || !Array.isArray(finalState.games)) return;
      for (const gameState of finalState.games) {
        const scopedRows = rows.get(finalGameId(gameState));
        if (!scopedRows) continue;
        for (const [scopeName, row] of scopedRows) {
          const scope = scopeStates.get(scopeName);
          const key = gameKey(row);
          if (scope.finalStateGames.has(key)) continue;
          scope.finalStateGames.add(key);
          if (Array.isArray(gameState.draftActions) && gameState.draftActions.length > 0) {
            scope.gamesWithDraftActions.add(key);
            if (gameState.draftActions.every((action) => (
              action !== null && typeof action === 'object' && !Array.isArray(action)
            ))) {
              scope.gamesWithStructuredDraft.add(key);
            }
          }
          applyDraftActions(scope, row, gameState, championNames);
        }
      }
    },

    finalize() {
      const outputScopes = {};
      const suppressedTeamChampionFields = new Map();
      const yearScope = scopeStates.get('2026');
      const allScope = scopeStates.get('all');
      for (const [teamId, allTeam] of allScope.teams) {
        const yearTeam = yearScope.teams.get(teamId);
        if (!yearTeam) continue;
        const championIds = new Set([...allTeam.champions.keys(), ...yearTeam.champions.keys()]);
        for (const championId of championIds) {
          const allCounts = allTeam.champions.get(championId) ?? teamChampionStats();
          const yearCounts = yearTeam.champions.get(championId) ?? teamChampionStats();
          const fieldsToSuppress = new Set();
          for (const field of Object.keys(teamChampionStats())) {
            const difference = allCounts[field] - yearCounts[field];
            if (difference > 0 && difference < minimumTeamChampionCount) fieldsToSuppress.add(field);
          }
          if (fieldsToSuppress.size > 0) {
            suppressedTeamChampionFields.set(`${teamId}\u0000${championId}`, fieldsToSuppress);
          }
        }
      }

      for (const [scopeName, scope] of scopeStates) {
        const leagueChampions = [...scope.champions.entries()]
          .map(([championId, stats]) => ({ champion: championNames.get(championId), ...stats }))
          .sort((left, right) => left.champion.localeCompare(right.champion));
        const outputTeams = [...scope.teams.values()]
          .filter((team) => team.games >= minimumTeamGames)
          .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
          .map((team) => ({
            team_id: team.id,
            name: team.name,
            games: team.games,
            series: team.seriesIds.size,
            wins: team.wins,
            blue_games: team.blueGames,
            red_games: team.redGames,
            champions: [...team.champions.entries()]
              .map(([championId, stats]) => visibleTeamChampion(
                championNames.get(championId),
                stats,
                suppressedTeamChampionFields.get(`${team.id}\u0000${championId}`),
              ))
              .filter(Boolean)
              .sort((left, right) => left.champion.localeCompare(right.champion)),
          }));

        outputScopes[scopeName] = {
          games: scope.games,
          series: scope.seriesIds.size,
          draft_coverage: {
            games_with_final_full_state: scope.finalStateGames.size,
            games_with_draft_actions: scope.gamesWithDraftActions.size,
            games_with_structured_draft: scope.gamesWithStructuredDraft.size,
            games_missing_final_full_state: scope.games - scope.finalStateGames.size,
          },
          league: {
            champions: leagueChampions,
            loser_next_game_side: countLoserNextGameSides(scope.gameRows),
          },
          teams: outputTeams,
        };
      }

      return {
        metadata: {
          script_version: scriptVersion,
          scopes: [...scopeNames],
          scope_counts: Object.fromEntries([...scopeStates.entries()].map(([name, scope]) => [name, {
            games: scope.games,
            series: scope.seriesIds.size,
          }])),
          license_note: licenseNote,
        },
        scopes: outputScopes,
      };
    },
  };
}

async function buildFromDataDirectory(dataDirectory) {
  if (typeof zlib.createZstdDecompress !== 'function') {
    throw new Error('Node built-in zstd decompression is unavailable.');
  }

  const [games, rosters, teams, characters, lolIndex] = await Promise.all([
    readCsvFile(path.join(dataDirectory, 'meta', 'games.csv')),
    readCsvFile(path.join(dataDirectory, 'meta', 'rosters.csv')),
    readCsvFile(path.join(dataDirectory, 'meta', 'teams.csv')),
    readCsvFile(path.join(dataDirectory, 'meta', 'characters.csv')),
    readCsvFile(path.join(dataDirectory, 'lol', 'series.csv')),
  ]);
  const builder = createAggregateBuilder({ games, rosters, teams, characters });
  const dataRoot = path.resolve(dataDirectory);
  const seenSeries = new Set();

  for (const series of lolIndex) {
    if (!series.series_id || seenSeries.has(series.series_id) || !builder.hasEligibleSeries(series.series_id)) continue;
    seenSeries.add(series.series_id);
    const feedPath = assertPathWithinDataDirectory(dataRoot, series.file);
    const sessions = await readFeedSessions(feedPath);
    for (let index = 0; index < sessions.length; index += 1) {
      const sessionNumber = String(index + 1);
      if (!builder.hasEligibleSession(series.series_id, sessionNumber)) continue;
      builder.addFinalState(series.series_id, sessionNumber, sessions[index].finalState);
    }
  }

  return builder.finalize();
}

async function main() {
  const dataDirectory = path.resolve(
    process.env.STL_DATA_DIR || path.join(projectDirectory, '..', 'stl-hackathon-2026-grid-starter'),
  );
  const aggregate = await buildFromDataDirectory(dataDirectory);
  assertNoForbiddenAggregateKeys(aggregate);
  const outputDirectory = path.join(projectDirectory, 'data', 'aggregates');
  const outputPath = path.join(outputDirectory, 'lol.json');
  const serialized = `${JSON.stringify(aggregate, null, 2)}\n`;
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(outputPath, serialized, 'utf8');

  const summary = Object.fromEntries(Object.entries(aggregate.scopes).map(([name, scope]) => [name, {
    games: scope.games,
    series: scope.series,
    teams: scope.teams.length,
  }]));
  process.stdout.write(`GRID LoL aggregate build complete.\n${JSON.stringify(summary, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('GRID aggregate build failed. No feed contents were logged.\n');
    process.exitCode = 1;
  });
}