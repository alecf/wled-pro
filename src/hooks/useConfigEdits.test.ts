import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useConfigEdits } from './useConfigEdits'

type Sync = { port0: number; recv: { bri: boolean; col: boolean } }

describe('useConfigEdits', () => {
  it('keeps only the edited nested key, merged over the current server object', () => {
    const initial: Sync = { port0: 1, recv: { bri: true, col: true } }
    const { result, rerender } = renderHook(({ server }) => useConfigEdits<Sync>(server), {
      initialProps: { server: initial },
    })
    act(() => result.current.setNested('recv', 'col', false))
    expect(result.current.edits).toEqual({ recv: { col: false } })
    expect(result.current.formData.recv).toEqual({ bri: true, col: false })

    // A refetch shows a change made elsewhere instead of the value from before the edit
    rerender({ server: { port0: 1, recv: { bri: false, col: true } } })
    expect(result.current.formData.recv).toEqual({ bri: false, col: false })
  })
})
