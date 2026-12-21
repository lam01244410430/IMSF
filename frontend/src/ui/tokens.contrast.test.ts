import { describe, expect, it } from 'vitest'
import { tokens } from './tokens'

function relativeLuminance(hex: string): number {
  const channels = [0, 2, 4].map((index) => {
    const value = parseInt(hex.slice(index + 1, index + 3), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

const textCases: Array<[string, string, string]> = [
  ['primary text on surface', tokens.color.onSurface, tokens.color.surface],
  ['primary text on background', tokens.color.onSurface, tokens.color.background],
  ['secondary text on surface', tokens.color.onSurfaceVariant, tokens.color.surface],
  ['secondary text on background', tokens.color.onSurfaceVariant, tokens.color.background],
  ['read chip text on surface variant', tokens.color.onSurfaceVariant, tokens.color.surfaceVariant],
  ['accent text on surface', tokens.color.accent, tokens.color.surface],
  ['accent text on background', tokens.color.accent, tokens.color.background],
  ['text on accent', tokens.color.onAccent, tokens.color.accent],
  ['text on accent container', tokens.color.onAccentContainer, tokens.color.accentContainer],
  ['text on success container', tokens.color.onSuccessContainer, tokens.color.successContainer],
  ['white text on success', tokens.color.white, tokens.color.success],
  ['white text on error', tokens.color.white, tokens.color.error],
  ['white text on warning', tokens.color.white, tokens.color.warning],
  ['error text on surface', tokens.color.error, tokens.color.surface],
  ['warning text on surface', tokens.color.warning, tokens.color.surface],
]

describe('design token contrast', () => {
  for (const [name, foreground, background] of textCases) {
    it(`keeps ${name} at least 4.5:1`, () => {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5)
    })
  }
})
