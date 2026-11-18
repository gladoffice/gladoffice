// SPDX-License-Identifier: MIT
import { test, afterAll } from 'vitest'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { repairStatusBars, reservedTemplate } from './status-bars.mjs'

const tempDirs = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const fixture = `{"id":"mobile-app-fixture-g1234","pages":[{"elements":[
  {"id":"header","type":"group","children":[
    {"id":"status-time","chrome":"status-bar","type":"text","x":24,"y":12,"text":"9:41"},
    {"id":"battery","chrome":"status-bar","type":"shape","x":345,"y":18},
    {"id":"header-ground","type":"shape","x":0,"y":0},
    {"id":"title","type":"text","x":24,"y":50,"text":"My app"}
  ]}
]}]}`
const issue = {
  page: 0,
  ids: ['status-time', 'header-ground'],
  box: [24, 12, 32, 12],
  message: 'text "9:41" is hidden under shape header-ground, drawn above it',
}

test('raises the phone status bar above its header without changing content or layout', () => {
  const result = repairStatusBars(fixture, [issue])
  const children = JSON.parse(result).pages[0].elements[0].children
  assert.deepEqual(
    children.map((e) => e.id),
    ['header-ground', 'title', 'status-time', 'battery'],
  )
  const original = JSON.parse(fixture).pages[0].elements[0].children
  for (const el of children)
    assert.deepEqual(
      el,
      original.find((e) => e.id === el.id),
    )
  assert.equal(repairStatusBars(result, [issue]), result)
})

test('keeps unrelated status badges and reserved templates untouched', () => {
  assert.equal(repairStatusBars(fixture, [{ ...issue, box: [24, 200, 32, 12] }]), fixture)
  assert.ok(reservedTemplate('mobile-app-fixture-g32001', []))
  assert.ok(reservedTemplate('mobile-app-fixture-g3312', []))
  assert.ok(reservedTemplate('website-fixture-g1234', ['website-fixture-g1234']))
  assert.equal(reservedTemplate('mobile-app-fixture-g1234', []), false)
})

test('dry run leaves the template on disk unchanged and write fixes the rendered order', () => {
  const dir = tempDir('gladoffice-status-bars-')
  const file = join(dir, 'mobile-app-fixture-g1234.json')
  const findings = join(dir, 'findings.json')
  writeFileSync(file, fixture)
  writeFileSync(findings, JSON.stringify({ 'mobile-app-fixture-g1234': { issues: [issue] } }))
  const run = (extra) =>
    spawnSync(
      process.execPath,
      ['tools/status-bars.mjs', '--findings', findings, '--templates', dir, ...extra],
      { encoding: 'utf8', cwd: new URL('..', import.meta.url) },
    )
  assert.equal(run([]).status, 0)
  assert.equal(readFileSync(file, 'utf8'), fixture)
  assert.equal(run(['--write']).status, 0)
  const children = JSON.parse(readFileSync(file, 'utf8')).pages[0].elements[0].children
  assert.ok(
    children.findIndex((e) => e.id === 'status-time') >
      children.findIndex((e) => e.id === 'header-ground'),
  )
})
