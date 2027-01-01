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
import {
  MENU_LOCALES,
  builderConfig,
  linuxMenus,
  loadMenuWords,
  menuExtensions,
  windowsHooks,
} from './package.mjs'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const config = JSON.parse(read('../electron-builder.json'))
const { en } = await loadMenuWords(['en'])
const words = { en }
// a stand-in for a translated dictionary: the tests write no translation
const marked = (lang) =>
  Object.fromEntries(Object.entries(en).map(([key, text]) => [key, `${text} [${lang}]`]))
const paths = { stage: '/s', output: '/o', dist: '/d', content: '/c', words }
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
  gladsound: { mime: 'application/vnd.gladoffice.sound+json' },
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

// the hooks as the build includes them: the static file and the words package.mjs adds
function windowsMachine({
  nsh = windowsHooks(read('../windows/file-associations.nsh'), words),
  uiLanguage = 0x0409,
} = {}) {
  let installed = false
  let updated = false
  let forceRun = false
  const removed = []
  let quit = false
  let errors = false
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
  // NSIS 3.0.4 (electron-builder's): /ifempty looks at subkeys alone, a key with values goes
  const deleteKey = (key, ifEmpty) => {
    if (ifEmpty && hasSubkeys(key)) return
    for (const other of [...keys.keys()])
      if (other === key.toLowerCase() || other.startsWith(`${key.toLowerCase()}\\`))
        keys.delete(other)
  }
  const vars = {}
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
        ([, quoted, single, bare]) =>
          (quoted ?? single ?? bare).replace(
            /\$(R\d|gladofficeClosed)/g,
            (name) => vars[name] ?? '',
          ),
      )
      const [op, ...rest] = words
      if (op === '${IfNot}' && rest[0] === '${isUpdated}') {
        skipping.push(skipping.at(-1) || updated)
        continue
      }
      if (op === '${If}' && rest[0] === '${isUpdated}') {
        skipping.push(skipping.at(-1) || !updated)
        continue
      }
      if (op === '${AndIfNot}' && rest[0] === '${isForceRun}') {
        skipping.push(skipping.pop() || forceRun)
        continue
      }
      if (op === '${AndIf}') {
        skipping.push(skipping.pop() || rest[0] !== rest[2])
        continue
      }
      if (op === '${If}' && rest[0] === '${Errors}') {
        skipping.push(skipping.at(-1) || !errors)
        continue
      }
      if (op === '${If}') {
        const [left, cmp, right] = rest
        // LogicLib: == compares strings, = integers
        const equal = cmp === '=' ? Number(left) === Number(right) : left === right
        skipping.push(skipping.at(-1) || (cmp === '!=' ? equal : !equal))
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
      if (op === '!insertmacro' && rest[0] === 'quitSuccess') quit = true
      else if (op === '!insertmacro') run(rest[0], rest.slice(1))
      else if (op === 'Push') stack.push(vars[target] ?? '')
      else if (op === 'Pop') vars[target] = stack.pop()
      else if (op === 'StrCpy') vars[target] = rest[1]
      else if (op === 'IntOp' && rest[2] === '&')
        vars[target] = String(Number(rest[1]) & Number(rest[3]))
      else if (op === 'System::Call' && rest[0].includes('GetUserDefaultUILanguage()'))
        vars[`$${/\.(R\d)$/.exec(rest[0])[1]}`] = String(uiLanguage)
      else if (op === 'ReadRegStr') vars[target] = readValue(rest[2], rest[3])
      else if (op === 'ClearErrors') errors = false
      else if (op === 'EnumRegValue') errors = !values(rest[2])?.size
      else if (op === 'WriteRegStr') write(rest[1], rest[2], rest[3])
      else if (op === 'DeleteRegValue') deleteValue(rest[1], rest[2])
      else if (op === 'DeleteRegKey' && rest[0] === '/ifempty') deleteKey(rest[2], true)
      else if (op === 'DeleteRegKey') deleteKey(rest[1], false)
      else if (op === 'RMDir' && rest[0] === '/r') removed.push(rest[1])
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
    removed,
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
    /** the update electron-updater starts: whether the installer opens the app when it ends */
    opensAfter(flags, closedTheApp = false) {
      vars.$gladofficeClosed = closedTheApp ? '1' : ''
      updated = flags.includes('--updated')
      forceRun = flags.includes('--force-run')
      quit = false
      run('customInstall')
      return !quit
    },
  }
}

