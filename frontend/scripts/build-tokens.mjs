#!/usr/bin/env node
/**
 * Sinh tokens.css + nutui.css từ src/ui/tokens.ts (nguồn chân lý duy nhất).
 * Design doc §3.5: zero-dependency; chạy ở `npm run theme:build`, CI chạy
 * `npm run theme:check` (fail nếu output sinh ra khác file đã commit).
 *
 * Node 22 type-strips tokens.ts nên import trực tiếp được (tokens.ts chỉ dùng
 * cú pháp TypeScript "erasable").
 *
 * Mapping NutUI (§3.6) đã hiệu chỉnh theo Gate 0 (kiểm chứng trên
 * @nutui/nutui-react-taro@4.0.0 đã cài, dist/styles/variables.scss):
 * - onSurfaceVariant -> --nutui-color-text-help (KHÔNG có
 *   --nutui-color-text-secondary trong 4.0.0).
 * - cỡ chữ gốc -> --nutui-font-size-base (KHÔNG có --nutui-base-font-size).
 * - radius -> --nutui-button-border-radius (KHÔNG có
 *   --nutui-border-radius-base).
 * - KHÔNG sinh --nutui-color-primary-light: biến này tồn tại từ 4.0.0,
 *   nhưng primitive Button hiện không expose fill="light"; thêm mapping
 *   khi variant đó được dùng.
 * - KHÔNG sinh --nutui-font-family (chỉ là SCSS var, không phải CSS var);
 *   font stack đặt trên :root trong tokens.css để NutUI kế thừa.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const { tokens } = await import(join(root, 'src', 'ui', 'tokens.ts'))

const c = tokens.color
const s = tokens.shape

/** [tên biến CSS, giá trị] cho tokens.css (namespace --imsf-*). */
const imsfVars = [
  // SWISS: accent duy nhất = cam đậm #C2410C (lệch token Swiss #FF4F00 theo Lam 2026-11-21); success = xanh lá semantic.
  ['--imsf-color-accent', c.accent],
  ['--imsf-color-on-accent', c.onAccent],
  ['--imsf-color-accent-container', c.accentContainer],
  ['--imsf-color-on-accent-container', c.onAccentContainer],
  ['--imsf-color-success', c.success],
  ['--imsf-color-success-container', c.successContainer],
  ['--imsf-color-on-success-container', c.onSuccessContainer],
  ['--imsf-color-error', c.error],
  ['--imsf-color-error-container', c.errorContainer],
  ['--imsf-color-warning', c.warning],
  ['--imsf-color-warning-container', c.warningContainer],
  ['--imsf-color-surface', c.surface],
  ['--imsf-color-background', c.background],
  ['--imsf-color-surface-variant', c.surfaceVariant],
  ['--imsf-color-outline', c.outline],
  ['--imsf-color-on-surface', c.onSurface],
  ['--imsf-color-on-surface-variant', c.onSurfaceVariant],
  // (info #1565C0 ĐÃ XOÁ — không còn màu xanh nào; info = accent, xem nutuiVars.)
  ['--imsf-color-text-disabled', c.textDisabled],
  ['--imsf-color-divider', c.divider],
  ['--imsf-font-family', tokens.font.family],
  ['--imsf-font-size-base', `${tokens.font.baseSize}px`],
  ['--imsf-radius-base', `${s.base}px`],
  ['--imsf-radius-button', `${s.button}px`],
  ['--imsf-radius-button-small', `${s.buttonSmall}px`],
  ['--imsf-radius-card', `${s.card}px`],
  ['--imsf-radius-text-field', `${s.textField}px`],
  ['--imsf-radius-chip', `${s.chip}px`],
  ['--imsf-radius-dialog', `${s.dialog}px`],
  ['--imsf-radius-toast', `${s.toast}px`],
  ['--imsf-radius-skeleton', `${s.skeleton}px`],
  ['--imsf-spacing-unit', `${tokens.spacing.unit}px`],
  ['--imsf-header-height', `${tokens.size.headerHeight}px`],
  ['--imsf-nav-height', `${tokens.size.navHeight}px`],
  ['--imsf-fab-size', `${tokens.size.fab}px`],
  ['--imsf-z-bottom-navigation', String(tokens.zIndex.bottomNavigation)],
  ['--imsf-z-fab', String(tokens.zIndex.fab)],
  ['--imsf-z-drawer', String(tokens.zIndex.drawer)],
  ['--imsf-z-modal', String(tokens.zIndex.modal)],
  ['--imsf-z-snackbar', String(tokens.zIndex.snackbar)],
  ['--imsf-z-tooltip', String(tokens.zIndex.tooltip)],
]

/** [tên biến CSS, giá trị] cho nutui.css (override NutUI, §3.6 + Gate 0). */
const nutuiVars = [
  // SWISS: NutUI primary = accent (cam đậm #C2410C).
  ['--nutui-color-primary', c.accent],
  ['--nutui-color-primary-stop-1', c.accentDark],
  ['--nutui-color-primary-stop-2', c.accentDark],
  ['--nutui-color-primary-pressed', c.accentDark],
  ['--nutui-color-primary-disabled', c.accentContainer],
  ['--nutui-color-text', c.onSurface],
  // Gate 0: slot text phụ của NutUI 4.0.0 là --nutui-color-text-help.
  ['--nutui-color-text-help', c.onSurfaceVariant],
  ['--nutui-color-text-disabled', c.textDisabled],
  ['--nutui-color-border', c.divider],
  ['--nutui-color-background', c.background],
  ['--nutui-font-size-base', `${tokens.font.baseSize}px`],
  ['--nutui-button-border-radius', `${s.button}px`],
  ['--nutui-cell-padding', tokens.nutui.cellPadding],
  ['--nutui-color-danger', c.error],
  ['--nutui-color-warning', c.warning],
  ['--nutui-color-success', c.success],
  // info KHÔNG phải một màu — alias của accent (Swiss: không có màu xanh
  // nào). NutUI info state render cam + icon.
  ['--nutui-color-info', c.accent],
]

function render(vars, header) {
  const lines = vars.map(([name, value]) => `  ${name}: ${value};`)
  return `${header}\n:root {\n${lines.join('\n')}\n}\n`
}

const header =
  '/* DO NOT EDIT — generated by scripts/build-tokens.mjs from src/ui/tokens.ts (design doc §3.5). */'

const tokensCss =
  render(imsfVars, header) +
  '\n:root {\n' +
  `  font-family: ${tokens.font.family};\n` +
  `  font-size: ${tokens.font.baseSize}px;\n` +
  '}\n'

const nutuiCss = render(nutuiVars, header)

const targets = [
  [join(root, 'src', 'ui', 'tokens.css'), tokensCss],
  [join(root, 'src', 'ui', 'nutui.css'), nutuiCss],
]

const check = process.argv.includes('--check')
let failed = false
for (const [path, content] of targets) {
  if (check) {
    let current = ''
    try {
      current = readFileSync(path, 'utf8')
    } catch {
      current = ''
    }
    if (current !== content) {
      console.error(`theme:check FAILED — ${path} is out of date. Run \`npm run theme:build\`.`)
      failed = true
    } else {
      console.log(`theme:check OK — ${path}`)
    }
  } else {
    writeFileSync(path, content)
    console.log(`wrote ${path}`)
  }
}
if (failed) process.exit(1)
