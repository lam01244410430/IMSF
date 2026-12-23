#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SWIPER_ADVISORY_URL = 'https://github.com/advisories/GHSA-hmx5-qpq5-p643'
export const SWIPER_ADVISORY_TITLE = 'Prototype pollution in swiper'

const ALLOWED_SWIPER_CHAIN = new Set(['swiper', '@tarojs/components', '@tarojs/taro'])
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])
const SWIPER_USAGE_PATTERN = /<\s*(?:Swiper|SwiperItem)\b/i
const SWIPER_BUNDLE_MARKERS = [
  'loopFix',
  'touchReleaseOnEdges',
  'virtualTranslate',
  'ssr-window',
  'swiper-bundle',
]

function collectFiles(root, extensions) {
  if (!fs.existsSync(root)) return []
  const files = []
  const pending = [root]
  while (pending.length > 0) {
    const current = pending.pop()
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        pending.push(fullPath)
      } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
        files.push(fullPath)
      }
    }
  }
  return files.sort()
}

export function scanSourceForSwiper(sourceRoot) {
  const offenders = []
  for (const file of collectFiles(sourceRoot, SOURCE_EXTENSIONS)) {
    const normalized = file.split(path.sep).join('/')
    const basename = path.basename(file)
    if (normalized.includes('/src/test/') || basename.includes('.test.')) continue
    if (SWIPER_USAGE_PATTERN.test(fs.readFileSync(file, 'utf8'))) {
      offenders.push(normalized)
    }
  }
  return offenders
}

export function scanBundleForSwiper(bundleRoot) {
  if (!fs.existsSync(bundleRoot)) {
    return { missing: true, offenders: [] }
  }
  const offenders = []
  for (const file of collectFiles(bundleRoot, new Set(['.js']))) {
    const text = fs.readFileSync(file, 'utf8')
    const markers = SWIPER_BUNDLE_MARKERS.filter((marker) => text.includes(marker))
    if (markers.length > 0) {
      offenders.push({ file: file.split(path.sep).join('/'), markers })
    }
  }
  return { missing: false, offenders }
}

function directAdvisories(vulnerabilities) {
  const advisories = []
  for (const [packageName, vulnerability] of Object.entries(vulnerabilities)) {
    for (const via of vulnerability.via ?? []) {
      if (typeof via === 'object' && via !== null) {
        advisories.push({ ...via, packageName })
      }
    }
  }
  return advisories
}

function isAcceptedSwiperAdvisory(advisory) {
  return advisory.name === 'swiper'
    && advisory.title === SWIPER_ADVISORY_TITLE
    && advisory.url === SWIPER_ADVISORY_URL
}

export function analyzeAudit(audit) {
  const vulnerabilities = audit?.vulnerabilities ?? {}
  const packageNames = Object.keys(vulnerabilities).sort()
  if (packageNames.length === 0) {
    return { ok: true, acceptedSwiperRisk: false, problems: [], packageNames }
  }

  const problems = []
  if (!vulnerabilities.swiper) {
    problems.push('vulnerability chain does not contain the documented swiper advisory target')
  }
  for (const packageName of packageNames) {
    if (!ALLOWED_SWIPER_CHAIN.has(packageName)) {
      problems.push(`unexpected vulnerable production package: ${packageName}`)
    }
  }

  const advisories = directAdvisories(vulnerabilities)
  const unexpectedAdvisories = advisories.filter((advisory) => !isAcceptedSwiperAdvisory(advisory))
  for (const advisory of unexpectedAdvisories) {
    problems.push(
      `unexpected production advisory in ${advisory.packageName}: ${advisory.name} ${advisory.url ?? ''}`.trim(),
    )
  }
  if (!advisories.some(isAcceptedSwiperAdvisory)) {
    problems.push('documented swiper advisory GHSA-hmx5-qpq5-p643 was not found')
  }

  return {
    ok: problems.length === 0,
    acceptedSwiperRisk: problems.length === 0,
    problems,
    packageNames,
  }
}

export function evaluateProductionAudit({ sourceRoot, bundleRoot, audit }) {
  const analysis = analyzeAudit(audit)
  const problems = [...analysis.problems]

  if (analysis.acceptedSwiperRisk) {
    const sourceOffenders = scanSourceForSwiper(sourceRoot)
    for (const file of sourceOffenders) {
      problems.push(`accepted swiper risk is invalid because production source uses it: ${file}`)
    }

    const bundleScan = scanBundleForSwiper(bundleRoot)
    if (bundleScan.missing) {
      problems.push(`cannot verify the accepted swiper risk because bundle directory is missing: ${bundleRoot}`)
    }
    for (const offender of bundleScan.offenders) {
      problems.push(
        `accepted swiper risk is invalid because the bundle contains Swiper implementation markers `
        + `${offender.markers.join(', ')} in ${offender.file}`,
      )
    }
  }

  return { ...analysis, ok: problems.length === 0, problems }
}

export function runNpmAudit(cwd) {
  const result = spawnSync('npm', ['audit', '--omit=dev', '--json'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (!result.stdout.trim()) {
    throw new Error(`npm audit produced no JSON output: ${result.stderr.trim()}`)
  }
  try {
    return JSON.parse(result.stdout)
  } catch (error) {
    throw new Error(`npm audit produced invalid JSON: ${error.message}`)
  }
}

function main() {
  const cwd = process.cwd()
  const result = evaluateProductionAudit({
    sourceRoot: path.join(cwd, 'src'),
    bundleRoot: path.join(cwd, 'dist'),
    audit: runNpmAudit(cwd),
  })

  if (!result.ok) {
    console.error('Production dependency audit failed:')
    for (const problem of result.problems) console.error(`- ${problem}`)
    process.exitCode = 1
    return
  }
  if (result.acceptedSwiperRisk) {
    console.log(
      'Production dependency audit passed with one scoped exception: GHSA-hmx5-qpq5-p643 '
      + 'is present only through Taro\'s pinned swiper chain, and neither production source '
      + 'nor the built weapp bundle uses the Swiper implementation.',
    )
  } else {
    console.log('Production dependency audit passed: no vulnerabilities found.')
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  main()
}