test('the installer opens the app after a first install and Update now, not after an update at closing', () => {
  // electron-builder opens the app after every install with a window
  assert.equal(config.nsis.runAfterFinish, undefined)
  const machine = windowsMachine()
  assert.equal(machine.opensAfter([]), true)
  assert.equal(machine.opensAfter(['--updated', '--force-run']), true)
  assert.equal(machine.opensAfter(['--updated']), false)
  // the user had opened it again while the installer started, and the installer closed it
  assert.equal(machine.opensAfter(['--updated'], true), true)
})

test('the installer and the uninstaller ask an open GladOffice to close and never end it', () => {
  const nsh = read('../windows/file-associations.nsh')
  const templates = '../../../node_modules/app-builder-lib/templates/nsis/include/'
  // electron-builder's own check ends the app's processes unless it finds this macro
  for (const [file, hook] of [
    ['allowOnlyOneInstallerInstance.nsh', 'customCheckAppRunning'],
    ['installUtil.nsh', 'customUnInstallCheck'],
  ]) {
    assert.match(read(templates + file), new RegExp(`!ifmacrodef ${hook}\\n`))
    assert.match(nsh, new RegExp(`^!macro ${hook}\\n`, 'm'))
  }
  assert.match(nsh, /Exec '"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" --close-for-installer'/)
  assert.doesNotMatch(nsh, /taskkill|Stop-Process|KILL_PROCESS|TerminateProcess/)
  // a box without its silent answer would hold a silent run for good
  const boxes = nsh.split('\n').filter((line) => /^[^;]*\bMessageBox\b/.test(line))
  assert.equal(boxes.length, 3)
  for (const box of boxes) assert.match(box, / \/SD ID/)
})

test("uninstalling takes the updater's cache along, an update leaves it", () => {
  const machine = windowsMachine()
  machine.install()
  machine.install()
  assert.deepEqual(machine.removed, [])
  machine.uninstall()
  assert.deepEqual(machine.removed, ['$LOCALAPPDATA\\gladoffice-updater'])
})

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
  const built = builderConfig(config, paths)
  assert.ok(
    built.deb.fpm.includes(
      `${fileURLToPath(new URL('../resources/com.gladoffice.GladOffice.xml', import.meta.url))}=/usr/share/mime/packages/com.gladoffice.GladOffice.xml`,
    ),
  )
  assert.deepEqual(built.linux.mimeTypes, [...new Set(associations.map((a) => a.mimeType))])
  // electron-builder would write a MIME definition of its own for every associated type
  assert.equal(built.fileAssociations, undefined)
  assert.equal(built.linux.fileAssociations, undefined)
  assert.deepEqual(config.deb.executableArgs, ['%F'])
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
      'Convert with GladOffice…',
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

test("the Windows menu words follow the user's display language, English for one without a dictionary", () => {
  const nsh = read('../windows/file-associations.nsh')
  const translated = { en, de: marked('de'), zh: marked('zh'), 'zh-TW': marked('zh-TW') }
  const hooks = windowsHooks(nsh, translated)
  // makensis reads a file with a byte order mark as UTF-8, whatever the build machine's code page
  assert.ok(hooks.startsWith(`\u{FEFF}${nsh}`))
  for (const [uiLanguage, lang] of [
    [0x0407, 'de'],
    // German (Austria) by its primary language
    [0x0c07, 'de'],
    [0x0804, 'zh'],
    [0x1004, 'zh'],
    [0x0404, 'zh-TW'],
    [0x0c04, 'zh-TW'],
    [0x1404, 'zh-TW'],
    [0x0409, 'en'],
    // French has no dictionary in this set, Afrikaans none at all
    [0x040c, 'en'],
    [0x0436, 'en'],
  ]) {
    const machine = windowsMachine({ nsh: hooks, uiLanguage })
    machine.install()
    const name = uiLanguage.toString(16)
    assert.equal(machine.read(MENU('pdf'), 'MUIVerb'), 'GladOffice', name)
    assert.equal(
      machine.read(`${MENU('pdf')}\\shell\\open`, 'MUIVerb'),
      translated[lang].quickbarMenuOpen,
      name,
    )
    assert.equal(
      machine.read(`${MENU('png')}\\shell\\convert`, 'MUIVerb'),
      translated[lang].quickbarMenuConvert,
      name,
    )
  }
  // the installer's own registers come back as they were
  const install = /!macro customInstall\n([\s\S]*?)!macroend/.exec(hooks)[1]
  const pushed = [...install.matchAll(/^\s*Push (\$R\d)$/gm)].map(([, name]) => name)
  const popped = [...install.matchAll(/^\s*Pop (\$R\d)$/gm)].map(([, name]) => name)
  assert.deepEqual(pushed, ['$R1', '$R2', '$R3', '$R4'])
  assert.deepEqual(popped, [...pushed].reverse())
  // NSIS's own quote and variable marks and Explorer's access-key mark in a translation stay text
  const odd = windowsHooks(nsh, { en, de: { ...en, quickbarMenuOpen: 'a "b" $c & d' } })
  assert.ok(odd.includes('StrCpy $R1 "a $\\"b$\\" $$c && d"'))
  assert.throws(
    () => windowsHooks(nsh, { en, de: { ...en, quickbarMenuConvert: 'a\r\nb' } }),
    /control character/,
  )
})

