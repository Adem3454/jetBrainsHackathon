import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { championIconUrl, loadChampions } from '../../lib/data/champions'

const versionsUrl = 'https://ddragon.leagueoflegends.com/api/versions.json'
const championUrl = (version: string) => `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`
const cacheKey = (version: string) => `ddragon:champions:${version}`
const champions = [{ id: 'Aatrox', name: 'Aatrox' }, { id: 'MonkeyKing', name: 'Wukong' }]
const payload = (version: string) => ({
  version,
  data: {
    Aatrox: { ...champions[0], title: 'the Darkin Blade' },
    MonkeyKing: { ...champions[1], title: 'the Monkey King' },
  },
})
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })

let fetchMock: ReturnType<typeof vi.fn>
let storage: { getItem: ReturnType<typeof vi.fn>; setItem: ReturnType<typeof vi.fn> }
let entries: Map<string, string>

beforeEach(() => {
  entries = new Map()
  storage = {
    getItem: vi.fn((key: string) => entries.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => entries.set(key, value)),
  }
  fetchMock = vi.fn()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadChampions', () => {
  it('fetches the latest version first, maps champions, and caches the result', async () => {
    fetchMock.mockResolvedValueOnce(json(['15.1.1', '14.24.1'])).mockResolvedValueOnce(json(payload('15.1.1')))

    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
    expect(fetchMock.mock.calls).toEqual([[versionsUrl], [championUrl('15.1.1')]])
    expect(storage.setItem).toHaveBeenCalledWith(cacheKey('15.1.1'), JSON.stringify({ version: '15.1.1', champions }))
  })

  it('checks the version on every call and reuses a valid cache entry', async () => {
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(payload('15.1.1')))
      .mockResolvedValueOnce(json(['15.1.1']))

    await loadChampions()
    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
    expect(fetchMock.mock.calls).toEqual([[versionsUrl], [championUrl('15.1.1')], [versionsUrl]])
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })

  it('fetches and stores new data when the version changes', async () => {
    entries.set(cacheKey('14.24.1'), JSON.stringify({ version: '14.24.1', champions }))
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(payload('15.1.1')))

    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
    expect(fetchMock.mock.calls).toEqual([[versionsUrl], [championUrl('15.1.1')]])
    expect(entries.has(cacheKey('14.24.1'))).toBe(true)
    expect(entries.has(cacheKey('15.1.1'))).toBe(true)
  })

  it('encodes the version in the champion data URL', async () => {
    fetchMock.mockResolvedValueOnce(json(['version / 1'])).mockResolvedValueOnce(json(payload('version / 1')))
    await expect(loadChampions()).resolves.toEqual({ version: 'version / 1', champions })
    expect(fetchMock.mock.calls[1]).toEqual([championUrl('version%20%2F%201')])
  })

  it.each([
    ['invalid JSON', '{'],
    ['wrong version', JSON.stringify({ version: '14.24.1', champions })],
    ['missing champions', JSON.stringify({ version: '15.1.1' })],
    ['empty champions', JSON.stringify({ version: '15.1.1', champions: [] })],
    ['bad champion', JSON.stringify({ version: '15.1.1', champions: [{ id: 'Aatrox', name: '' }] })],
    ['duplicate IDs', JSON.stringify({ version: '15.1.1', champions: [champions[0], champions[0]] })],
  ])('replaces %s in the cache from the network', async (_, cached) => {
    entries.set(cacheKey('15.1.1'), cached)
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(payload('15.1.1')))

    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(entries.get(cacheKey('15.1.1'))).toBe(JSON.stringify({ version: '15.1.1', champions }))
  })

  it.each(['missing', 'getter', 'read', 'write'])('works when storage is unavailable on %s', async mode => {
    if (mode === 'missing') vi.stubGlobal('localStorage', undefined)
    if (mode === 'getter') Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('denied') } })
    if (mode === 'read') storage.getItem.mockImplementation(() => { throw new Error('denied') })
    if (mode === 'write') storage.setItem.mockImplementation(() => { throw new Error('quota') })
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(payload('15.1.1')))

    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
  })

  it.each([[], {}, [''], ['   '], [123], [null]].map(value => ({ value })))('rejects malformed version responses: $value', async ({ value }) => {
    fetchMock.mockResolvedValueOnce(json(value))
    await expect(loadChampions()).rejects.toThrow(/version/i)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(storage.getItem).not.toHaveBeenCalled()
  })

  it.each([
    null,
    {},
    { data: [] },
    { data: {} },
    { data: { Aatrox: null } },
    { data: { Aatrox: { id: '', name: 'Aatrox' } } },
    { data: { Aatrox: { id: 'Aatrox', name: '  ' } } },
    { data: { Aatrox: champions[0], Duplicate: champions[0] } },
    { ...payload('14.24.1') },
  ])('rejects malformed champion responses: %j', async value => {
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(value))
    await expect(loadChampions()).rejects.toThrow(/champion/i)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it.each(['version', 'champion'])('reports HTTP, network, and JSON errors at the %s stage', async stage => {
    for (const [failure, detail] of [
      [() => Promise.reject(new Error('offline')), /network error/i],
      [() => Promise.resolve(new Response('unavailable', { status: 503 })), /HTTP 503/],
      [() => Promise.resolve(new Response('{', { status: 200 })), /invalid JSON/i],
    ] as const) {
      fetchMock.mockReset()
      if (stage === 'champion') fetchMock.mockResolvedValueOnce(json(['15.1.1']))
      fetchMock.mockImplementationOnce(failure)
      const request = loadChampions()
      await expect(request).rejects.toThrow(new RegExp(stage, 'i'))
      await expect(request).rejects.toThrow(detail)
      expect(storage.setItem).not.toHaveBeenCalled()
    }
  })

  it('retries from the version endpoint after a failure rather than retaining it', async () => {
    fetchMock.mockResolvedValueOnce(json(['15.1.1'])).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(json(['15.1.1'])).mockResolvedValueOnce(json(payload('15.1.1')))

    await expect(loadChampions()).rejects.toThrow(/champion/i)
    await expect(loadChampions()).resolves.toEqual({ version: '15.1.1', champions })
    expect(fetchMock.mock.calls).toEqual([[versionsUrl], [championUrl('15.1.1')], [versionsUrl], [championUrl('15.1.1')]])
  })

  it('does not use a stale cache when the version request fails', async () => {
    entries.set(cacheKey('14.24.1'), JSON.stringify({ version: '14.24.1', champions }))
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await expect(loadChampions()).rejects.toThrow(/version/i)
    expect(storage.getItem).not.toHaveBeenCalled()
  })
})

describe('championIconUrl', () => {
  it('uses the requested version and encodes path components', () => {
    expect(championIconUrl('15.1.1', 'MonkeyKing')).toBe('https://ddragon.leagueoflegends.com/cdn/15.1.1/img/champion/MonkeyKing.png')
    expect(championIconUrl('version / 1', 'A B')).toBe('https://ddragon.leagueoflegends.com/cdn/version%20%2F%201/img/champion/A%20B.png')
  })
})