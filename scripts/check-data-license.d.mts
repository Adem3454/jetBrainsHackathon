export function forbiddenAggregateKeys(value: unknown, found?: string[]): string[]
export function assertNoForbiddenAggregateKeys(value: unknown): void
export function inspectDataLicense(
  rootDirectory?: string,
  trackedPaths?: string[] | null,
): Promise<string[]>