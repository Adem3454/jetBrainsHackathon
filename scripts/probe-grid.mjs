import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import * as zlib from 'node:zlib';

const createZstdDecompress = zlib.createZstdDecompress;

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, '..');

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  row.push(field);
  if (row.some((value) => value.length > 0)) rows.push(row);

  const [headers = [], ...records] = rows;
  return records.map((values) => Object.fromEntries(
    headers.map((header, index) => [header, values[index] ?? '']),
  ));
}

function parseBoolean(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return null;
}

function numericPatchParts(value) {
  return String(value ?? '').match(/\d+/g)?.map(Number) ?? [];
}

function comparePatches(left, right) {
  const leftParts = numericPatchParts(left);
  const rightParts = numericPatchParts(right);
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? -1) - (rightParts[index] ?? -1);
    if (difference !== 0) return difference;
  }

  return String(left).localeCompare(String(right), undefined, { numeric: true });
}

export function summarizeGames(games) {
  const byTitle = {};
  const seriesByTitle = new Map();
  const patchesByTitle = new Map();

  for (const game of games) {
    const title = game.title || 'unknown';
    byTitle[title] ??= {
      games: 0,
      sessionValidFalse: 0,
      finishedFalse: 0,
      patchRange: null,
    };
    byTitle[title].games += 1;

    if (parseBoolean(game.session_valid) === false) byTitle[title].sessionValidFalse += 1;
    if (parseBoolean(game.finished) === false) byTitle[title].finishedFalse += 1;

    if (game.series_id) {
      if (!seriesByTitle.has(title)) seriesByTitle.set(title, new Set());
      seriesByTitle.get(title).add(game.series_id);
    }

    if (game.patch) {
      if (!patchesByTitle.has(title)) patchesByTitle.set(title, []);
      patchesByTitle.get(title).push(game.patch);
    }
  }

  for (const title of Object.keys(byTitle)) {
    byTitle[title].series = seriesByTitle.get(title)?.size ?? 0;
    const patches = patchesByTitle.get(title) ?? [];
    if (patches.length > 0) {
      byTitle[title].patchRange = {
        min: patches.reduce((min, patch) => comparePatches(patch, min) < 0 ? patch : min),
        max: patches.reduce((max, patch) => comparePatches(patch, max) > 0 ? patch : max),
      };
    }
  }

  const patches = [...patchesByTitle.values()].flat();
  const seriesCount = [...seriesByTitle.values()].reduce((total, series) => total + series.size, 0);

  return {
    games: games.length,
    series: seriesCount,
    byTitle,
    patchRange: patches.length === 0 ? null : {
      min: patches.reduce((min, patch) => comparePatches(patch, min) < 0 ? patch : min),
      max: patches.reduce((max, patch) => comparePatches(patch, max) > 0 ? patch : max),
    },
    sessionValidFalse: Object.values(byTitle).reduce((total, item) => total + item.sessionValidFalse, 0),
    finishedFalse: Object.values(byTitle).reduce((total, item) => total + item.finishedFalse, 0),
  };
}

function sessionKey(row) {
  return `${row.title}\u0000${row.series_id}\u0000${row.session || '1'}`;
}

function compareGameNumbers(left, right) {
  return Number(left.game_number) - Number(right.game_number);
}

function isValidFinishedGame(game) {
  return parseBoolean(game.finished) === true && parseBoolean(game.session_valid) === true;
}

