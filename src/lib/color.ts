import type { RGB, SegmentColor } from '@/types/wled'

/**
 * CSS `rgb(...)` for how a color looks on the LEDs: an RGBW color's white channel is added to
 * each of R, G and B (white LEDs light on top of the colored ones), capped at 255
 */
export function cssRgb([r, g, b, w = 0]: SegmentColor): string {
  const lit = (c: number) => Math.min(255, c + w)
  return `rgb(${lit(r)}, ${lit(g)}, ${lit(b)})`
}

/** '#rrggbb' for a color's RGB channels */
export function rgbToHex([r, g, b]: SegmentColor): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

/** The RGB color for '#rrggbb' (or 'rrggbb'), or null if it isn't one */
export function hexToRgb(hex: string): RGB | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) return null
  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)]
}

/** Whether two colors have the same red, green and blue (white is ignored) */
export const sameRgb = (a: SegmentColor, b: SegmentColor) =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

/**
 * Whether the device's running segment at index `segmentId` (-1: none) has a white channel the user sets: the white bit (2) of its light
 * capabilities (`seglc`, else the ANDed `lc`; `rgbw` on firmware without either). WLED clears
 * the bit when the bus derives white from RGB (auto-white), though colors still have 4 values.
 */
export function hasWhiteChannel(
  leds: { lc?: number; seglc?: number[]; rgbw?: boolean } | undefined,
  segmentId: number,
): boolean {
  if (!leds) return false
  const caps = leds.seglc?.[segmentId] ?? leds.lc
  return caps === undefined ? Boolean(leds.rgbw) : (caps & 2) !== 0
}

/** `color` with its white channel set (0-255) */
export function withWhite([r, g, b]: SegmentColor, white: number): SegmentColor {
  return [r, g, b, white]
}

/** `rgb` with `previous`'s white channel kept (pickers set only RGB; RGBW strips keep their W) */
export function withWhiteOf(rgb: RGB, previous: SegmentColor | undefined): SegmentColor {
  return previous?.length === 4 ? [...rgb, previous[3]] : rgb
}
