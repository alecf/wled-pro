import { describe, expect, it } from 'vitest'
import { cssRgb, hasWhiteChannel, hexToRgb, rgbToHex, sameRgb } from './color'

describe('color', () => {
  it('converts between RGB and hex', () => {
    expect(rgbToHex([255, 160, 0])).toBe('#ffa000')
    expect(rgbToHex([0, 5, 16])).toBe('#000510')
    expect(hexToRgb('#ffa000')).toEqual([255, 160, 0])
    expect(hexToRgb('00FF10')).toEqual([0, 255, 16])
  })

  it('rejects strings that are not #rrggbb', () => {
    expect(hexToRgb('#fff')).toBeNull()
    expect(hexToRgb('red')).toBeNull()
  })

  it('shows an RGBW color with its white light added', () => {
    expect(cssRgb([10, 20, 30])).toBe('rgb(10, 20, 30)')
    expect(cssRgb([0, 0, 0, 200])).toBe('rgb(200, 200, 200)')
    expect(cssRgb([255, 100, 0, 80])).toBe('rgb(255, 180, 80)')
  })

  it('compares RGB, ignoring white', () => {
    expect(sameRgb([1, 2, 3], [1, 2, 3, 80])).toBe(true)
    expect(sameRgb([1, 2, 3], [1, 2, 4])).toBe(false)
  })

  it("reads a segment's white channel from its light capabilities", () => {
    // Per segment first: one RGB-only segment doesn't hide white on an RGBW one
    expect(hasWhiteChannel({ lc: 1, seglc: [1, 3] }, 1)).toBe(true)
    expect(hasWhiteChannel({ lc: 1, seglc: [1, 3] }, 0)).toBe(false)
    // Auto-white (white derived from RGB) clears the bit even with rgbw
    expect(hasWhiteChannel({ lc: 1, rgbw: true }, 0)).toBe(false)
    expect(hasWhiteChannel({ lc: 3 }, 5)).toBe(true)
    // No running segment with that range: the ANDed lc
    expect(hasWhiteChannel({ lc: 3, seglc: [3] }, -1)).toBe(true)
    expect(hasWhiteChannel({ rgbw: true }, 0)).toBe(true)
    expect(hasWhiteChannel(undefined, 0)).toBe(false)
  })
})
