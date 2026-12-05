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
  gladaudio: { mime: 'application/vnd.gladoffice.audio+zip', type: 'com.gladoffice.gladaudio' },
  gladmusic: { mime: 'application/vnd.gladoffice.music+json' },
}
const isOwn = (association) => association.ext.some((ext) => ext in own)

/** Info.plist's exported types: identifier → conforms-to list, extensions and MIME type. */
function exportedTypes() {
  const plist = read('../src-tauri/Info.plist')
  const strings = (body, key) =>
    [
      ...(new RegExp(`<key>${key}</key>\\s*(<array>[\\s\\S]*?</array>|<string>[^<]*</string>)`)
        .exec(body)?.[1]
        .matchAll(/<string>([^<]*)<\/string>/g) ?? []),
    ].map(([, value]) => value)
  const types = new Map()
  for (const [, id, body] of plist.matchAll(
    /<key>UTTypeIdentifier<\/key>\s*<string>([^<]+)<\/string>([\s\S]*?)<\/dict>\s*<\/dict>/g,
  ))
    types.set(id, {
      conforms: strings(body, 'UTTypeConformsTo'),
      extensions: strings(body, 'public.filename-extension'),
      mime: strings(body, 'public.mime-type'),
    })
  return types
}

test('GladOffice owns its own formats and names both forms macOS declares', () => {
  const declared = exportedTypes()
  for (const [ext, { mime, type }] of Object.entries(own)) {
    const association = associations.find((entry) => entry.ext.includes(ext))
    assert.ok(association, `.${ext} is associated`)
    assert.deepEqual(association.ext, [ext])
    assert.equal(association.mimeType, mime, ext)
    assert.equal(association.rank, 'Owner', ext)
    assert.equal(association.role, 'Editor', ext)
    if (!type) {
      assert.equal(association.contentTypes, undefined, ext)
      continue
    }
    // macOS reads contentTypes in place of the extension, so it names a type for each form:
    // the folder form (a package) and the single-file ZIP (data), same extension and MIME
    assert.deepEqual(association.contentTypes, [type, `${type}.zip`], ext)
    const forms = association.contentTypes.map((id) => {
      const form = declared.get(id)
      assert.ok(form, `${id} is declared in Info.plist`)
      assert.deepEqual(form.extensions, [ext], id)
      assert.deepEqual(form.mime, [mime], id)
      return form
    })
    assert.ok(
      forms.some(({ conforms }) => conforms.includes('com.apple.package')),
      `${ext}: a package type for the folder form`,
    )
    const file = forms.find(({ conforms }) => conforms.includes('public.data'))
    assert.ok(file, `${ext}: a data type for the ZIP form`)
    assert.ok(file.conforms.includes('public.zip-archive'), ext)
    assert.ok(!file.conforms.includes('com.apple.package'), ext)
  }
  // each package format's MIME type is the `mimetype` entry its format spec names
  for (const ext of ['gladdoc', 'gladsheet', 'gladaudio']) {
    const spec = read(`../../../docs/format/${ext}.md`)
    assert.match(spec, new RegExp(`Media type\\s*\\|\\s*\`${own[ext].mime.replace('+', '\\+')}\``))
  }
})

test('GladOffice owns .gladaudio, both forms', () => {
  const association = associations.find((entry) => entry.ext.includes('gladaudio'))
  assert.deepEqual(association, {
    ext: ['gladaudio'],
    name: 'GladOffice audio project',
    mimeType: 'application/vnd.gladoffice.audio+zip',
    contentTypes: ['com.gladoffice.gladaudio', 'com.gladoffice.gladaudio.zip'],
    role: 'Editor',
    rank: 'Owner',
  })
  const declared = exportedTypes()
  assert.ok(declared.get('com.gladoffice.gladaudio').conforms.includes('com.apple.package'))
  assert.ok(declared.get('com.gladoffice.gladaudio.zip').conforms.includes('public.zip-archive'))
  // Linux tells the ZIP form by its stored mimetype at offset 30, and by its name
  const xml = read('../src-tauri/resources/gladoffice.xml')
  const type =
    /<mime-type type="application\/vnd\.gladoffice\.audio\+zip">([\s\S]*?)<\/mime-type>/.exec(xml)
  assert.ok(type, 'gladoffice.xml defines the audio project type')
  assert.match(type[1], /offset="30" value="mimetypeapplication\/vnd\.gladoffice\.audio\+zip"/)
  assert.match(type[1], /<glob pattern="\*\.gladaudio"\/>/)
  // Windows keeps it GladOffice's on install and cleans it on uninstall
  const nsh = read('../src-tauri/windows/file-associations.nsh')
  assert.match(nsh, /!insertmacro \$\{MACRO\} "gladaudio" "GladOffice audio project"/)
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
  // GladOffice's own formats are listed too, for the uninstall's cleanup
  const ownList = /!macro GLADOFFICE_OWN_TYPES MACRO\n([\s\S]*?)!macroend/.exec(nsh)
  assert.ok(ownList, 'the hook lists the own types')
  assert.deepEqual(
    [...ownList[1].matchAll(/!insertmacro \$\{MACRO\} "([^"]+)" "([^"]+)"/g)].map(
      ([, ext, name]) => [ext, name],
    ),
    associations
      .filter(isOwn)
      .flatMap((association) => association.ext.map((ext) => [ext, association.name])),
  )
  // the installer stays per user, with no administrator rights
  assert.equal(config.bundle.windows.nsis.installMode, 'currentUser')
})

