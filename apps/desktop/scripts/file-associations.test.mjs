// SPDX-License-Identifier: Apache-2.0
// File associations (format audit A7; docs/spec/desktop.md, File associations): GladOffice
// owns its own formats and is only an alternate handler for every other one, on macOS by
// rank, on Windows by the NSIS installer's hook, on Linux by the MIME definitions the .deb
// installs. The list is electron-builder.json's (docs/spec/desktop-electron.md, Packaging
// and signing).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { builderConfig, linuxMenus, menuExtensions } from './package.mjs'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const config = JSON.parse(read('../electron-builder.json'))
const associations = config.fileAssociations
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

/** The macOS app's exported types: identifier → conforms-to list, extensions and MIME type. */
function exportedTypes() {
  return new Map(
    config.mac.extendInfo.UTExportedTypeDeclarations.map((type) => [
      type.UTTypeIdentifier,
      {
        conforms: type.UTTypeConformsTo,
        extensions: type.UTTypeTagSpecification['public.filename-extension'],
        mime: [type.UTTypeTagSpecification['public.mime-type']].flat(),
      },
    ]),
  )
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
      assert.ok(form, `${id} is an exported type`)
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
  const xml = read('../resources/com.gladoffice.GladOffice.xml')
  const type =
    /<mime-type type="application\/vnd\.gladoffice\.audio\+zip">([\s\S]*?)<\/mime-type>/.exec(xml)
  assert.ok(type, 'the MIME definitions define the audio project type')
  assert.match(type[1], /offset="30" value="mimetypeapplication\/vnd\.gladoffice\.audio\+zip"/)
  assert.match(type[1], /<glob pattern="\*\.gladaudio"\/>/)
  // Windows keeps it GladOffice's on install and cleans it on uninstall
  const nsh = read('../windows/file-associations.nsh')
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
  const hooks = config.nsis.include
  assert.equal(hooks, 'windows/file-associations.nsh')
  const nsh = read(`../${hooks}`)
  assert.match(nsh, /^; SPDX-License-Identifier: Apache-2\.0/)
  const list = /!macro GLADOFFICE_OTHER_TYPES MACRO\n([\s\S]*?)!macroend/.exec(nsh)
  assert.ok(list, 'the hook lists the other types')
  const listed = [...list[1].matchAll(/!insertmacro \$\{MACRO\} "([^"]+)" "([^"]+)"/g)].map(
    ([, ext, name]) => [ext, name],
  )
  // the class electron-builder's APP_ASSOCIATE writes is the association's name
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
  assert.equal(config.nsis.perMachine, false)
})

// The hooks run on a model of the user's registry, in the order electron-builder's installer
// runs them around its own APP_ASSOCIATE and APP_UNASSOCIATE (FileAssociation.nsh,
// installSection.nsh, uninstaller.nsh).
const DOCX = 'Software\\Classes\\.docx'
const WORD = 'Word document (GladOffice)'

