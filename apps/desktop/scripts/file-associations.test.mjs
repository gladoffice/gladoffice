// SPDX-License-Identifier: Apache-2.0
// File associations (format audit A7; docs/spec/desktop.md, File associations): GladOffice
// owns its own formats and is only an alternate handler for every other one, on macOS by
// rank, on Windows by the NSIS installer's hook, on Linux by the MIME definitions the .deb
// installs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const config = JSON.parse(read('../src-tauri/tauri.conf.json'))
const associations = config.bundle.fileAssociations
const own = {
  glad: { mime: 'application/vnd.gladoffice.design+zip', type: 'com.gladoffice.glad' },
  gladdoc: { mime: 'application/vnd.gladoffice.document+zip', type: 'com.gladoffice.gladdoc' },
  gladsheet: {
    mime: 'application/vnd.gladoffice.spreadsheet+zip',
    type: 'com.gladoffice.gladsheet',
  },
  gladmusic: { mime: 'application/vnd.gladoffice.music+json' },
}
const isOwn = (association) => association.ext.some((ext) => ext in own)

test('GladOffice owns its own formats and names the package types macOS declares', () => {
  const plist = read('../src-tauri/Info.plist')
  const declared = [...plist.matchAll(/<key>UTTypeIdentifier<\/key>\s*<string>([^<]+)</g)].map(
    ([, type]) => type,
  )
  for (const [ext, { mime, type }] of Object.entries(own)) {
    const association = associations.find((entry) => entry.ext.includes(ext))
    assert.ok(association, `.${ext} is associated`)
    assert.deepEqual(association.ext, [ext])
    assert.equal(association.mimeType, mime, ext)
    assert.equal(association.rank, 'Owner', ext)
    assert.equal(association.role, 'Editor', ext)
    // the package forms point at the exported types Info.plist declares as packages
    assert.deepEqual(association.contentTypes, type ? [type] : undefined, ext)
    if (type) assert.ok(declared.includes(type), `${type} is declared in Info.plist`)
  }
  // each package format's MIME type is the `mimetype` entry its format spec names
  for (const ext of ['gladdoc', 'gladsheet']) {
    const spec = read(`../../../docs/format/${ext}.md`)
    assert.match(spec, new RegExp(`Media type\\s*\\|\\s*\`${own[ext].mime.replace('+', '\\+')}\``))
  }
})

test('every other format registers GladOffice only as an alternate handler', () => {
  const others = associations.filter((association) => !isOwn(association))
  assert.ok(others.length > 20)
  for (const association of others) {
    assert.equal(association.rank, 'Alternate', association.name)
    assert.equal(association.contentTypes, undefined, association.name)
  }
  // one class name per association: the Windows installer uses it as the ProgID
  const names = associations.map((association) => association.name)
  assert.equal(new Set(names).size, names.length)
  // no extension twice
  const extensions = associations.flatMap((association) => association.ext)
  assert.equal(new Set(extensions).size, extensions.length)
})

test('the Windows installer hook keeps the earlier default for every format GladOffice did not invent', () => {
  const hooks = config.bundle.windows.nsis.installerHooks
  assert.equal(hooks, './windows/file-associations.nsh')
  const nsh = read(`../src-tauri/${hooks}`)
  assert.match(nsh, /^; SPDX-License-Identifier: Apache-2\.0/)
  const list = /!macro GLADOFFICE_OTHER_TYPES MACRO\n([\s\S]*?)!macroend/.exec(nsh)
  assert.ok(list, 'the hook lists the other types')
  const listed = [...list[1].matchAll(/!insertmacro \$\{MACRO\} "([^"]+)" "([^"]+)"/g)].map(
    ([, ext, name]) => [ext, name],
  )
  // the class Tauri's APP_ASSOCIATE writes is the association's name
  const expected = associations
    .filter((association) => !isOwn(association))
    .flatMap((association) => association.ext.map((ext) => [ext, association.name]))
  assert.deepEqual(listed, expected)
  // installing restores the default and adds Open with; uninstalling removes both
  const body = (name) =>
    new RegExp(`!macro ${name}[^\\n]*\\n([\\s\\S]*?)!macroend`).exec(nsh)?.[1] ?? ''
  const key = 'SHCTX "Software\\Classes\\.${EXT}'
  const openWith = body('GLADOFFICE_OPEN_WITH')
  assert.ok(openWith.includes(`ReadRegStr $R0 ${key}" "\${CLASS}_backup"`))
  assert.ok(openWith.includes(`DeleteRegValue ${key}" ""`))
  assert.ok(openWith.includes(`WriteRegStr ${key}\\OpenWithProgids" "\${CLASS}" ""`))
  const closeWith = body('GLADOFFICE_CLOSE_WITH')
  assert.ok(closeWith.includes(`DeleteRegValue ${key}\\OpenWithProgids" "\${CLASS}"`))
  assert.ok(body('NSIS_HOOK_POSTINSTALL').includes('GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH'))
  assert.ok(
    body('NSIS_HOOK_POSTUNINSTALL').includes('GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH'),
  )
  // the installer stays per user, with no administrator rights
  assert.equal(config.bundle.windows.nsis.installMode, 'currentUser')
})

test('the Linux MIME definitions cover every GladOffice format the desktop file names', () => {
  const xml = read('../src-tauri/resources/gladoffice.xml')
  const types = [...xml.matchAll(/<mime-type type="([^"]+)">([\s\S]*?)<\/mime-type>/g)]
  const defined = Object.fromEntries(types.map(([, type, body]) => [type, body]))
  const mimes = Object.values(own).map(({ mime }) => mime)
  assert.deepEqual(Object.keys(defined).sort(), mimes.sort())
  for (const [ext, { mime }] of Object.entries(own)) {
    const body = defined[mime]
    assert.match(body, new RegExp(`<glob pattern="\\*\\.${ext}"/>`), ext)
    if (mime.endsWith('+zip')) {
      // the ZIP form: `mimetype` is the first entry, stored, its name at offset 30
      assert.match(body, /<sub-class-of type="application\/zip"\/>/, ext)
      assert.ok(body.includes(`offset="30" value="mimetype${mime}"`), ext)
    } else assert.match(body, /<sub-class-of type="application\/json"\/>/, ext)
  }
  // the .deb installs the definitions; the desktop file lists every association's type
  assert.equal(
    config.bundle.linux.deb.files['/usr/share/mime/packages/gladoffice.xml'],
    './resources/gladoffice.xml',
  )
  assert.match(read('../src-tauri/gladoffice.desktop'), /^MimeType=\{\{mime_type\}\}$/m)
  assert.match(read('../src-tauri/gladoffice.desktop'), /^Exec=\{\{exec\}\} %F$/m)
})