// The hooks run on a model of the user's registry, in the order Tauri's installer runs
// them around its own APP_ASSOCIATE and APP_UNASSOCIATE (FileAssociation.nsh).
const DOCX = 'Software\\Classes\\.docx'
const WORD = 'Word document (GladOffice)'

function windowsMachine() {
  const nsh = read('../src-tauri/windows/file-associations.nsh')
  const macros = new Map()
  for (const [, name, params, body] of nsh.matchAll(
    /^!macro (\S+)([^\n]*)\n([\s\S]*?)^!macroend/gm,
  ))
    macros.set(name, {
      params: params.trim().split(/\s+/).filter(Boolean),
      lines: body.split('\n'),
    })
  const keys = new Map()
  const values = (key) => keys.get(key.toLowerCase())
  const ensure = (key) => {
    if (!values(key)) keys.set(key.toLowerCase(), new Map())
    return values(key)
  }
  const readValue = (key, name) => values(key)?.get(name) ?? ''
  const write = (key, name, value) => void ensure(key).set(name, value)
  const deleteValue = (key, name) => void values(key)?.delete(name)
  const hasSubkeys = (key) =>
    [...keys.keys()].some((other) => other.startsWith(`${key.toLowerCase()}\\`))
  const deleteKey = (key, ifEmpty) => {
    if (ifEmpty && (values(key)?.size || hasSubkeys(key))) return
    for (const other of [...keys.keys()])
      if (other === key.toLowerCase() || other.startsWith(`${key.toLowerCase()}\\`))
        keys.delete(other)
  }
  const vars = { $R0: '' }
  const stack = []
  const run = (name, args = []) => {
    const macro = macros.get(name)
    assert.ok(macro, `macro ${name}`)
    const skipping = []
    for (const raw of macro.lines) {
      let line = raw.trim()
      macro.params.forEach((param, index) => (line = line.replaceAll(`\${${param}}`, args[index])))
      if (!line || line.startsWith(';')) continue
      const words = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, bare]) =>
        (quoted ?? bare).replace(/\$R0/g, () => vars.$R0),
      )
      const [op, ...rest] = words
      if (op === '${If}') {
        const [left, cmp, right] = rest
        skipping.push(skipping.at(-1) || (cmp === '==' ? left !== right : left === right))
        continue
      }
      if (op === '${Else}') {
        const outer = skipping.at(-2) ?? false
        skipping.push(outer || !skipping.pop())
        continue
      }
      if (op === '${EndIf}') {
        skipping.pop()
        continue
      }
      if (skipping.at(-1)) continue
      // the destination variable is the raw word, not its value
      const target = line.split(/\s+/)[1]
      if (op === '!insertmacro') run(rest[0], rest.slice(1))
      else if (op === 'Push') stack.push(vars.$R0)
      else if (op === 'Pop') vars.$R0 = stack.pop()
      else if (op === 'StrCpy') vars[target] = rest[1]
      else if (op === 'ReadRegStr') vars[target] = readValue(rest[2], rest[3])
      else if (op === 'WriteRegStr') write(rest[1], rest[2], rest[3])
      else if (op === 'DeleteRegValue') deleteValue(rest[1], rest[2])
      else if (op === 'DeleteRegKey' && rest[0] === '/ifempty') deleteKey(rest[2], true)
      else if (op !== 'System::Call') assert.fail(`the model does not run: ${line}`)
    }
  }
  // Tauri's own macros, as FileAssociation.nsh writes them
  const each = (callback) => {
    for (const association of associations)
      for (const ext of association.ext) callback(`Software\\Classes\\.${ext}`, association.name)
  }
  return {
    read: readValue,
    keyExists: (key) => Boolean(values(key)),
    write,
    install() {
      run('NSIS_HOOK_PREINSTALL')
      each((key, name) => {
        write(key, `${name}_backup`, readValue(key, ''))
        write(key, '', name)
        write(`Software\\Classes\\${name}\\shell\\open\\command`, '', 'GladOffice.exe "%1"')
      })
      run('NSIS_HOOK_POSTINSTALL')
    },
    uninstall() {
      run('NSIS_HOOK_PREUNINSTALL')
      each((key, name) => {
        write(key, '', readValue(key, `${name}_backup`))
        deleteKey(`Software\\Classes\\${name}`, false)
      })
      run('NSIS_HOOK_POSTUNINSTALL')
    },
  }
}