export function analyzeChampionRepetition(games, rosters, eventBySeries = new Map()) {
  const gamesBySeries = new Map();
  const rostersByGame = new Map();

  for (const roster of rosters) {
    if (!roster.game_id || !roster.character_id) continue;
    const key = `${sessionKey(roster)}\u0000${roster.game_id}`;
    if (!rostersByGame.has(key)) rostersByGame.set(key, new Set());
    rostersByGame.get(key).add(roster.character_id);
  }

  for (const game of games) {
    if (game.title !== 'lol' || !isValidFinishedGame(game) || !game.series_id) continue;
    const key = sessionKey(game);
    if (!gamesBySeries.has(key)) gamesBySeries.set(key, []);
    gamesBySeries.get(key).push(game);
  }

  const result = {
    candidateSeries: 0,
    eligibleSeries: 0,
    repeatedChampionSeries: 0,
    neverRepeatedSeries: 0,
    excludedInsufficientRosters: 0,
    byTournament: {},
  };

  for (const seriesGames of gamesBySeries.values()) {
    if (seriesGames.length < 2) continue;
    result.candidateSeries += 1;

    const firstGame = seriesGames[0];
    const eventKey = `lol\u0000${firstGame.series_id}`;
    const tournament = eventBySeries.get(eventKey) || 'unknown';
    result.byTournament[tournament] ??= {
      candidateSeries: 0,
      eligibleSeries: 0,
      repeatedChampionSeries: 0,
      neverRepeatedSeries: 0,
      excludedInsufficientRosters: 0,
    };
    const tournamentCounts = result.byTournament[tournament];
    tournamentCounts.candidateSeries += 1;

    const championGames = new Map();
    let hasRosterForEveryGame = true;
    for (const game of seriesGames) {
      const rosterKey = `${sessionKey(game)}\u0000${game.game_id}`;
      const champions = rostersByGame.get(rosterKey);
      if (!champions || champions.size === 0) {
        hasRosterForEveryGame = false;
        break;
      }

      for (const champion of champions) {
        if (!championGames.has(champion)) championGames.set(champion, new Set());
        championGames.get(champion).add(game.game_id);
      }
    }

    if (!hasRosterForEveryGame) {
      result.excludedInsufficientRosters += 1;
      tournamentCounts.excludedInsufficientRosters += 1;
      continue;
    }

    result.eligibleSeries += 1;
    tournamentCounts.eligibleSeries += 1;
    const repeated = [...championGames.values()].some((gameIds) => gameIds.size > 1);
    if (repeated) {
      result.repeatedChampionSeries += 1;
      tournamentCounts.repeatedChampionSeries += 1;
    } else {
      result.neverRepeatedSeries += 1;
      tournamentCounts.neverRepeatedSeries += 1;
    }
  }

  return result;
}

function getTeamId(game, number) {
  return game[`team${number}_id`] || '';
}

function getTeamSide(game, teamId) {
  if (teamId && game.team1_id === teamId) return String(game.team1_side || '').toLowerCase();
  if (teamId && game.team2_id === teamId) return String(game.team2_side || '').toLowerCase();
  return '';
}

export function analyzeLoserNextSide(games) {
  const gamesBySeries = new Map();
  const result = {
    blue: 0,
    red: 0,
    otherSide: 0,
    excludedGameNumberGap: 0,
    excludedNoWinner: 0,
    excludedNoNextSide: 0,
    byTitle: {},
  };

  for (const game of games) {
    if (game.title !== 'lol') continue;
    if (!isValidFinishedGame(game) || !game.series_id) continue;
    const key = sessionKey(game);
    if (!gamesBySeries.has(key)) gamesBySeries.set(key, []);
    gamesBySeries.get(key).push(game);
  }

  for (const seriesGames of gamesBySeries.values()) {
    seriesGames.sort(compareGameNumbers);
    for (let index = 0; index < seriesGames.length - 1; index += 1) {
      const game = seriesGames[index];
      const nextGame = seriesGames[index + 1];
      const title = game.title || 'unknown';
      result.byTitle[title] ??= { blue: 0, red: 0, otherSide: 0, computable: 0 };

      if (Number(nextGame.game_number) !== Number(game.game_number) + 1) {
        result.excludedGameNumberGap += 1;
        continue;
      }

      const winnerId = game.winner_team_id;
      const team1Id = getTeamId(game, 1);
      const team2Id = getTeamId(game, 2);
      const loserId = winnerId === team1Id ? team2Id : winnerId === team2Id ? team1Id : '';
      if (!winnerId || !loserId) {
        result.excludedNoWinner += 1;
        continue;
      }

      const side = getTeamSide(nextGame, loserId);
      if (!side) {
        result.excludedNoNextSide += 1;
        continue;
      }

      if (side === 'blue') {
        result.blue += 1;
        result.byTitle[title].blue += 1;
      } else if (side === 'red') {
        result.red += 1;
        result.byTitle[title].red += 1;
      } else {
        result.otherSide += 1;
        result.byTitle[title].otherSide += 1;
      }
      result.byTitle[title].computable += 1;
    }
  }

  return result;
}