test('every interface language has its system locales for the menus', () => {
  // the 21 interface languages, as the Store listing names them
  const languages = JSON.parse(read('../store.json')).languages.map((tag) =>
    tag === 'zh-TW' ? tag : tag.split('-')[0],
  )
  assert.deepEqual(['en', ...Object.keys(MENU_LOCALES)].sort(), languages.sort())
  // zh-TW's full ids come after zh's primary language, so they win
  const order = Object.keys(MENU_LOCALES)
  assert.ok(order.indexOf('zh-TW') > order.indexOf('zh'))
  assert.deepEqual(MENU_LOCALES['zh-TW'].windows, [0x0404, 0x0c04, 0x1404])
})

test("the Linux menus carry each language's words, English where a dictionary has none", () => {
  const translated = {
    en,
    de: marked('de'),
    zh: marked('zh'),
    'zh-TW': marked('zh-TW'),
    // a dictionary still in English, as before its translation arrives
    fr: { ...en },
  }
  const menus = linuxMenus(associations, kinds, translated)
  const dolphin = menus['com.gladoffice.GladOffice.desktop']
  const action = (name) => dolphin.split(`[Desktop Action ${name}]\n`)[1].split('\n\n')[0]
  const nemo = menus['com.gladoffice.GladOffice.nemo_action']
  for (const [text, key, word] of [
    [action('convert'), 'Name', 'quickbarMenuConvert'],
    [action('open'), 'Name', 'quickbarMenuOpen'],
    [nemo, 'Name', 'quickbarMenuConvert'],
    [nemo, 'Comment', 'quickbarMenuConvertNote'],
  ]) {
    const lines = text.split('\n')
    assert.ok(lines.includes(`${key}=${en[word]}`), `${key} ${word}`)
    for (const [locale, lang] of [
      ['de', 'de'],
      ['zh_CN', 'zh'],
      ['zh_SG', 'zh'],
      ['zh_TW', 'zh-TW'],
      ['zh_HK', 'zh-TW'],
    ])
      assert.ok(lines.includes(`${key}[${locale}]=${translated[lang][word]}`), `${locale} ${word}`)
    assert.ok(!lines.some((line) => line.startsWith(`${key}[fr]=`)), word)
    assert.ok(!lines.some((line) => line.startsWith(`${key}[ja]=`)), word)
  }
  // the submenu's name is the brand
  assert.ok(!dolphin.includes('X-KDE-Submenu['))
  // a backslash in a translation stays text; a line break is refused, never written
  const odd = linuxMenus(associations, kinds, {
    en,
    de: { ...en, quickbarMenuOpen: 'a\\b' },
  })['com.gladoffice.GladOffice.desktop']
  assert.ok(odd.split('\n').includes('Name[de]=a\\\\b'))
  assert.throws(
    () => linuxMenus(associations, kinds, { en, de: { ...en, quickbarMenuOpen: 'a\nb' } }),
    /de quickbarMenuOpen has a control character/,
  )
})

test('the Linux menus cover the same formats and start the quick bar', () => {
  const menus = linuxMenus(associations, kinds, words)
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
  const built = builderConfig(config, paths)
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
  assert.deepEqual(built.deb.desktop.desktopActions.quickbar, {
    Name: 'Quick bar',
    Exec: 'gladoffice --quickbar',
  })
  // the installer includes the hooks with their words, not the file without them
  assert.equal(built.nsis.include, '/s/windows/file-associations.nsh')
})
