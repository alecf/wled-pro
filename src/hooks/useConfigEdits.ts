import { useState } from 'react'
import { isPlainObject } from '@/lib/configDiff'

/**
 * Local edits layered over a server config object, for settings screens.
 *
 * `formData` is the server value with edits on top; an edited plain object (from `setNested`,
 * e.g. `recv.bri`) is merged over the *current* server object. The edits hold only what the
 * user changed, never copies of untouched fields, so a refetch shows their new values and
 * `changedFields` (src/lib/configDiff.ts) can't mistake a stale copy for a change. Call `reset()`
 * after saving (and refetching) to drop the edits and show server data again; `reset(saved)`
 * drops them only if they are still the `edits` that were saved (edits made since are kept).
 */
export function useConfigEdits<T extends object>(server: T | undefined) {
  const [edits, setEdits] = useState<Partial<T> | null>(null)

  const formData = { ...server, ...edits } as Record<string, unknown>
  for (const [key, value] of Object.entries(edits ?? {})) {
    const serverValue = (server as Record<string, unknown> | undefined)?.[key]
    if (isPlainObject(value) && isPlainObject(serverValue)) {
      formData[key] = { ...serverValue, ...value }
    }
  }

  const setField = <K extends keyof T>(key: K, value: T[K]) => {
    setEdits((prev) => ({ ...prev, [key]: value }) as Partial<T>)
  }

  const setNested = <K extends keyof T, S extends keyof NonNullable<T[K]>>(
    key: K,
    subKey: S,
    value: NonNullable<T[K]>[S],
  ) => {
    setEdits(
      (prev) =>
        ({
          ...prev,
          [key]: { ...prev?.[key], [subKey]: value },
        }) as Partial<T>,
    )
  }

  return {
    formData: formData as Partial<T>,
    setField,
    setNested,
    edits,
    isDirty: edits !== null,
    reset: (saved?: unknown) =>
      setEdits((prev) => (saved === undefined || prev === saved ? null : prev)),
  }
}
