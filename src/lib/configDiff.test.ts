import { describe, expect, it } from 'vitest'
import { changedFields } from './configDiff'

describe('changedFields', () => {
  it('keeps only the changed fields, recursing into objects', () => {
    const base = { port0: 21324, recv: { bri: true, col: true }, send: { grp: 1 } }
    const next = { port0: 21324, recv: { bri: true, col: false }, send: { grp: 1 } }
    expect(changedFields(base, next)).toEqual({ recv: { col: false } })
  })

  it('compares arrays whole and reports new keys', () => {
    expect(changedFields({ ins: [1, 2] }, { ins: [1, 3] })).toEqual({ ins: [1, 3] })
    expect(changedFields<{ a?: number; b?: number }>({ a: 1 }, { a: 1, b: 2 })).toEqual({ b: 2 })
  })

  it('is undefined when nothing changed, and everything without a base', () => {
    expect(changedFields({ a: { b: 1 } }, { a: { b: 1 } })).toBeUndefined()
    expect(changedFields(undefined, { a: 1 })).toEqual({ a: 1 })
  })
})
