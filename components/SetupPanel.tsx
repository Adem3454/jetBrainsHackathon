import { useState } from 'react'
import type { RuleSet, TeamId } from '../lib/domain/types'

export interface Setup {
  seriesLength: RuleSet['seriesLength']
  fearlessMode: RuleSet['fearlessMode']
  names: Record<TeamId, string>
  blueTeam: TeamId
}

export function SetupPanel({ onStart }: { onStart: (setup: Setup) => void }) {
  const [seriesLength, setSeriesLength] = useState<Setup['seriesLength']>(5)
  const [fearlessMode, setFearlessMode] = useState<Setup['fearlessMode']>('hard')
  const [nameA, setNameA] = useState('Team A')
  const [nameB, setNameB] = useState('Team B')
  const [blueTeam, setBlueTeam] = useState<TeamId>('A')

  return (
    <form className="panel setup" onSubmit={event => {
      event.preventDefault()
      onStart({ seriesLength, fearlessMode, names: { A: nameA.trim() || 'Team A', B: nameB.trim() || 'Team B' }, blueTeam })
    }}>
      <h2>Series setup</h2>
      <div className="setup-fields">
        <label>Series length
          <select value={seriesLength} onChange={event => setSeriesLength(Number(event.target.value) as Setup['seriesLength'])}>
            <option value={1}>Bo1</option><option value={3}>Bo3</option><option value={5}>Bo5</option>
          </select>
        </label>
        <label>Fearless mode
          <select value={fearlessMode} onChange={event => setFearlessMode(event.target.value as Setup['fearlessMode'])}>
            <option value="off">Off</option><option value="soft">Soft</option><option value="hard">Hard</option>
          </select>
        </label>
        <label>Team A name<input value={nameA} onChange={event => setNameA(event.target.value)} /></label>
        <label>Team B name<input value={nameB} onChange={event => setNameB(event.target.value)} /></label>
        <label>Starting blue side
          <select value={blueTeam} onChange={event => setBlueTeam(event.target.value as TeamId)}>
            <option value="A">{nameA.trim() || 'Team A'} (A)</option>
            <option value="B">{nameB.trim() || 'Team B'} (B)</option>
          </select>
        </label>
      </div>
      <button className="button-primary" type="submit">Start series</button>
    </form>
  )
}