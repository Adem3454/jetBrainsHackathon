import type { DraftStep, RuleSet, TeamId } from './types'

export type { RuleSet } from './types'

export const defaultDraftSequence: readonly DraftStep[] = [
  { side: 'blue', action: 'ban' }, { side: 'red', action: 'ban' },
  { side: 'blue', action: 'ban' }, { side: 'red', action: 'ban' },
  { side: 'blue', action: 'ban' }, { side: 'red', action: 'ban' },
  { side: 'blue', action: 'pick' }, { side: 'red', action: 'pick' },
  { side: 'red', action: 'pick' }, { side: 'blue', action: 'pick' },
  { side: 'blue', action: 'pick' }, { side: 'red', action: 'pick' },
  { side: 'red', action: 'ban' }, { side: 'blue', action: 'ban' },
  { side: 'red', action: 'ban' }, { side: 'blue', action: 'ban' },
  { side: 'red', action: 'pick' }, { side: 'blue', action: 'pick' },
  { side: 'blue', action: 'pick' }, { side: 'red', action: 'pick' },
]

export const loserGetsBlue: RuleSet['sidePolicy'] = (_previousGame, winner) => {
  const loser: TeamId = winner === 'A' ? 'B' : 'A'
  return loser === 'A' ? { A: 'blue', B: 'red' } : { A: 'red', B: 'blue' }
}

export const defaultRules: RuleSet = {
  seriesLength: 5,
  fearlessMode: 'hard',
  draftSequence: defaultDraftSequence,
  allowBanLockedChampions: false,
  sidePolicy: loserGetsBlue,
}