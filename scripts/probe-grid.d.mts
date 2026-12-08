export type CsvRecord = Record<string, string | undefined>

export function parseCsv(text: string): CsvRecord[]
export function summarizeGames(games: CsvRecord[]): {
  games: number
  series: number
  byTitle: Record<string, {
    games: number
    series: number
    sessionValidFalse: number
    finishedFalse: number
    patchRange: { min: string; max: string } | null
  }>
  patchRange: { min: string; max: string } | null
  sessionValidFalse: number
  finishedFalse: number
}
export function analyzeChampionRepetition(
  games: CsvRecord[],
  rosters: CsvRecord[],
  eventBySeries?: Map<string, string>,
): Record<string, unknown>
export function analyzeLoserNextSide(games: CsvRecord[]): Record<string, unknown>
export function extractDraftSequence(game: unknown): Array<[string, string]> | null
export function readCsvFile(filePath: string): Promise<CsvRecord[]>
export function readFeedSessions(feedPath: string): Promise<Array<{ finalState: unknown; sawEvents: boolean }>>
export function assertPathWithinDataDirectory(dataDirectory: string, relativePath: string): string