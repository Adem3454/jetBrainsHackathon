'use client'

import { useEffect, useState, type ChangeEvent } from 'react'
import { ChampionGrid } from '../components/ChampionGrid'
import { DraftBoard } from '../components/DraftBoard'
import { PoolStatus } from '../components/PoolStatus'
import { SetupPanel, type Setup } from '../components/SetupPanel'
import { useDraft } from '../components/useDraft'
import { loadChampions, type ChampionData } from '../lib/data/champions'
import { parseSession, serializeSession } from '../lib/session'
import type { Session, SessionResult } from '../lib/session'
import type { TeamId } from '../lib/domain/types'

const sessionStorageKey = 'fearless-draft:session:v1'

export default function Home() {
  const [data, setData] = useState<ChampionData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [savedSession, setSavedSession] = useState<{ raw: string; parsed: SessionResult<Session> } | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [transferMessage, setTransferMessage] = useState<string | null>(null)
  const draft = useDraft()

  useEffect(() => {
    let active = true
    loadChampions().then(
      result => { if (active) setData(result) },
      error => { if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load champions.') },
    )
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      try {
        const raw = window.localStorage.getItem(sessionStorageKey)
        if (active && raw !== null) setSavedSession({ raw, parsed: parseSession(raw) })
      } catch {
        if (active) setStorageError('Saved session storage is unavailable.')
      }
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!draft.session) return
    const sessionToSave = draft.session
    let active = true
    queueMicrotask(() => {
      try {
        window.localStorage.setItem(sessionStorageKey, serializeSession(sessionToSave))
        if (active) setStorageError(null)
      } catch {
        if (active) setStorageError('Could not autosave this session. It remains available until this page is closed.')
      }
    })
    return () => { active = false }
  }, [draft.session])

  function startSeries(options: Setup) {
    if (!data) return
    setTransferMessage(null)
    draft.start(options, data.champions.map(champion => champion.id), data.version)
  }

  function discardSavedSession() {
    try {
      window.localStorage.removeItem(sessionStorageKey)
      setSavedSession(null)
      setStorageError(null)
    } catch {
      setStorageError('Could not discard the saved session because local storage is unavailable.')
    }
  }

  function resumeSavedSession() {
    if (!savedSession?.parsed.ok) return
    if (draft.load(savedSession.parsed.value)) {
      setSavedSession(null)
      setTransferMessage(null)
    }
  }

  function exportSession() {
    if (!draft.session) return
    const blob = new Blob([serializeSession(draft.session)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'fearless-draft-session.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  async function importSession(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    try {
      const parsed = parseSession(await file.text())
      if (!parsed.ok) {
        const eventLocation = parsed.error.index < 0 ? '' : ` at event ${parsed.error.index + 1}`
        setTransferMessage(`Import failed${eventLocation}: ${parsed.error.message} (${parsed.error.code}).`)
        return
      }
      if (draft.load(parsed.value)) {
        setSavedSession(null)
        setTransferMessage('Series imported successfully.')
      } else {
        setTransferMessage(draft.error ?? 'The imported session could not be replayed.')
      }
    } catch {
      setTransferMessage('Import failed: could not read the selected file.')
    } finally {
      input.value = ''
    }
  }

  const session = draft.session
  const series = draft.series
  const catalog = data?.champions ?? []
  const sessionChampions = session?.pool.map(id => catalog.find(champion => champion.id === id) ?? { id, name: id }) ?? []

  return (
    <main className="app-shell">
      <header className="page-header">
        <p>Fearless draft organizer</p>
        <h1>Draft board</h1>
      </header>
      {savedSession && (
        <section className="panel saved-session" aria-labelledby="saved-session-heading">
          <h2 id="saved-session-heading">Saved series found</h2>
          {savedSession.parsed.ok ? (
            <>
              <p>Resume {savedSession.parsed.value.setup.teamNames.A} vs {savedSession.parsed.value.setup.teamNames.B} using its saved champion pool and Data Dragon version?</p>
              <div className="action-row">
                <button type="button" onClick={resumeSavedSession}>Resume series</button>
                <button type="button" onClick={discardSavedSession}>Discard</button>
              </div>
            </>
          ) : (
            <>
              <p role="alert">Saved session could not be replayed: {savedSession.parsed.error.message} ({savedSession.parsed.error.code})</p>
              <button type="button" onClick={discardSavedSession}>Discard</button>
            </>
          )}
        </section>
      )}
      <section className="panel transfer-panel" aria-label="Session import and export">
        <label className="file-picker">Import series<input type="file" accept="application/json,.json" onChange={importSession} /></label>
        {session && <button type="button" onClick={exportSession}>Export series</button>}
      </section>
      {storageError && <p className="error" role="alert">{storageError}</p>}
      {transferMessage && <p className={transferMessage.startsWith('Import failed') ? 'error' : 'success-message'} role="status">{transferMessage}</p>}
      {draft.error && <p className="error" role="alert">{draft.error}</p>}
      {series && session ? (
        <>
          <DraftBoard series={series} names={session.setup.teamNames} champions={sessionChampions} version={session.ddragonVersion}>
            {draft.complete ? (
              series.complete ? (
                <p className="panel complete" role="status">Series complete</p>
              ) : (
                <section className="panel result-panel" aria-label="Record game result">
                  <h3>Draft complete</h3>
                  <label>
                    Next game blue side (optional)
                    <select
                      value={draft.nextBlueTeam ?? ''}
                      onChange={event => draft.chooseNextBlueTeam(event.target.value === '' ? null : event.target.value as TeamId)}
                    >
                      <option value="">Default (loser gets blue)</option>
                      <option value="A">{session.setup.teamNames.A}</option>
                      <option value="B">{session.setup.teamNames.B}</option>
                    </select>
                  </label>
                  <div className="action-row">
                    <button className="button-primary" type="button" onClick={() => draft.recordResult('A')}>
                      {session.setup.teamNames.A} won
                    </button>
                    <button className="button-primary" type="button" onClick={() => draft.recordResult('B')}>
                      {session.setup.teamNames.B} won
                    </button>
                  </div>
                </section>
              )
            ) : (
              <ChampionGrid
                champions={sessionChampions}
                version={session.ddragonVersion}
                series={series}
                selected={draft.selected}
                onSelect={draft.select}
                onConfirm={draft.confirm}
              />
            )}
          </DraftBoard>
          <div className="draft-controls">
            <button className="button-secondary" type="button" onClick={draft.undo} disabled={!draft.canUndo}>Undo</button>
          </div>
          <PoolStatus series={series} pool={session.pool} champions={sessionChampions} version={session.ddragonVersion} names={session.setup.teamNames} />
        </>
      ) : savedSession ? null : loadError ? (
        <section className="panel" role="alert">
          <h2>Could not load champions</h2>
          <p>{loadError}</p>
          <button type="button" onClick={() => { setLoadError(null); setAttempt(value => value + 1) }}>Retry</button>
        </section>
      ) : !data ? (
        <p className="panel" role="status">Loading champions…</p>
      ) : (
        <SetupPanel onStart={startSeries} />
      )}
    </main>
  )
}