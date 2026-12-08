import { describe, expect, it } from 'vitest'
import { defaultDraftSequence } from '../../lib/domain/rules'
import { getActionSlotNumbers } from '../../lib/presentation/draftSlotNumbers'

describe('getActionSlotNumbers', () => {
  it('numbers picks and bans in their order across both sides', () => {
    const numbers = getActionSlotNumbers(defaultDraftSequence)

    expect(defaultDraftSequence.flatMap((step, index) =>
      step.action === 'pick' && step.side === 'blue' ? [numbers[index]] : [],
    )).toEqual([1, 4, 5, 8, 9])
    expect(defaultDraftSequence.flatMap((step, index) =>
      step.action === 'pick' && step.side === 'red' ? [numbers[index]] : [],
    )).toEqual([2, 3, 6, 7, 10])
    expect(defaultDraftSequence.flatMap((step, index) =>
      step.action === 'ban' ? [numbers[index]] : [],
    )).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('derives numbering from a custom draft sequence', () => {
    expect(getActionSlotNumbers([
      { side: 'red', action: 'pick' },
      { side: 'blue', action: 'ban' },
      { side: 'blue', action: 'pick' },
      { side: 'red', action: 'ban' },
      { side: 'red', action: 'pick' },
    ])).toEqual([1, 1, 2, 2, 3])
  })
})