// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { readZip } from '../lib/delivery.mjs'
import { readKit } from '../../model-library/sources/kenney.mjs'

test('reserves the total before extracting a delivery or model kit', async (t) => {
  const zip = zipSync({ 'License.txt': Uint8Array.of(1, 2), 'REPORT.md': Uint8Array.of(3, 4) })
  const dir = mkdtempSync(join(tmpdir(), 'asset-import-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'kit.zip')
  writeFileSync(file, zip)
  const caps = { count: 2, entry: 2, total: 4 }
  assert.deepEqual([...readFileSync((await readZip(file, dir)).files['REPORT.md'].path)], [3, 4])
  assert.deepEqual([...(await readKit(file, caps)).get('License.txt')], [1, 2])
  caps.total--
  await assert.rejects(readKit(file, caps), /limit/)
  const oversized = zipSync({ 'REPORT.md': Uint8Array.of(1) })
  const view = Buffer.from(oversized)
  view.writeUInt32LE(257 * 1024 ** 2, view.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24)
  writeFileSync(file, view)
  await assert.rejects(readZip(file, dir), /limit/)
})

test('checks and extracts an on-disk delivery without reading the whole ZIP', async (t) => {
  // the import runs Info-ZIP's unzip, which Windows does not have
  if (process.platform === 'win32' && spawnSync('unzip', ['-v']).error) return t.skip('no unzip')
  const dir = mkdtempSync(join(tmpdir(), 'delivery-gate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'input.zip')
  writeFileSync(file, zipSync({ 'REPORT.md': Uint8Array.of(1, 2, 3) }))
  const fs = (await import('node:fs')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const { unpackDelivery } =
    await import('../../../packages/templates/tools/lib/unpack-delivery.mjs')
  const read = fs.readFileSync
  const spy = t.mock.method(fs, 'readFileSync', function (path, ...args) {
    if (typeof path === 'string' && path.endsWith('.zip')) throw new Error('whole ZIP read')
    return read.call(this, path, ...args)
  })
  syncBuiltinESMExports()
  try {
    assert.equal(await unpackDelivery(dir, file, join(dir, 'out'), false), undefined)
    assert.deepEqual([...read(join(dir, 'out', 'REPORT.md'))], [1, 2, 3])
    assert.deepEqual(
      [...readFileSync((await readZip(file, dir)).files['REPORT.md'].path)],
      [1, 2, 3],
    )
    assert.deepEqual([...(await readKit(file)).keys()], [])
  } finally {
    spy.mock.restore()
    syncBuiltinESMExports()
  }
})

test('split deliveries reserve the batch total before reading picture payloads', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'split-budget-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Keep the machine load small: a short first picture proves the reservation passed.
  function pictures(count, size) {
    const files = Array.from({ length: count }, (_, i) => [
      `files/assets/img/p${i + 1}.png`,
      Uint8Array.of(i),
    ])
    const bytes = Buffer.from(zipSync(Object.fromEntries(files), { level: 0 }))
    let at = bytes.readUInt32LE(bytes.length - 6)
    for (let i = 0; i < count; i++) {
      bytes.writeUInt32LE(size, at + 24)
      at += 46 + bytes.readUInt16LE(at + 28)
    }
    return bytes
  }
  const bytes = pictures(3, 200 * 1024 ** 2)
  const stem = 'gladoffice-templates-delta-013-sample'
  const whole = join(dir, stem + '.zip')
  const pieces = [bytes.subarray(0, 60), bytes.subarray(60)]
  const hash = (data) => createHash('sha256').update(data).digest('hex')
  const note = [`完整文件大小：${bytes.length}`, `SHA-256：${hash(bytes)}`]
  for (const [i, piece] of pieces.entries()) {
    const name = `${stem}.zip.part00${i + 1}`
    writeFileSync(join(dir, name), piece)
    note.push(`${name} ${hash(piece)}  (${piece.length} 字节)`)
  }
  writeFileSync(join(dir, stem + '-合并说明.txt'), note.join('\n'))
  const delta = fileURLToPath(
    new URL('../../../packages/templates/tools/import-delivery.mjs', import.meta.url),
  )
  const result = spawnSync(
    process.execPath,
    [delta, dir, '--work', join(dir, 'work'), '--until', 'unpack'],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr + result.stdout, /p1.png holds fewer bytes/)
  await assert.rejects(readZip(whole + '.part001', dir), /p1.png holds fewer bytes/)
  writeFileSync(whole, bytes)
  await assert.rejects(readZip(whole, dir), /629145600 exceeds the 536870912 limit/)
  for (const count of [16, 17]) {
    const batch = pictures(count, 256 * 1024 ** 2)
    writeFileSync(whole + '.part001', batch.subarray(0, 60))
    writeFileSync(whole + '.part002', batch.subarray(60))
    await assert.rejects(
      readZip(whole + '.part001', dir),
      count === 16 ? /p1.png holds fewer bytes/ : /4563402752 exceeds the 4294967296 limit/,
    )
  }
})

test('opens a Kenney ZIP without module.registerHooks (Node 22.12)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kenney-hooks-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'kit.zip')
  writeFileSync(file, zipSync({ 'License.txt': Uint8Array.of(7, 8) }))
  const dot = new URL('../lib/delivery.mjs', import.meta.url)
  const kenney = new URL('../../model-library/sources/kenney.mjs', import.meta.url)
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import Module, { syncBuiltinESMExports } from 'node:module'
    Module.registerHooks = undefined
    syncBuiltinESMExports()
    await import(${JSON.stringify(dot.href)})
    const { readKit } = await import(${JSON.stringify(kenney.href)})
    const licence = (await readKit(${JSON.stringify(file)})).get('License.txt')
    process.exit(licence?.length === 2 && licence[0] === 7 ? 0 : 1)
  `,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
})

test('completes the delta nav step without module hooks', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'delta-nav-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const poster = 'announcement-aida-silver-weather-g7084'
  const root = join(dir, 'packages', 'templates')
  mkdirSync(join(root, 'templates'), { recursive: true })
  writeFileSync(
    join(root, 'templates', `${poster}.json`),
    JSON.stringify({ id: poster, category: 'announcement', pages: [] }),
  )
  const prior = 'unpack verify copy relayout dates author looks ids winding palette'.split(' ')
  writeFileSync(
    join(dir, 'state.json'),
    JSON.stringify({
      work: dir,
      deliveries: [],
      newIds: [poster],
      steps: Object.fromEntries(prior.map((step) => [step, { status: 'done' }])),
    }),
  )
  const delta = fileURLToPath(
    new URL('../../../packages/templates/tools/import-delivery.mjs', import.meta.url),
  )
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'data:text/javascript,import Module from "node:module"%3BModule.registerHooks=undefined',
      delta,
      '--work',
      dir,
      '--until',
      'nav',
    ],
    { encoding: 'utf8', env: { ...process.env, GLADOFFICE_TEMPLATES_PACKAGE: root } },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /0 website\(s\) given nav states/)
})

test('writes and hashes delivery pictures on disk', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dot-pictures-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const pictures = {
    'files/assets/img/first.png': Buffer.alloc(12 * 1024, 17),
    'files/assets/img/second.png': Buffer.alloc(16 * 1024, 81),
  }
  const file = join(dir, 'pictures.zip')
  writeFileSync(file, zipSync(pictures, { level: 0 }))
  const fs = (await import('node:fs')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const writeFileSyncOriginal = fs.writeFileSync
  const writes = []
  const write = t.mock.method(fs, 'writeFileSync', (target, bytes, ...args) => {
    if (typeof target === 'number') writes.push(bytes.length)
    return writeFileSyncOriginal(target, bytes, ...args)
  })
  syncBuiltinESMExports()
  let files
  try {
    files = (await readZip(file, dir)).files
  } finally {
    write.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(
    writes.reduce((sum, size) => sum + size, 0),
    28 * 1024,
  )
  assert.ok(Math.max(...writes) <= 4096)
  for (const [name, bytes] of Object.entries(pictures)) {
    assert.equal(files[name].hash, createHash('sha256').update(bytes).digest('hex'))
    assert.equal(files[name].size, bytes.length)
    assert.deepEqual(readFileSync(files[name].path), bytes)
  }
})
