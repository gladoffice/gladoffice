// SPDX-License-Identifier: Apache-2.0
// The UI sweep's pure parts (docs/testing/ui-sweep.md): contrast, the deny-list, the report.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  composite,
  contrastRatio,
  isLargeText,
  parseColor,
  requiredRatio,
  textContrast,
} from '../../e2e/sweep/contrast.ts'
import { allowedReason } from '../../e2e/sweep/allow.ts'
import { deniedReason, opensUi } from '../../e2e/sweep/deny.ts'
import { dedupe, keepsNativeLook, renderReport, slug } from '../../e2e/sweep/report.ts'

const control = (name, attrs = {}) => ({ name, attrs })

test('parses computed colours', () => {
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3, 1])
  assert.deepEqual(parseColor('rgba(10, 20, 30, 0.5)'), [10, 20, 30, 0.5])
  assert.deepEqual(parseColor('rgb(10 20 30 / 25%)'), [10, 20, 30, 0.25])
  assert.deepEqual(parseColor('transparent'), [0, 0, 0, 0])
  assert.deepEqual(parseColor('color(srgb 1 0 0.5)'), [255, 0, 127.5, 1])
  assert.equal(parseColor('oklch(0.5 0.1 200)'), null)
})

test('contrast ratio follows WCAG 2', () => {
  const black = [0, 0, 0, 1]
  const white = [255, 255, 255, 1]
  assert.equal(contrastRatio(black, white), 21)
  assert.equal(contrastRatio(white, white), 1)
  // #767676 on white is the classic 4.54:1
  const grey = parseColor('rgb(118, 118, 118)')
  assert.ok(Math.abs(contrastRatio(grey, white) - 4.54) < 0.01)
})

test('large text needs 3:1, other text 4.5:1', () => {
  assert.equal(isLargeText(24, 400), true)
  assert.equal(isLargeText(19, 700), true)
  assert.equal(isLargeText(19, 400), false)
  assert.equal(requiredRatio(14, 400), 4.5)
  assert.equal(requiredRatio(32, 400), 3)
})

test('backgrounds composite from the nearest out to the first opaque one', () => {
  const half = [0, 0, 0, 0.5]
  assert.deepEqual(composite([half, [255, 255, 255, 1]]), [127.5, 127.5, 127.5, 1])
  assert.equal(composite([[0, 0, 0, 0]]), null)
  // text opacity fades the text into its background
  const faded = textContrast('rgb(0, 0, 0)', ['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'], 0.3)
  assert.ok(faded && faded.ratio < 3)
  assert.equal(textContrast('rgb(0, 0, 0)', ['rgba(0, 0, 0, 0)']), null)
})

test('the deny-list refuses destructive, leaving and saving controls', () => {
  for (const name of [
    'Close',
    'Close all',
    'Delete slide',
    'Clear formatting',
    'Remove',
    'Reset',
    'Discard changes',
    'Sign out',
    'Quit',
    'Print',
    'Download',
    'Save',
    'Open…',
    'New',
    'Present',
    'Slide show',
    'Enter full screen',
    'New from template…',
  ])
    assert.ok(deniedReason(control(name)), name)
  assert.ok(deniedReason(control('Docs', { href: 'https://example.com', target: '_blank' })))
  assert.ok(deniedReason(control('', { class: 'tab-close' })))
  assert.ok(deniedReason(control('×', { 'data-action': 'delete' })))
})

test('the deny-list lets dialogs and menus through', () => {
  for (const name of ['Save As…', 'Export…', 'Page setup…', 'Insert', 'File', 'Font colour'])
    assert.equal(deniedReason(control(name)), null, name)
  assert.equal(deniedReason(control('Help', { href: '#/help' })), null)
  assert.equal(deniedReason(control('More', { 'aria-haspopup': 'menu' })), null)
})

test('only controls that open UI are clicked', () => {
  assert.equal(opensUi(control('Bold')), false)
  assert.equal(opensUi(control('File', { 'aria-haspopup': 'menu' })), true)
  assert.equal(opensUi(control('Panel', { 'aria-expanded': 'false' })), true)
  assert.equal(opensUi(control('Insert', { role: 'tab' })), true)
  assert.equal(opensUi(control('Page setup…')), true)
  assert.equal(opensUi(control('X', { 'aria-haspopup': 'false' })), false)
})

const finding = (state, extra = {}) => ({
  kind: 'docs',
  type: 'low-contrast',
  target: 'button "Bold"',
  detail: '3.10:1 (#888888 on #ffffff, 13px/400), needs 4.5:1',
  state,
  screenshot: `docs/${state}.png`,
  ...extra,
})