function canonicalSide(value) {
  const side = String(value ?? '').toLowerCase();
  if (side.includes('blue')) return 'blue';
  if (side.includes('red')) return 'red';
  return null;
}

function teamIdFromDraftAction(action) {
  const team = action.team ?? action.actor ?? action.drafter;
  if (typeof team === 'string' || typeof team === 'number') return String(team);
  if (team && typeof team === 'object') return String(team.id ?? team.teamId ?? team.team_id ?? '');
  return String(action.teamId ?? action.team_id ?? '');
}

function actionName(action) {
  const value = action.action ?? action.actionType ?? action.type;
  const name = typeof value === 'object' && value !== null
    ? value.action ?? value.type ?? value.name
    : value;
  if (typeof name !== 'string') return null;
  const normalized = name.toLowerCase();
  if (normalized.includes('pick')) return 'pick';
  if (normalized.includes('ban')) return 'ban';
  return null;
}

export function extractDraftSequence(game) {
  if (!Array.isArray(game?.draftActions) || game.draftActions.length === 0) return null;

  const teamSides = new Map();
  for (const team of Array.isArray(game.teams) ? game.teams : []) {
    const teamId = team.id ?? team.teamId ?? team.team_id;
    const side = canonicalSide(team.side);
    if (teamId != null && side) teamSides.set(String(teamId), side);
  }

  const sequence = [];
  for (const draftAction of game.draftActions) {
    if (!draftAction || typeof draftAction !== 'object' || Array.isArray(draftAction)) return null;
    const team = draftAction.team ?? draftAction.actor ?? draftAction.drafter;
    const directSide = typeof draftAction.side === 'string'
      ? canonicalSide(draftAction.side)
      : team && typeof team === 'object' ? canonicalSide(team.side) : null;
    const side = directSide || teamSides.get(teamIdFromDraftAction(draftAction));
    const action = actionName(draftAction);
    if (!side || !action) return null;
    sequence.push([side, action]);
  }

  return sequence;
}

function getSessionValidity(games) {
  const validity = new Map();
  const valuesBySession = new Map();

  for (const game of games) {
    const key = sessionKey(game);
    if (!valuesBySession.has(key)) valuesBySession.set(key, new Set());
    const parsed = parseBoolean(game.session_valid);
    if (parsed !== null) valuesBySession.get(key).add(parsed);
  }

  for (const [key, values] of valuesBySession) {
    validity.set(key, values.size === 1 ? [...values][0] : null);
  }
  return validity;
}

function getFeedBoundaryType(event) {
  const type = String(event?.type ?? '').toLowerCase();
  return type === 'grid-started-feed' || type.endsWith('-started-feed');
}

export async function readFeedSessions(feedPath) {
  const sessions = [];
  let current = { finalState: null, sawEvents: false };
  const input = createReadStream(feedPath).pipe(createZstdDecompress());
  const lines = createInterface({ input, crlfDelay: Infinity });
  let lineNumber = 0;

  try {
    for await (const line of lines) {
      lineNumber += 1;
      let envelope;
      try {
        envelope = JSON.parse(line);
      } catch (error) {
        throw new Error(`Invalid JSON in a feed at line ${lineNumber}: ${error.message}`);
      }

      for (const event of envelope.events ?? []) {
        if (getFeedBoundaryType(event) && current.sawEvents) {
          sessions.push(current);
          current = { finalState: null, sawEvents: false };
        }
        current.sawEvents = true;
        if (event.includesFullState === true && event.seriesState) current.finalState = event.seriesState;
      }
    }
  } finally {
    lines.close();
  }

  if (current.sawEvents || sessions.length === 0) sessions.push(current);
  return sessions;
}

