// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOOLS } from '../src/mcp/tools'
import { loadTypedSchemas } from '../src/mcp/op-schemas'
import { run, tempDir } from './helpers'

async function blank(dir: string, size = '1080x1080'): Promise<string> {
  const file = join(dir, 'poster.oab')
  const r = await run([
    'design',
    'create',
    '--blank',
    size,
    '--name',
    'Poster',
    '--out',
    file,
    '--json',
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

async function apply(file: string, ops: unknown[], extra: string[] = []) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, ...extra, '--json'])
}

async function read(file: string) {
  const r = await run(['design', 'read', file, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail
}

describe('gladoffice design', () => {
  it('the CLI applies design ops and re-reads the result', async () => {
    const file = await blank(tempDir())
    expect(await read(file)).toMatchObject({
      name: 'Poster',
      kind: 'design',
      width: 1080,
      height: 1080,
      pageCount: 1,
      elementCount: 0,
    })

    const r = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'title',
          text: 'Hello {{Name}}',
          x: 80,
          y: 80,
          width: 900,
          fontSize: 64,
        },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'box', fill: '#ff0000' },
        index: 0,
      },
      { op: 'setFill', id: 'box', fill: '#00aa88' },
      { op: 'setFill', page: 0, fill: '#101820' },
      { op: 'move', id: 'box', dx: 10, y: 500 },
      { op: 'resize', id: 'box', width: 300 },
      { op: 'setFill', id: 'title', fill: '#ffffff' },
      { op: 'fillFields', values: { name: 'Ada' } },
      { op: 'addPage', duplicate: 0, name: 'Copy' },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.records[0]).toMatchObject({ op: 'addElement', created: 'title' })
    expect(r.json().detail.check).toMatchObject({ errors: 0 })

    const after = await read(file)
    expect(after.pageCount).toBe(2)
    const [page] = after.pages
    expect(page.background).toBe('#101820')
    expect(page.elements.map((e: { id: string }) => e.id)).toEqual(['box', 'title'])
    expect(page.elements[0]).toMatchObject({
      type: 'shape',
      fill: '#00aa88',
      x: 110,
      y: 500,
      width: 300,
    })
    expect(page.elements[1]).toMatchObject({ type: 'text', text: 'Hello Ada', color: '#ffffff' })
    expect(after.pages[1].name).toBe('Copy')
    expect(after.pages[1].elements[1].id).not.toBe('title')

    const removed = await apply(file, [
      { op: 'removePage', page: 1 },
      { op: 'removeElement', id: 'box' },
      { op: 'setText', id: 'title', text: 'Bye' },
      { op: 'updateElement', id: 'title', set: { fontSize: 48, align: 'center' } },
    ])
    expect(removed.code, removed.stdout).toBe(0)
    const last = await read(file)
    expect(last.pageCount).toBe(1)
    expect(last.pages[0].elements).toHaveLength(1)
    expect(last.pages[0].elements[0]).toMatchObject({ text: 'Bye', font: 'Inter 48px 400' })

    const human = await run(['design', 'read', file])
    expect(human.stdout).toContain('title text')
    expect(human.stdout).toContain('"Bye"')
  })

  it('rejects a batch atomically with the failing index, reason and suggestion', async () => {
    const file = await blank(tempDir())
    const before = readFileSync(file, 'utf8')
    const missing = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'text', id: 't1', text: 'x' } },
      { op: 'setText', id: 't2', text: 'y' },
    ])
    expect(missing.code).toBe(1)
    expect(missing.json()).toMatchObject({ error: 'target_not_found' })
    expect(missing.json().detail.failures[0]).toMatchObject({
      index: 1,
      op: 'setText',
      did_you_mean: 't1',
    })
    expect(readFileSync(file, 'utf8')).toBe(before)

    const unknown = await apply(file, [{ op: 'setTxt', id: 'x', text: 'y' }])
    expect(unknown.json()).toMatchObject({ error: 'unknown_op' })
    expect(unknown.json().detail.failures[0].did_you_mean).toBe('setText')

    const page = await apply(file, [{ op: 'removePage', page: 3 }])
    expect(page.json()).toMatchObject({ error: 'out_of_range' })
    const bad = await apply(file, [{ op: 'move', id: 7 }])
    expect(bad.json()).toMatchObject({ error: 'op_rejected' })
    expect(bad.json().detail.failures[0].usage).toContain('move {id')

    const dry = await apply(file, [{ op: 'addPage' }], ['--dry-run'])
    expect(dry.code).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('checks a design with the template validator', async () => {
    const dir = tempDir()
    const file = await blank(dir)
    const clean = await run(['design', 'check', file, '--json'])
    expect(clean.code).toBe(0)
    expect(clean.json().detail.counts).toEqual({ error: 0, warning: 0, info: 0 })

    await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'bad',
          text: 'Hi',
          fontFamily: 'Comic Nope',
          color: 'reddish',
        },
      },
    ])
    const issues = (await run(['design', 'check', file, '--json'])).json().detail
    expect(issues.counts.error).toBeGreaterThanOrEqual(2)
    const messages = issues.issues.map((i: { message: string }) => i.message).join('\n')
    expect(messages).toContain('unknown font "Comic Nope"')
    expect(messages).toContain('invalid color "reddish"')

    const broken = join(dir, 'broken.oab')
    writeFileSync(broken, '{"schema":2}')
    const parsed = (await run(['design', 'check', broken, '--json'])).json().detail
    expect(parsed.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
    expect((await run(['design', 'read', broken, '--json'])).json().error).toBe('invalid_argument')
  })

  it('creates a design from a library template with its images inlined', async () => {
    const dir = tempDir()
    const out = join(dir, 'app.oab')
    const r = await run([
      'design',
      'create',
      '--template',
      'mobile-app-fitness-tracker-dashboard',
      '--out',
      out,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      template: 'mobile-app-fitness-tracker-dashboard',
      kind: 'app',
    })
    expect(r.json().detail.missingAssets).toBeUndefined()
    const text = readFileSync(out, 'utf8')
    expect(text).not.toContain('"asset:')
    expect(text).toContain('data:image/')
    const check = (await run(['design', 'check', out, '--json'])).json().detail
    expect(check.counts.error).toBe(0)

    const typo = await run([
      'design',
      'create',
      '--template',
      'mobile-app-fitnes',
      '--out',
      join(dir, 'x.oab'),
      '--json',
    ])
    expect(typo.json()).toMatchObject({ error: 'file_not_found' })
    const both = await run([
      'design',
      'create',
      '--blank',
      '100x100',
      '--template',
      'x',
      '--out',
      join(dir, 'y.oab'),
      '--json',
    ])
    expect(both.code).toBe(1)
    const size = await run([
      'design',
      'create',
      '--blank',
      '10x10',
      '--out',
      join(dir, 'z.oab'),
      '--json',
    ])
    expect(size.json().error).toBe('invalid_argument')
  })

  it('publishes the op catalog to guide and the MCP tools', async () => {
    const guide = (await run(['guide', 'design', '--json'])).json().detail
    expect(guide.ops.map((o: { op: string }) => o.op)).toEqual([
      'addElement',
      'updateElement',
      'removeElement',
      'setText',
      'setFill',
      'move',
      'resize',
      'addPage',
      'removePage',
      'fillFields',
    ])
    expect(guide.fingerprint).toMatch(/^[0-9a-f]{12}$/)
    expect((await run(['guide', 'design'])).stdout).toContain('fillFields {values, page?}')
    const names = TOOLS.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining(['design_read', 'design_apply', 'design_check', 'design_create']),
    )
    const typed = await loadTypedSchemas()
    expect((typed['design-ops'].items as { anyOf: unknown[] }).anyOf).toHaveLength(10)
  })
})
