/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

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

function hexVariables(css: string): Record<string, string> {
  const variables: Record<string, string> = {}
  for (const match of css.matchAll(/(--im-[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    variables[match[1]] = match[2].toLowerCase()
  }
  return variables
}

const css = readFileSync('src/index.css', 'utf8')
const darkStart = css.indexOf('[data-theme="imsf-swiss-dark"]')
const darkEnd = css.indexOf('\nhtml,', darkStart)
const lightVariables = hexVariables(css.slice(0, darkStart))
const darkVariables = hexVariables(css.slice(darkStart, darkEnd))

const textCases: Array<[string, string, string]> = [
  ['body text on background', '--im-text', '--im-bg'],
  ['body text on surface', '--im-text', '--im-surface'],
  ['body text on secondary surface', '--im-text', '--im-surface-2'],
  ['muted text on surface', '--im-muted', '--im-surface'],
  ['muted text on secondary surface', '--im-muted', '--im-surface-2'],
  ['accent text on surface', '--im-accent-text', '--im-surface'],
  ['accent text on secondary surface', '--im-accent-text', '--im-surface-2'],
  ['text on accent', '--im-on-accent', '--im-accent'],
  ['success text on surface', '--im-success-text', '--im-surface'],
  ['success text on chip', '--im-success-text', '--im-chip-success-bg'],
  ['error text on surface', '--im-error-text', '--im-surface'],
  ['error text on chip', '--im-error-text', '--im-chip-error-bg'],
  ['warning text on surface', '--im-warning-text', '--im-surface'],
  ['warning text on chip', '--im-warning-text', '--im-chip-warning-bg'],
  ['hero text on hero background', '--im-hero-text', '--im-hero-bg'],
  ['muted hero text on hero background', '--im-hero-muted', '--im-hero-bg'],
  ['accent hero text on hero background', '--im-hero-accent-text', '--im-hero-bg'],
  ['hero check icon on hero background', '--im-hero-check', '--im-hero-bg'],
  ['success notice text on success surface', '--im-notice-success-text', '--im-chip-success-bg'],
]

function expectTextContrast(themeName: string, variables: Record<string, string>) {
  describe(`${themeName} theme contrast`, () => {
    for (const [name, foregroundKey, backgroundKey] of textCases) {
      it(`keeps ${name} at least 4.5:1`, () => {
        expect(variables[foregroundKey], foregroundKey).toBeDefined()
        expect(variables[backgroundKey], backgroundKey).toBeDefined()
        expect(contrastRatio(variables[foregroundKey], variables[backgroundKey]))
          .toBeGreaterThanOrEqual(4.5)
      })
    }

    it('keeps the keyboard focus ring at least 3:1 on surfaces', () => {
      expect(contrastRatio(variables['--im-focus'], variables['--im-surface']))
        .toBeGreaterThanOrEqual(3)
    })
  })
}

expectTextContrast('light', lightVariables)
expectTextContrast('dark', darkVariables)