function collectDraftAggregates(finalState, sequenceCounts, shapeCounts) {
  const games = Array.isArray(finalState?.games) ? finalState.games : [];
  let hasStructuredDraft = false;

  for (const game of games) {
    if (!Array.isArray(game?.draftActions)) continue;
    shapeCounts.gamesWithDraftArray += 1;
    if (game.draftActions.length > 0 && game.draftActions.every((action) => (
      action !== null && typeof action === 'object' && !Array.isArray(action)
    ))) {
      hasStructuredDraft = true;
    }

    for (const action of game.draftActions) {
      if (action && typeof action === 'object' && !Array.isArray(action)) {
        shapeCounts.objectEntries += 1;
        for (const key of Object.keys(action)) {
          shapeCounts.entryFieldCounts[key] = (shapeCounts.entryFieldCounts[key] ?? 0) + 1;
        }
        if (typeof action.type === 'string') {
          shapeCounts.actionTypeCounts[action.type] = (shapeCounts.actionTypeCounts[action.type] ?? 0) + 1;
        }
        if (action.drafter && typeof action.drafter === 'object' && !Array.isArray(action.drafter)) {
          for (const key of Object.keys(action.drafter)) {
            shapeCounts.drafterFieldCounts[key] = (shapeCounts.drafterFieldCounts[key] ?? 0) + 1;
          }
        }
      } else {
        shapeCounts.nonObjectEntries += 1;
      }
    }

    const sequence = extractDraftSequence(game);
    if (sequence) {
      const key = JSON.stringify(sequence);
      sequenceCounts.set(key, (sequenceCounts.get(key) ?? 0) + 1);
      shapeCounts.gamesWithCompleteSequence += 1;
    } else if (game.draftActions.length > 0) {
      shapeCounts.gamesWithUnclassifiedSequence += 1;
    }
  }

  return hasStructuredDraft;
}

function summarizeDraftSequences(sequenceCounts) {
  return [...sequenceCounts.entries()]
    .map(([sequence, games]) => ({ sequence: JSON.parse(sequence), games }))
    .sort((left, right) => right.games - left.games || JSON.stringify(left.sequence).localeCompare(JSON.stringify(right.sequence)));
}

function parseLimit(args) {
  let limit = 50;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--limit') {
      const value = args[index + 1];
      if (value === undefined) throw new Error('--limit requires an integer value.');
      limit = Number(value);
      index += 1;
    } else if (argument.startsWith('--limit=')) {
      limit = Number(argument.slice('--limit='.length));
    } else {
      throw new Error(`Unknown option: ${argument}`);
    }
  }
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('--limit must be a positive integer.');
  return limit;
}

export async function readCsvFile(filePath) {
  return parseCsv(await readFile(filePath, 'utf8'));
}

export function assertPathWithinDataDirectory(dataDirectory, relativePath) {
  const resolved = path.resolve(dataDirectory, relativePath);
  const relative = path.relative(dataDirectory, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('The GRID index contains a feed path outside the configured data directory.');
  }
  return resolved;
}

