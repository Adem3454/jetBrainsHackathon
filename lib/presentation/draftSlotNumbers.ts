import type { DraftStep } from '../domain/types'

export function getActionSlotNumbers(draftSequence: readonly DraftStep[]): number[] {
  const counts = { ban: 0, pick: 0 }
  return draftSequence.map(step => {
    counts[step.action] += 1
    return counts[step.action]
  })
}