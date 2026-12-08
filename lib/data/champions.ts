export interface Champion {
  id: string
  name: string
}

export interface ChampionData {
  version: string
  champions: Champion[]
}

const baseUrl = 'https://ddragon.leagueoflegends.com'
const versionsUrl = `${baseUrl}/api/versions.json`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function parseChampions(value: unknown): Champion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const champions: Champion[] = []
  const ids = new Set<string>()
  for (const champion of value) {
    if (!isRecord(champion) || !isNonEmptyString(champion.id) || !isNonEmptyString(champion.name) || ids.has(champion.id)) {
      return null
    }
    ids.add(champion.id)
    champions.push({ id: champion.id, name: champion.name })
  }
  return champions
}

async function fetchJson(url: string, label: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url)
  } catch {
    throw new Error(`Failed to fetch Data Dragon ${label}: network error`)
  }
  if (!response.ok) throw new Error(`Failed to fetch Data Dragon ${label}: HTTP ${response.status}`)
  try {
    return await response.json()
  } catch {
    throw new Error(`Failed to parse Data Dragon ${label}: invalid JSON`)
  }
}

function readCache(version: string): ChampionData | null {
  try {
    const cached = globalThis.localStorage?.getItem(`ddragon:champions:${version}`)
    if (!cached) return null
    const data: unknown = JSON.parse(cached)
    if (!isRecord(data) || data.version !== version) return null
    const champions = parseChampions(data.champions)
    return champions ? { version, champions } : null
  } catch {
    return null
  }
}

export async function loadChampions(): Promise<ChampionData> {
  const versions = await fetchJson(versionsUrl, 'versions')
  if (!Array.isArray(versions) || !isNonEmptyString(versions[0])) {
    throw new Error('Invalid Data Dragon versions response')
  }
  const version = versions[0]
  const cached = readCache(version)
  if (cached) return cached

  const url = `${baseUrl}/cdn/${encodeURIComponent(version)}/data/en_US/champion.json`
  const payload = await fetchJson(url, 'champions')
  if (!isRecord(payload) || !isRecord(payload.data) || ('version' in payload && payload.version !== version)) {
    throw new Error('Invalid Data Dragon champions response')
  }
  const champions = parseChampions(Object.values(payload.data))
  if (!champions) throw new Error('Invalid Data Dragon champions response')

  const result = { version, champions }
  try {
    globalThis.localStorage?.setItem(`ddragon:champions:${version}`, JSON.stringify(result))
  } catch {
    // Storage is optional; the fetched data is still usable.
  }
  return result
}

export function championIconUrl(version: string, id: string): string {
  return `${baseUrl}/cdn/${encodeURIComponent(version)}/img/champion/${encodeURIComponent(id)}.png`
}