import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, '..');
const forbiddenKeyNames = new Set(['seriesid', 'gameid', 'startedat', 'player', 'players']);
const copiedMetadataFiles = new Set([
  'characters.csv',
  'games.csv',
  'players.csv',
  'rosters.csv',
  'teams.csv',
  'tournaments.csv',
]);
const forbiddenExtensions = new Set(['.zst', '.jsonl', '.parquet', '.sqlite', '.duckdb']);

function normalizedKeyName(key) {
  return String(key).toLowerCase().replace(/[_-]/g, '');
}

export function forbiddenAggregateKeys(value, found = []) {
  if (Array.isArray(value)) {
    for (const item of value) forbiddenAggregateKeys(item, found);
    return found;
  }
  if (!value || typeof value !== 'object') return found;

  for (const [key, nestedValue] of Object.entries(value)) {
    if (forbiddenKeyNames.has(normalizedKeyName(key))) found.push(key);
    forbiddenAggregateKeys(nestedValue, found);
  }
  return found;
}

export function assertNoForbiddenAggregateKeys(value) {
  const found = forbiddenAggregateKeys(value);
  if (found.length > 0) {
    throw new Error(`Aggregate JSON contains forbidden key(s): ${[...new Set(found)].join(', ')}`);
  }
}

function trackedPathViolations(trackedPath) {
  const normalizedPath = trackedPath.replace(/\\/g, '/');
  const pathParts = normalizedPath.split('/').filter(Boolean);
  const lowerParts = pathParts.map((part) => part.toLowerCase());
  const violations = [];
  const extension = path.posix.extname(normalizedPath).toLowerCase();

  if (forbiddenExtensions.has(extension)) violations.push(`forbidden tracked extension: ${trackedPath}`);
  if (lowerParts.includes('.local')) violations.push(`tracked path inside .local/: ${trackedPath}`);
  if (lowerParts.includes('meta') || copiedMetadataFiles.has(path.posix.basename(normalizedPath).toLowerCase())) {
    violations.push(`tracked copy of GRID meta/: ${trackedPath}`);
  }
  return violations;
}

function readTrackedPaths(rootDirectory) {
  const result = spawnSync('git', ['ls-files', '-z'], {
    cwd: rootDirectory,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) throw new Error('Unable to inspect Git-tracked paths.');
  return result.stdout.split('\u0000').filter(Boolean);
}

export async function inspectDataLicense(rootDirectory = projectDirectory, trackedPaths = null) {
  const paths = trackedPaths ?? readTrackedPaths(rootDirectory);
  const violations = paths.flatMap(trackedPathViolations);
  const aggregateDirectory = path.join(rootDirectory, 'data', 'aggregates');
  let entries = [];
  try {
    entries = await readdir(aggregateDirectory, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Unable to inspect aggregate JSON files.');
  }

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    const filePath = path.join(aggregateDirectory, entry.name);
    let value;
    try {
      value = JSON.parse(await readFile(filePath, 'utf8'));
    } catch {
      violations.push(`invalid aggregate JSON: data/aggregates/${entry.name}`);
      continue;
    }

    const forbiddenKeys = forbiddenAggregateKeys(value);
    if (forbiddenKeys.length > 0) {
      violations.push(`forbidden aggregate key(s) in data/aggregates/${entry.name}: ${[...new Set(forbiddenKeys)].join(', ')}`);
    }
  }
  return violations;
}

async function main() {
  const violations = await inspectDataLicense();
  if (violations.length > 0) {
    process.stderr.write(`Data license check failed:\n${violations.map((item) => `- ${item}`).join('\n')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('OK: no tracked GRID data files/copies or forbidden aggregate keys found.\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('Data license check failed: unable to inspect tracked files or aggregate JSON.\n');
    process.exitCode = 1;
  });
}