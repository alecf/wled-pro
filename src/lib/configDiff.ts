/** A JSON object (not an array or null) */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The parts of `next` that differ from `base`, recursing into nested objects (arrays and other
 * values are compared whole). WLED's `/json/cfg` keeps every field a POST leaves out, so a
 * settings save sends only this: a stale cached value of a field the screen didn't change
 * can't overwrite a change made elsewhere (e.g. in WLED's own UI). `undefined` if nothing
 * changed.
 */
export function changedFields<T extends object>(
  base: T | undefined,
  next: T,
): Partial<T> | undefined {
  if (!base) return next
  const changes: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(next)) {
    const old = (base as Record<string, unknown>)[key]
    if (isPlainObject(value) && isPlainObject(old)) {
      const nested = changedFields(old, value)
      if (nested !== undefined) changes[key] = nested
    } else if (JSON.stringify(value) !== JSON.stringify(old)) {
      changes[key] = value
    }
  }
  return Object.keys(changes).length > 0 ? (changes as Partial<T>) : undefined
}