function windowsMachine() {
  const nsh = read('../windows/file-associations.nsh')
  let installed = false
  let updated = false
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
      const words = [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
        ([, quoted, single, bare]) => (quoted ?? single ?? bare).replace(/\$R0/g, () => vars.$R0),
      )
      const [op, ...rest] = words
      if (op === '${IfNot}' && rest[0] === '${isUpdated}') {
        skipping.push(skipping.at(-1) || updated)
        continue
      }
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
      else if (op === 'DeleteRegKey') deleteKey(rest[1], false)
      else if (op !== 'System::Call') assert.fail(`the model does not run: ${line}`)
    }
  }
  // electron-builder's own macros, as its FileAssociation.nsh writes them
  const each = (callback) => {
    for (const association of associations)
      for (const ext of association.ext) callback(`Software\\Classes\\.${ext}`, association.name)
  }
  const uninstall = () => {
    run('customUnInstall')
    each((key, name) => {
      deleteValue(`${key}\\OpenWithProgids`, name)
      deleteKey(`Software\\Classes\\${name}`, false)
    })
    installed = false
  }
  return {
    read: readValue,
    keyExists: (key) => Boolean(values(key)),
    write,
    install() {
      run('customInit')
      // an update runs the old version's uninstaller with --updated first
      if (installed) {
        updated = true
        uninstall()
        updated = false
      }
      each((key, name) => {
        write(key, '', name)
        write(`${key}\\OpenWithProgids`, name, '')
        write(`Software\\Classes\\${name}\\shell\\open\\command`, '', 'gladoffice.exe "%1"')
      })
      run('customInstall')
      installed = true
    },
    uninstall,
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

test('an update keeps the earlier default through the old version’s uninstaller', () => {
  const machine = windowsMachine()
  machine.write(DOCX, '', 'Word.Document.12')
  machine.install()
  machine.install()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
  assert.equal(machine.read(DOCX, `${WORD}_backup`), 'Word.Document.12')
  assert.equal(machine.read(`${DOCX}\\OpenWithProgids`, WORD), '')
  machine.uninstall()
  assert.equal(machine.read(DOCX, ''), 'Word.Document.12')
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

test('the Linux MIME definitions cover every GladOffice format and MusicXML, nothing else', () => {
  const xml = read('../resources/com.gladoffice.GladOffice.xml')
  const types = [...xml.matchAll(/<mime-type type="([^"]+)">([\s\S]*?)<\/mime-type>/g)]
  const defined = Object.fromEntries(types.map(([, type, body]) => [type, body]))
  const mimes = Object.values(own).map(({ mime }) => mime)
  // the one exception to own types only (owner decision, 2026-12-16): the system lacks them
  const musicxml = {
    musicxml: ['application/vnd.recordare.musicxml+xml', 'application/xml'],
    mxl: ['application/vnd.recordare.musicxml', 'application/zip'],
  }
  const borrowed = Object.values(musicxml).map(([mime]) => mime)
  assert.deepEqual(Object.keys(defined).sort(), [...mimes, ...borrowed].sort())
  for (const [ext, [mime, parent]] of Object.entries(musicxml)) {
    assert.ok(
      associations.some((a) => a.ext.includes(ext) && a.mimeType === mime),
      ext,
    )
    assert.match(defined[mime], new RegExp(`<glob pattern="\\*\\.${ext}"/>`), ext)
    assert.ok(defined[mime].includes(`<sub-class-of type="${parent}"/>`), ext)
    // a score's own type: never a magic rule that could claim other XML or ZIP files
    assert.doesNotMatch(defined[mime], /<magic/, ext)
  }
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
  const built = builderConfig(config, { stage: '/s', output: '/o', dist: '/d', content: '/c' })
  assert.ok(
    built.deb.fpm.includes(
      `${fileURLToPath(new URL('../resources/com.gladoffice.GladOffice.xml', import.meta.url))}=/usr/share/mime/packages/com.gladoffice.GladOffice.xml`,
    ),
  )
  assert.deepEqual(built.linux.mimeTypes, [...new Set(associations.map((a) => a.mimeType))])
  // electron-builder would write a MIME definition of its own for every associated type
  assert.equal(built.fileAssociations, undefined)
  assert.equal(built.linux.fileAssociations, undefined)
  assert.deepEqual(config.linux.executableArgs, ['%F'])
})

// The file managers' menus (docs/spec/desktop.md, Quick bar and file manager menus)
const kinds = JSON.parse(read('../../../packages/platform/src/conversions.json')).kinds
const MENU = (ext) => `Software\\Classes\\SystemFileAssociations\\.${ext}\\shell\\GladOffice`

test('the Windows menu offers Open and Convert for every menu format and the uninstall removes it', () => {
  const nsh = read('../windows/file-associations.nsh')
  const list = /!macro GLADOFFICE_MENU_TYPES MACRO\n([\s\S]*?)!macroend/.exec(nsh)
  assert.ok(list, 'the hook lists the menu types')
  const listed = [...list[1].matchAll(/!insertmacro \$\{MACRO\} "([^"]+)"/g)].map(([, ext]) => ext)
  const extensions = menuExtensions(associations, kinds)
  assert.deepEqual(listed, extensions)
  for (const ext of ['docx', 'pdf', 'png', 'heic', 'mp3', 'mp4', 'epub', 'svg'])
    assert.ok(extensions.includes(ext), ext)
  // a code file is no document: no menu on every .js and .json
  for (const ext of ['js', 'json', 'py']) assert.ok(!extensions.includes(ext), ext)

  const machine = windowsMachine()
  const other = 'Software\\Classes\\SystemFileAssociations\\.png\\shell\\Other\\command'
  machine.write(other, '', 'Other.exe "%1"')
  machine.install()
  machine.install()
  for (const ext of extensions) {
    assert.equal(machine.read(MENU(ext), 'MUIVerb'), 'GladOffice', ext)
    // an empty SubCommands makes the shell subkey a cascading menu
    assert.ok(machine.keyExists(MENU(ext)) && machine.read(MENU(ext), 'SubCommands') === '', ext)
    assert.equal(machine.read(`${MENU(ext)}\\shell\\open`, 'MUIVerb'), 'Open with GladOffice')
    assert.equal(machine.read(`${MENU(ext)}\\shell\\open\\command`, ''), '"$appExe" "%1"')
    assert.equal(
      machine.read(`${MENU(ext)}\\shell\\convert`, 'MUIVerb'),
      'Convert with GladOffice...',
    )
    assert.equal(
      machine.read(`${MENU(ext)}\\shell\\convert\\command`, ''),
      '"$appExe" --quickbar "%1"',
    )
  }
  machine.uninstall()
  for (const ext of extensions) {
    assert.ok(!machine.keyExists(MENU(ext)), ext)
    if (ext !== 'png')
      assert.ok(!machine.keyExists(`Software\\Classes\\SystemFileAssociations\\.${ext}`), ext)
  }
  // another program's entry on the same type stays
  assert.equal(machine.read(other, ''), 'Other.exe "%1"')
})

test('the Linux menus cover the same formats and start the quick bar', () => {
  const menus = linuxMenus(associations, kinds)
  const dolphin = menus['com.gladoffice.GladOffice.desktop']
  assert.match(dolphin, /^\[Desktop Entry\]\nType=Service\n/)
  assert.match(dolphin, /^X-KDE-Submenu=GladOffice$/m)
  assert.match(dolphin, /^Actions=convert;open;$/m)
  const mimes = /^MimeType=(.*);$/m.exec(dolphin)[1].split(';')
  for (const type of new Set(associations.map((a) => a.mimeType)))
    assert.ok(mimes.includes(type), type)
  for (const type of ['image/*', 'audio/*', 'video/*', 'application/epub+zip'])
    assert.ok(mimes.includes(type), type)
  assert.match(dolphin, /^Exec=gladoffice --quickbar %F$/m)
  assert.match(dolphin, /^Exec=gladoffice %F$/m)
  const nemo = menus['com.gladoffice.GladOffice.nemo_action']
  assert.match(nemo, /^\[Nemo Action\]\n/)
  assert.match(nemo, /^Exec=gladoffice --quickbar %F$/m)
  assert.equal(/^Extensions=(.*);$/m.exec(nemo)[1], menuExtensions(associations, kinds).join(';'))
  // the .deb installs both where the file managers read them
  const built = builderConfig(config, { stage: '/s', output: '/o', dist: '/d', content: '/c' })
  assert.ok(
    built.deb.fpm.includes(
      '/s/menus/com.gladoffice.GladOffice.desktop=/usr/share/kio/servicemenus/com.gladoffice.GladOffice.desktop',
    ),
  )
  assert.ok(
    built.deb.fpm.includes(
      '/s/menus/com.gladoffice.GladOffice.nemo_action=/usr/share/nemo/actions/com.gladoffice.GladOffice.nemo_action',
    ),
  )
  // every launcher's right-click menu: Quick bar (the desktop file's action)
  assert.equal(config.deb.desktop.entry.Actions, 'quickbar;')
  assert.deepEqual(config.deb.desktop.desktopActions.quickbar, {
    Name: 'Quick bar',
    Exec: 'gladoffice --quickbar',
  })
})