test('identical findings in several states become one, counted', () => {
  const groups = dedupe([
    finding('light-1280-1-at-rest'),
    finding('light-390-1-at-rest', { measure: 'other numbers' }),
    finding('light-1280-2-file', { type: 'clipped-text', detail: 'text larger than its box' }),
  ])
  assert.equal(groups.length, 2)
  const contrast = groups.find((g) => g.type === 'low-contrast')
  assert.equal(contrast.count, 2)
  assert.deepEqual(contrast.states, ['light-1280-1-at-rest', 'light-390-1-at-rest'])
  assert.equal(contrast.screenshot, 'docs/light-1280-1-at-rest.png')
})

test('the report has a kinds × types table and each kind with its findings', () => {
  const groups = dedupe([
    finding('light-1280-1-at-rest'),
    { ...finding('light-1280-1-at-rest'), kind: 'shell', type: 'console-error', target: 'boom' },
  ])
  const stats = { docs: { states: 3, clicks: 12, denied: 4, ms: 61_000 } }
  const report = renderReport(groups, { date: '2026-11-17', url: 'u', project: 'chromium', stats })
  const rows = report.split('\n').filter((line) => line.startsWith('| ['))
  assert.equal(rows[0].split('|')[1].trim(), '[shell](#shell)')
  assert.match(rows[1], /^\| \[docs\]\(#docs\) \| {2}\| {2}\| {2}\| 1 \|/)
  assert.match(report, /## docs\n\n12 clicks, 4 controls left alone\./)
  assert.match(
    report,
    /- `button "Bold"`: 3\.10:1 .* ×1 \(light-1280-1-at-rest\) \[screenshot\]\(docs\/light-1280-1-at-rest\.png\)/,
  )
  assert.match(report, /## shell[\s\S]*### console-error \(1\)/)
})

test('text cut off with an ellipsis is counted apart, in a closed block', () => {
  const clip = finding('light-1280-1-at-rest', {
    type: 'clipped-text',
    target: 'button.tile',
    example: 'Bear cub says hello',
    detail: 'text larger than its box',
    note: 'ellipsis',
  })
  const report = renderReport(dedupe([clip, finding('light-1280-1-at-rest')]), {
    date: '2026-11-17',
    url: 'u',
    project: 'chromium',
    stats: {},
  })
  const row = report.split('\n').find((line) => line.startsWith('| [docs]'))
  // low-contrast 1, clipped-text empty, total 1, ellipsis 1
  assert.deepEqual(
    row
      .split('|')
      .slice(2, 11)
      .map((c) => c.trim()),
    ['', '', '', '1', '', '', '', '1', '1'],
  )
  assert.match(report, /<details><summary>clipped with an ellipsis \(1\)<\/summary>/)
  assert.match(report, /- `button\.tile` e\.g\. "Bear cub says hello": text larger than its box ×1/)
})

test('a number field drawn as a text field is not a native control', () => {
  assert.equal(keepsNativeLook('number', 'textfield'), false)
  assert.equal(keepsNativeLook('number', 'auto'), true)
  assert.equal(keepsNativeLook('range', 'auto'), true)
  assert.equal(keepsNativeLook('select', 'menulist'), true)
  assert.equal(keepsNativeLook('select', 'none'), false)
})

test('the allow-list matches by kind, type and target, exactly or by pattern', () => {
  const list = [
    { kind: 'docs', type: 'low-contrast', target: 'button "Bold"', reason: 'exact' },
    { type: 'native-control', target: /^input "Volume"$/, reason: 'any kind' },
  ]
  assert.equal(allowedReason(finding('s'), list), 'exact')
  assert.equal(allowedReason({ ...finding('s'), kind: 'pdf' }, list), undefined)
  assert.equal(
    allowedReason(
      { ...finding('s'), kind: 'audio', type: 'native-control', target: 'input "Volume"' },
      list,
    ),
    'any kind',
  )
  assert.equal(
    allowedReason({ ...finding('s'), type: 'native-control', target: 'input "Volume x"' }, list),
    undefined,
  )
})

test('allow-listed findings are counted apart, with their reason, in a closed block', () => {
  const groups = dedupe([finding('light-1280-1-at-rest'), finding('s', { target: 'span.x' })])
  groups.find((g) => g.target === 'span.x').allowed = 'a picture label, judged by eye'
  const report = renderReport(groups, {
    date: '2026-11-18',
    url: 'u',
    project: 'chromium',
    stats: {},
  })
  const row = report.split('\n').find((line) => line.startsWith('| [docs]'))
  // low-contrast 1, total 1, ellipsis empty, allowed 1
  assert.deepEqual(
    row
      .split('|')
      .slice(2, 12)
      .map((c) => c.trim()),
    ['', '', '', '1', '', '', '', '1', '', '1'],
  )
  assert.match(report, /<details><summary>allowed \(1\)<\/summary>/)
  assert.match(report, /- `span\.x`: .* ×1 \(s\).* — a picture label, judged by eye/)
})

test('slugs are short ASCII file-name parts', () => {
  assert.equal(slug('File › Page setup…'), 'file-page-setup')
  assert.equal(slug('文件'), 'state')
  assert.ok(slug('a'.repeat(80)).length <= 40)
})
