import { expect, it } from 'vitest'
import { newTable, updateTable, validTablePin } from '../table-dashboard'

it('preserves leading zeroes and rejects malformed PINs', () => {
  expect(validTablePin('0000')).toBe(true)
  for (const pin of [1234, '123', '12345', '１２３４', '1a23', ' 1234']) expect(validTablePin(pin)).toBe(false)
})

it('validates clock edits atomically and clamps the old value when shrinking', () => {
  const table = newTable('0123', 1)
  const full = updateTable(table, { fear: 12, progress: { value: 6 }, consequence: { name: '风暴', total: 12 } }, 2)!
  const next = updateTable(full, { fear: 0, progress: { total: 3 } }, 3)!
  expect(next.progress).toEqual({ ...full.progress, value: 3, total: 3 })
  expect(next.consequence.name).toBe('风暴')
  expect(full.progress.value).toBe(6)
  for (const patch of [null, [], {}, { creatorToken: 'x' }, { fear: -1 }, { fear: 13 }, { fear: 2.5 }, { fear: '4' },
    { progress: { value: 7 } }, { progress: { value: -1 } }, { progress: { total: 2 } }, { consequence: { total: 13 } },
    { fear: 1, progress: { total: 3, value: 4 } }, { consequence: { name: 'x'.repeat(13) } }, { progress: { name: null } },
    { progress: { admin: true } }]) expect(updateTable(table, patch, 2)).toBeNull()
})