test('installing keeps the earlier default and adds GladOffice to Open with', () => {
  const machine = windowsMachine()
  machine.write(DOCX, '', 'Word.Document.12')
  machine.install()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
  assert.equal(machine.read(`${DOCX}\\OpenWithProgids`, WORD), '')
  assert.ok(machine.keyExists(`${DOCX}\\OpenWithProgids`))
  // no earlier default: none written, so the machine-wide one applies
  assert.equal(machine.read('Software\\Classes\\.pdf', ''), '')
  // GladOffice's own formats are GladOffice's
  assert.equal(machine.read('Software\\Classes\\.gladdoc', ''), 'GladOffice text document')
})

test('reinstalling over an install that made GladOffice the default keeps the original default', () => {
  const machine = windowsMachine()
  // what an install before the hooks left
  machine.write(DOCX, '', WORD)
  machine.write(DOCX, `${WORD}_backup`, 'Word.Document.12')
  machine.install()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
  assert.equal(machine.read(DOCX, `${WORD}_backup`), 'Word.Document.12')
  machine.uninstall()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
})

test('uninstalling keeps a default another program set after the install', () => {
  const machine = windowsMachine()
  machine.write(DOCX, '', 'Word.Document.12')
  machine.install()
  machine.write(DOCX, '', 'LibreOffice.WriterDocument.1')
  machine.uninstall()
  assert.equal(machine.read(DOCX, ''), 'LibreOffice.WriterDocument.1')
  assert.equal(machine.read(DOCX, `${WORD}_backup`), '')
  assert.ok(!machine.keyExists(`${DOCX}\\OpenWithProgids`))
})

test('uninstalling after the user chose GladOffice puts back the default kept at install', () => {
  const machine = windowsMachine()
  machine.write(DOCX, '', 'Word.Document.12')
  machine.install()
  machine.write(DOCX, '', WORD)
  machine.uninstall()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
})

test('another program whose class has a plain name keeps its default and its class', () => {
  const machine = windowsMachine()
  const MD = 'Software\\Classes\\.md'
  machine.write(MD, '', 'Markdown')
  machine.write('Software\\Classes\\Markdown\\shell\\open\\command', '', 'Editor.exe "%1"')
  machine.install()
  assert.equal(machine.read(MD, ''), 'Markdown')
  assert.equal(
    machine.read('Software\\Classes\\Markdown\\shell\\open\\command', ''),
    'Editor.exe "%1"',
  )
  machine.uninstall()
  assert.equal(machine.read(MD, ''), 'Markdown')
  assert.equal(
    machine.read('Software\\Classes\\Markdown\\shell\\open\\command', ''),
    'Editor.exe "%1"',
  )
  // every class the installer writes is GladOffice's by its name
  for (const association of associations)
    assert.match(association.name, /^GladOffice |\(GladOffice\)$/)
})

test('updating and then uninstalling leaves no own format pointing at a removed class', () => {
  const GLADDOC = 'Software\\Classes\\.gladdoc'
  const machine = windowsMachine()
  machine.install()
  machine.install()
  assert.equal(machine.read(GLADDOC, ''), 'GladOffice text document')
  machine.uninstall()
  assert.ok(!machine.keyExists(GLADDOC))
  // a default another program set for an own format after the install stays
  const other = windowsMachine()
  other.install()
  other.write(GLADDOC, '', 'Other.Gladdoc')
  other.uninstall()
  assert.equal(other.read(GLADDOC, ''), 'Other.Gladdoc')
})

test('uninstalling leaves no key of GladOffice behind, for its own formats too', () => {
  const machine = windowsMachine()
  machine.install()
  machine.uninstall()
  for (const association of associations)
    for (const ext of association.ext)
      assert.ok(!machine.keyExists(`Software\\Classes\\.${ext}`), ext)
  // another program's Open with entry stays
  const other = windowsMachine()
  other.write(`${DOCX}\\OpenWithProgids`, 'LibreOffice.WriterDocument.1', '')
  other.install()
  other.uninstall()
  assert.ok(other.keyExists(`${DOCX}\\OpenWithProgids`))
  assert.equal(other.read(DOCX, ''), '')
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