async function buildSummary({ dataDirectory, limit }) {
  const games = await readCsvFile(path.join(dataDirectory, 'meta', 'games.csv'));
  const rosters = await readCsvFile(path.join(dataDirectory, 'meta', 'rosters.csv'));
  const lolIndex = await readCsvFile(path.join(dataDirectory, 'lol', 'series.csv'));
  const metadata = summarizeGames(games);
  const eventBySeries = new Map(lolIndex.map((series) => [`lol\u0000${series.series_id}`, series.event || 'unknown']));
  const repetition = analyzeChampionRepetition(games, rosters, eventBySeries);
  const loserNextSide = analyzeLoserNextSide(games);
  const sessionValidity = getSessionValidity(games);
  const indexedSeries = [];
  const seenSeries = new Set();
  for (const series of lolIndex) {
    if (!series.series_id || seenSeries.has(series.series_id)) continue;
    seenSeries.add(series.series_id);
    indexedSeries.push(series);
  }
  const selectedSeries = indexedSeries.slice(0, limit);

  const feedSummary = {
    limit,
    indexedSeriesAvailable: indexedSeries.length,
    seriesScanned: 0,
    validSessionsRead: 0,
    invalidSessionsSkipped: 0,
    unknownValiditySessionsSkipped: 0,
    seriesWithStructuredDraft: 0,
    draftShape: {
      gamesWithDraftArray: 0,
      objectEntries: 0,
      nonObjectEntries: 0,
      gamesWithCompleteSequence: 0,
      gamesWithUnclassifiedSequence: 0,
      entryFieldCounts: {},
      actionTypeCounts: {},
      drafterFieldCounts: {},
    },
    fullDraftSequences: [],
  };
  const sequenceCounts = new Map();
  const dataRoot = path.resolve(dataDirectory);

  for (const series of selectedSeries) {
    feedSummary.seriesScanned += 1;
    const feedPath = assertPathWithinDataDirectory(dataRoot, series.file);
    const sessions = await readFeedSessions(feedPath);
    let seriesHasStructuredDraft = false;

    for (let index = 0; index < sessions.length; index += 1) {
      const sessionNumber = String(index + 1);
      const validity = sessionValidity.get(`lol\u0000${series.series_id}\u0000${sessionNumber}`);
      if (validity === false) {
        feedSummary.invalidSessionsSkipped += 1;
        continue;
      }
      if (validity !== true) {
        feedSummary.unknownValiditySessionsSkipped += 1;
        continue;
      }

      feedSummary.validSessionsRead += 1;
      if (sessions[index].finalState) {
        if (collectDraftAggregates(sessions[index].finalState, sequenceCounts, feedSummary.draftShape)) {
          seriesHasStructuredDraft = true;
        }
      }
    }

    if (seriesHasStructuredDraft) feedSummary.seriesWithStructuredDraft += 1;
  }

  feedSummary.fullDraftSequences = summarizeDraftSequences(sequenceCounts);

  return {
    metadata,
    lolFeedSample: feedSummary,
    championRepetition: repetition,
    loserNextGameSide: loserNextSide,
    assumptions: [
      'Metadata totals use all rows in meta/games.csv; the --limit applies only to streaming LoL feed analysis.',
      'A structured final-state draft is a non-empty draftActions array whose entries are objects; full sequences are counted only when every entry resolves to a blue/red side and pick/ban action.',
      'Champion repetition uses distinct character_id values from rosters.csv across valid, finished LoL games; a series is excluded if any such game has no roster character records.',
      'Side selection counts only LoL blue/red sides and requires consecutive game_number values, valid finished games, a known winner, and the losing team present in the next game.',
      'VALORANT side labels are not included in the blue/red side-selection result.',
    ],
  };
}

async function main(args) {
  if (typeof createZstdDecompress !== 'function') {
    throw new Error('This Node version does not provide built-in zstd decompression; no GRID feeds were read.');
  }

  const limit = parseLimit(args);
  const dataDirectory = path.resolve(
    process.env.STL_DATA_DIR || path.join(projectDirectory, '..', 'stl-hackathon-2026-grid-starter'),
  );
  const summary = await buildSummary({ dataDirectory, limit });
  const outputDirectory = path.join(projectDirectory, 'out');
  await mkdir(outputDirectory, { recursive: true });
  const serialized = `${JSON.stringify(summary, null, 2)}\n`;
  await writeFile(path.join(outputDirectory, 'probe-summary.json'), serialized, 'utf8');
  process.stdout.write(serialized);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`GRID probe failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}