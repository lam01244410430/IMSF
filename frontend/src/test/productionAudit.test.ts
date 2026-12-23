import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  analyzeAudit,
  evaluateProductionAudit,
  SWIPER_ADVISORY_TITLE,
  SWIPER_ADVISORY_URL,
} from '../../scripts/check-production-audit.mjs'

const acceptedAudit = {
  vulnerabilities: {
    swiper: {
      via: [{
        name: 'swiper',
        title: SWIPER_ADVISORY_TITLE,
        url: SWIPER_ADVISORY_URL,
      }],
    },
    '@tarojs/components': { via: ['swiper'] },
    '@tarojs/taro': { via: ['@tarojs/components'] },
  },
}

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'imsf-audit-'))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true })
  return root
}

function evaluate(root: string, audit = acceptedAudit) {
  return evaluateProductionAudit({
    sourceRoot: path.join(root, 'src'),
    bundleRoot: path.join(root, 'dist'),
    audit,
  })
}

describe('production dependency audit checker', () => {
  it('passes a clean audit', () => {
    const result = analyzeAudit({ vulnerabilities: {} })
    expect(result.ok).toBe(true)
    expect(result.acceptedSwiperRisk).toBe(false)
  })

  it('accepts only the documented unreachable Taro swiper chain', () => {
    const result = analyzeAudit(acceptedAudit)
    expect(result.ok).toBe(true)
    expect(result.acceptedSwiperRisk).toBe(true)
  })

  it('rejects an unexpected vulnerable package', () => {
    const result = analyzeAudit({
      vulnerabilities: {
        ...acceptedAudit.vulnerabilities,
        other: { via: ['swiper'] },
      },
    })
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('unexpected vulnerable production package: other')
  })

  it('rejects any additional direct advisory', () => {
    const result = analyzeAudit({
      vulnerabilities: {
        ...acceptedAudit.vulnerabilities,
        '@tarojs/components': {
          via: ['swiper', {
            name: '@tarojs/components',
            title: 'another issue',
            url: 'https://github.com/advisories/GHSA-example',
          }],
        },
      },
    })
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('unexpected production advisory')
  })

  it('passes evaluation when neither source nor bundle uses Swiper', () => {
    const root = workspace()
    expect(evaluate(root).ok).toBe(true)
  })

  it('rejects the exception when production source uses Swiper', () => {
    const root = workspace()
    fs.writeFileSync(path.join(root, 'src', 'page.tsx'), '<swiper><swiper-item /></swiper>')
    const result = evaluate(root)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('production source uses it')
  })

  it('rejects the exception when the built bundle contains Swiper implementation code', () => {
    const root = workspace()
    fs.writeFileSync(path.join(root, 'dist', 'vendor.js'), 'swiper.loopFix();')
    const result = evaluate(root)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('Swiper implementation markers')
  })

  it('fails closed when the built bundle is missing', () => {
    const root = workspace()
    fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true })
    const result = evaluate(root)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('bundle directory is missing')
  })
})
