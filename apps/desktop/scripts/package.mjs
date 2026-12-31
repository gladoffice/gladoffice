// SPDX-License-Identifier: Apache-2.0
// Builds the desktop packages with electron-builder (docs/spec/desktop-electron.md, Packaging
// and signing): stages the app (main, preload, the addon) and its resources (the engine, the
// native libraries, the notices), turns electron-builder.json's one association list into
// each system's form, builds, gives the .deb its debconf question and prints the sizes.
//
//   node scripts/package.mjs --out <dir> [--linux deb,AppImage | --linux rpm] [--win] [--mac]
//     [--dist <web build>] [--content <dist-usercontent>] [--cargo-target <dir>]
//     [--libraries <dir with onnxruntime/, tesseract/>] [--without-libraries]
//     [--arch x64|arm64]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { ADDON, ADDON_IN_APP, BUNDLES, engineName } from '../electron/layout.ts'
import { addAptSource } from './deb-apt-source.mjs'
import { verifyAppImage } from './verify-appimage.mjs'
import { generateBundleNotices } from '../../../tools/gen-web-notices.mjs'

const desktop = fileURLToPath(new URL('..', import.meta.url))
const repo = resolve(desktop, '../..')
export const LIBRARIES = ['onnxruntime', 'tesseract']
/** ONNX Runtime has no build for Intel Macs, whose app runs its models in WebAssembly. */
export const librariesFor = (platform, arch) =>
  LIBRARIES.filter((name) => !(name === 'onnxruntime' && platform === 'darwin' && arch === 'x64'))
/**
 * The Linux app id (owner decision, 2026-12-15): reverse-DNS, as GNOME 50.0 and 50.1 grant
 * portal shortcuts only to such ids. It names the desktop file, Electron's Wayland app_id and
 * X11 WM_CLASS (desktopName), the MIME definitions and the file manager menus; the command
 * and the icon stay `gladoffice`.
 */
export const LINUX_APP_ID = 'com.gladoffice.GladOffice'
/** What cargo names the addon on each system (a `.node` is that library renamed). */
const CDYLIB = {
  linux: 'libgladoffice_desktop_node.so',
  darwin: 'libgladoffice_desktop_node.dylib',
  win32: 'gladoffice_desktop_node.dll',
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

/**
 * Puts a package's new hash and size into an update feed: the .deb is rebuilt with its
 * debconf question after electron-builder wrote latest-linux.yml.
 */
export function refreshFeed(feed, file) {
  const bytes = readFileSync(file)
  const sha512 = createHash('sha512').update(bytes).digest('base64')
  const name = basename(file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const entry = new RegExp(`(- url: ${name}\\n\\s+sha512: )\\S+(\\n\\s+size: )\\d+`)
  const text = readFileSync(feed, 'utf8')
  if (!entry.test(text)) throw new Error(`${feed} does not list ${basename(file)}`)
  writeFileSync(feed, text.replace(entry, `$1${sha512}$2${bytes.length}`))
}

/**
 * The formats the file managers' menus appear on (docs/spec/desktop.md, Quick bar and file
 * manager menus): every associated one, and what the conversion table's picture, sound, video
 * and e-book kinds open. Code and data files get none. windows/file-associations.nsh lists the
 * same (GLADOFFICE_MENU_TYPES; file-associations.test.mjs).
 */
export function menuExtensions(associations, kinds) {
  const media = kinds.filter((kind) =>
    ['images', 'audio', 'video', 'ebook'].includes(kind.category),
  )
  return [
    ...new Set([...associations.flatMap((a) => a.ext), ...media.flatMap((kind) => kind.opens)]),
  ]
}

/**
 * Each interface language's names in the systems' menu files (docs/spec/desktop.md, File
 * manager menus): Linux locales (`ll_CC`, then `ll` matches) and the Windows LANGID, its
 * primary language (the low 10 bits) or a list of full ids. zh-TW comes after zh, so its full
 * ids win over zh's primary language in the installer.
 */
export const MENU_LOCALES = {
  fr: { linux: ['fr'], windows: 0x0c },
  zh: { linux: ['zh_CN', 'zh_SG'], windows: 0x04 },
  'zh-TW': { linux: ['zh_TW', 'zh_HK'], windows: [0x0404, 0x0c04, 0x1404] },
  de: { linux: ['de'], windows: 0x07 },
  es: { linux: ['es'], windows: 0x0a },
  ja: { linux: ['ja'], windows: 0x11 },
  ko: { linux: ['ko'], windows: 0x12 },
  pt: { linux: ['pt'], windows: 0x16 },
  it: { linux: ['it'], windows: 0x10 },
  ru: { linux: ['ru'], windows: 0x19 },
  ar: { linux: ['ar'], windows: 0x01 },
  hi: { linux: ['hi'], windows: 0x39 },
  id: { linux: ['id'], windows: 0x21 },
  vi: { linux: ['vi'], windows: 0x2a },
  th: { linux: ['th'], windows: 0x1e },
  nl: { linux: ['nl'], windows: 0x13 },
  pl: { linux: ['pl'], windows: 0x15 },
  cs: { linux: ['cs'], windows: 0x05 },
  ms: { linux: ['ms'], windows: 0x3e },
  he: { linux: ['he'], windows: 0x0d },
}

/** The Settings dictionaries, where the menus' words are keys; zh-TW is generated. */
export async function loadMenuWords(langs = ['en', ...Object.keys(MENU_LOCALES)]) {
  const words = {}
  for (const lang of langs) {
    const file = join(repo, 'apps/web/src/settings/locales', `${lang}.ts`)
    if (!existsSync(file)) throw new Error(`${file} is missing: node tools/zh-tw.mjs`)
    const module = await import(pathToFileURL(file).href)
    words[lang] = module.default ?? module.en
  }
  return words
}

// a menu word is one line: a control character would end a desktop entry or an NSIS line
function wordIn(words, lang, key) {
  const text = words[lang]?.[key] ?? words.en[key]
  if (/[\r\n\t\v\f]/.test(text)) throw new Error(`${lang} ${key} has a control character`)
  return text
}

/** `key=` in English and `key[locale]=` for each language whose word is another */
function desktopKeys(key, word, words) {
  const english = wordIn(words, 'en', word)
  const entries = [[key, english]]
  for (const [lang, { linux }] of Object.entries(MENU_LOCALES)) {
    const text = wordIn(words, lang, word)
    if (text !== english) for (const locale of linux) entries.push([`${key}[${locale}]`, text])
  }
  return entries.map(([name, text]) => [name, text.replaceAll('\\', '\\\\')])
}

const desktopLines = (key, word, words) =>
  desktopKeys(key, word, words).map(([name, text]) => `${name}=${text}`)

const nsisString = (text) => `"${text.replace(/[$"]/g, (mark) => (mark === '$' ? '$$' : '$\\"'))}"`

/**
 * The installer's hooks with the menus' words: windows/file-associations.nsh and the
 * GLADOFFICE_MENU_WORDS macro, which puts the words of the user's display language in $R1 and
 * $R2. The byte order mark makes makensis read the words as UTF-8.
 */
export function windowsHooks(nsh, words) {
  // Explorer reads a single & in a MUIVerb as the access key's mark
  const verb = (lang, key) => nsisString(wordIn(words, lang, key).replaceAll('&', '&&'))
  const set = (lang, indent) => [
    `${indent}StrCpy $R1 ${verb(lang, 'quickbarMenuOpen')}`,
    `${indent}StrCpy $R2 ${verb(lang, 'quickbarMenuConvert')}`,
  ]
  const lines = [
    '!macro GLADOFFICE_MENU_WORDS',
    "  System::Call 'kernel32::GetUserDefaultUILanguage() i .R3'",
    '  IntOp $R4 $R3 & 0x3FF',
    ...set('en', '  '),
  ]
  for (const [lang, { windows }] of Object.entries(MENU_LOCALES)) {
    const register = Array.isArray(windows) ? '$R3' : '$R4'
    for (const id of [windows].flat())
      lines.push(`  \${If} ${register} = ${id}`, ...set(lang, '    '), '  ${EndIf}')
  }
  return `\u{FEFF}${nsh}\n${lines.join('\n')}\n!macroend\n`
}

/** where the .deb installs each menu file */
const MENU_FILES = {
  [`${LINUX_APP_ID}.desktop`]: '/usr/share/kio/servicemenus',
  [`${LINUX_APP_ID}.nemo_action`]: '/usr/share/nemo/actions',
}

/**
 * electron-builder's removal script for the .rpm: rpm runs the old package's script after the
 * new one's install step at an update too (its argument then counts the copies left), where it
 * would take away the `gladoffice` command.
 */
export function rpmAfterRemove(template) {
  const [shebang, ...rest] = template.split('\n')
  if (!shebang.startsWith('#!')) throw new Error('The removal script starts with no #! line')
  return [shebang, '[ "$1" = 0 ] || exit 0', ...rest].join('\n')
}

/** Dolphin's service menu (by MIME type) and Nemo's action (by extension). */
export function linuxMenus(associations, kinds, words) {
  const types = [
    ...new Set(associations.map((a) => a.mimeType)),
    'image/*',
    'audio/*',
    'video/*',
    'application/epub+zip',
  ]
  return {
    [`${LINUX_APP_ID}.desktop`]: [
      '[Desktop Entry]',
      'Type=Service',
      // Plasma 5 reads the service type, Plasma 6 the folder
      'X-KDE-ServiceTypes=KonqPopupMenu/Plugin',
      `MimeType=${types.join(';')};`,
      'Actions=convert;open;',
      'X-KDE-Submenu=GladOffice',
      '',
      '[Desktop Action convert]',
      ...desktopLines('Name', 'quickbarMenuConvert', words),
      'Icon=gladoffice',
      'Exec=gladoffice --quickbar %F',
      '',
      '[Desktop Action open]',
      ...desktopLines('Name', 'quickbarMenuOpen', words),
      'Icon=gladoffice',
      'Exec=gladoffice %F',
      '',
    ].join('\n'),
    [`${LINUX_APP_ID}.nemo_action`]: [
      '[Nemo Action]',
      ...desktopLines('Name', 'quickbarMenuConvert', words),
      ...desktopLines('Comment', 'quickbarMenuConvertNote', words),
      'Exec=gladoffice --quickbar %F',
      'Icon-Name=gladoffice',
      'Selection=notnone',
      `Extensions=${menuExtensions(associations, kinds).join(';')};`,
      '',
    ].join('\n'),
  }
}

/**
 * electron-builder's configuration for one build: electron-builder.json with each system's
 * form of the association list. electron-builder would write its own MIME definition for
 * every type on Linux (redefining application/pdf and the rest), so Linux gets the MIME
 * types for its desktop file only and installs our own definitions; macOS reads
 * `contentTypes` (a package format's folder and ZIP forms) as document types of their own.
 * The launcher's Quick bar action takes its name from the dictionaries, and the installer the
 * hooks package.mjs stages with the menus' words.
 */
export function builderConfig(base, { stage, output, dist, content, version, words }) {
  const { $comment: _, fileAssociations, ...config } = structuredClone(base)
  const plain = ({ contentTypes: _types, ...association }) => association
  const mac = config.mac
  mac.fileAssociations = fileAssociations.filter((a) => !a.contentTypes).map(plain)
  mac.extendInfo.CFBundleDocumentTypes = fileAssociations
    .filter((a) => a.contentTypes)
    .map((a) => ({
      CFBundleTypeName: a.name,
      CFBundleTypeRole: a.role,
      LSHandlerRank: a.rank,
      LSItemContentTypes: a.contentTypes,
    }))
  config.win.fileAssociations = fileAssociations.map(plain)
  config.linux.mimeTypes = [...new Set(fileAssociations.map((a) => a.mimeType))]
  for (const target of [config.deb, config.rpm, config.appImage]) {
    const actions = target.desktop.desktopActions
    actions.quickbar = {
      ...Object.fromEntries(desktopKeys('Name', 'settingsQuickBar', words)),
      ...actions.quickbar,
    }
  }
  const installed = [
    `${join(desktop, `resources/${LINUX_APP_ID}.xml`)}=/usr/share/mime/packages/${LINUX_APP_ID}.xml`,
    ...Object.entries(MENU_FILES).map(
      ([file, folder]) => `${join(stage, 'menus', file)}=${folder}/${file}`,
    ),
    `${join(dist, 'licenses')}/=/usr/share/doc/gladoffice/licenses`,
    `${join(stage, 'resources/licenses')}/=/usr/share/doc/gladoffice/native-licenses`,
  ]
  config.deb.fpm = [
    `${join(desktop, 'apt/gladoffice.gpg')}=/usr/share/gladoffice/gladoffice.gpg`,
    ...installed,
  ]
  // rpm removes only the folders a package names as its own
  config.rpm.fpm = [
    ...['/opt/GladOffice', '/usr/share/doc/gladoffice'].flatMap((own) => ['--directories', own]),
    ...installed,
  ]
  config.rpm.afterRemove = join(stage, 'rpm-after-remove.tpl')
  // electron-builder runs in the staged app, which has no dependencies: run in apps/desktop it
  // would pack the workspace's node_modules; so the project's own files are named absolutely
  config.directories = { app: join(stage, 'app'), output, buildResources: desktop }
  for (const [part, key] of [
    [config.linux, 'icon'],
    [config.win, 'icon'],
    [config.mac, 'icon'],
    [config.mac, 'entitlements'],
    [config.mac, 'entitlementsInherit'],
  ])
    part[key] = join(desktop, part[key])
  config.nsis.include = join(stage, config.nsis.include)
  config.asarUnpack = [ADDON_IN_APP]
  // an allowlist: a development run leaves its addon and engine in out/ (sizes.mjs, strayFiles)
  config.files = [
    'package.json',
    ...BUNDLES.map((bundle) => `out/${bundle}`),
    ADDON_IN_APP,
    { from: dist, to: 'dist' },
    { from: content, to: 'dist-usercontent' },
  ]
  config.extraResources = [{ from: join(stage, 'resources'), to: '.' }]
  config.extraMetadata = { version }
  return config
}

/**
 * A copy of electron-builder's AppImage toolset whose usr/lib for the AppImage is libnotify
 * alone, which Electron loads for notifications. electron-builder packs the whole folder and
 * has no option; the app uses none of the others, and libindicator is GPL-3
 * (docs/spec/desktop-native-notices.md).
 */
export function trimToolset(from, to) {
  cpSync(from, to, {
    recursive: true,
    // its tools are relative links to one script, which looks beside itself
    verbatimSymlinks: true,
    filter: (path) => {
      const [top, , library] = relative(from, path).split(sep)
      return top !== 'lib' || !library || library.startsWith('libnotify.')
    },
  })
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`)
}

/** The packaged app's package.json. */
export function appManifest(version, description) {
  return {
    name: 'gladoffice',
    productName: 'GladOffice',
    version,
    description,
    author: 'Tom Chen & GladOffice contributors <packages@gladoffice.com>',
    homepage: 'https://gladoffice.com',
    license: 'Apache-2.0',
    // Electron's Wayland app_id and X11 WM_CLASS; electron-builder names the desktop file and
    // its StartupWMClass after it (syncDesktopName)
    desktopName: `${LINUX_APP_ID}.desktop`,
    main: 'out/main.cjs',
  }
}

/** The app folder electron-builder packs and the resources beside it. */
function stageApp({ stage, cargoTarget, libraries, withoutLibraries, version, arch }) {
  rmSync(stage, { recursive: true, force: true })
  const app = join(stage, 'app')
  const resources = join(stage, 'resources')
  mkdirSync(join(app, 'native'), { recursive: true })
  mkdirSync(join(resources, 'licenses'), { recursive: true })
  run('node', [join(desktop, 'electron/build.mjs')])
  mkdirSync(join(app, 'out'))
  for (const bundle of BUNDLES)
    cpSync(join(desktop, 'electron/out', bundle), join(app, 'out', bundle))
  writeFileSync(
    join(app, 'package.json'),
    `${JSON.stringify(appManifest(version, readJson(join(desktop, 'package.json')).description), null, 2)}\n`,
  )
  const release = join(cargoTarget, 'release')
  const engine = engineName(process.platform)
  for (const file of [CDYLIB[process.platform], engine])
    if (!existsSync(join(release, file)))
      throw new Error(
        `${join(release, file)} is missing: cargo build --release --manifest-path apps/desktop/native/Cargo.toml -p gladoffice-desktop-node -p gladoffice-desktop-core`,
      )
  cpSync(join(release, CDYLIB[process.platform]), join(app, 'native', ADDON))
  cpSync(join(release, engine), join(resources, engine))
  for (const name of librariesFor(process.platform, arch)) {
    const from = join(libraries, name)
    if (existsSync(from)) cpSync(from, join(resources, name), { recursive: true })
    else if (!withoutLibraries)
      throw new Error(
        `${from} is missing: stage it with scripts/${name}.mjs, or pass --without-libraries`,
      )
  }
  // the addon's crates, and Electron's and Chromium's licences (Packaging and signing)
  run('node', [
    join(desktop, 'scripts/native-notices.mjs'),
    '--manifest',
    join(desktop, 'native/node/Cargo.toml'),
    '--output',
    join(stage, 'native-notices'),
  ])
  cpSync(join(stage, 'native-notices'), join(resources, 'licenses'), { recursive: true })
  // the npm packages the main process, preloads and compute process carry (electron-updater…)
  generateBundleNotices({
    root: repo,
    modules: readJson(join(desktop, 'electron/out/bundle-inputs.json')),
    output: join(resources, 'licenses/THIRD-PARTY-JS-NOTICES.txt'),
    title: 'GladOffice desktop app (main process, preloads and compute process)',
  })
  const electron = join(repo, 'node_modules/electron/dist')
  cpSync(join(electron, 'LICENSE'), join(resources, 'licenses/LICENSE.electron.txt'))
  cpSync(
    join(electron, 'LICENSES.chromium.html'),
    join(resources, 'licenses/LICENSES.chromium.html'),
  )
  // both Linux packages hold the same unpacked app, so the .deb carries it too
  if (process.platform === 'linux')
    cpSync(
      join(desktop, 'licenses/APPIMAGE-NOTICES.txt'),
      join(resources, 'licenses/APPIMAGE-NOTICES.txt'),
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      linux: { type: 'string' },
      win: { type: 'boolean' },
      mac: { type: 'boolean' },
      dist: { type: 'string', default: join(repo, 'dist') },
      content: { type: 'string', default: join(repo, 'dist-usercontent') },
      'cargo-target': {
        type: 'string',
        default: process.env.CARGO_TARGET_DIR ?? join(desktop, 'native/target'),
      },
      libraries: { type: 'string', default: join(repo, '.cache/desktop-libraries') },
      'without-libraries': { type: 'boolean' },
      arch: { type: 'string' },
    },
  })
  if (
    !values.out ||
    !(values.linux || values.win || values.mac) ||
    ![undefined, 'x64', 'arm64'].includes(values.arch)
  ) {
    console.error(
      'Usage: node scripts/package.mjs --out <dir> --linux deb,AppImage | --linux rpm | --win | --mac [--arch x64|arm64]',
    )
    process.exit(2)
  }
  const out = resolve(values.out)
  const stage = join(out, 'stage')
  const version = readJson(join(desktop, 'package.json')).version
  stageApp({
    stage,
    cargoTarget: resolve(values['cargo-target']),
    libraries: resolve(values.libraries),
    withoutLibraries: values['without-libraries'],
    version,
    arch: values.arch ?? process.arch,
  })
  const base = readJson(join(desktop, 'electron-builder.json'))
  const kinds = readJson(join(repo, 'packages/platform/src/conversions.json')).kinds
  const words = await loadMenuWords()
  mkdirSync(join(stage, 'menus'))
  for (const [file, text] of Object.entries(linuxMenus(base.fileAssociations, kinds, words)))
    writeFileSync(join(stage, 'menus', file), text)
  const hooks = join(stage, base.nsis.include)
  mkdirSync(dirname(hooks), { recursive: true })
  writeFileSync(hooks, windowsHooks(readFileSync(join(desktop, base.nsis.include), 'utf8'), words))
  const config = builderConfig(base, {
    stage,
    output: out,
    dist: resolve(values.dist),
    content: resolve(values.content),
    version,
    words,
  })
  config.electronVersion = readJson(join(repo, 'node_modules/electron/package.json')).version
  // the Electron already installed, when it is this system's (no download)
  if (values.linux && process.platform === 'linux')
    config.electronDist = join(repo, 'node_modules/electron/dist')
  const linux = values.linux?.split(',') ?? []
  const builder = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
  if (linux.includes('rpm')) {
    const removal = builder.resolve('app-builder-lib/templates/linux/after-remove.tpl')
    writeFileSync(config.rpm.afterRemove, rpmAfterRemove(readFileSync(removal, 'utf8')))
  }
  if (linux.includes('AppImage')) {
    const { getAppImageTools } = builder('app-builder-lib/out/toolsets/linux')
    const { mksquashfs } = await getAppImageTools(config.toolsets.appimage)
    const toolset = join(stage, 'appimage-toolset')
    trimToolset(dirname(mksquashfs), toolset)
    process.env.APPIMAGE_TOOLS_PATH = toolset
  }
  const { build } = await import('electron-builder')
  await build({
    projectDir: join(stage, 'app'),
    config,
    publish: 'never',
    ...(values.linux && { linux }),
    ...(values.win && { win: ['nsis'] }),
    ...(values.mac && { mac: ['dmg'] }),
    // the system's own architecture unless named: the staged addon and libraries are one
    // architecture's (the macOS x64 package is built on an arm64 runner)
    ...(values.arch && { [values.arch]: true }),
  })
  const deb = join(out, config.deb.artifactName)
  if (linux.includes('deb')) {
    addAptSource(deb)
    refreshFeed(join(out, 'latest-linux.yml'), deb)
  }
  const appImage = join(out, config.appImage.artifactName)
  if (linux.includes('AppImage')) verifyAppImage(appImage)
  // the packaged layout's own start, which the E2E projects (the development layout) never see
  if (values.linux && process.platform === 'linux')
    run('node', [join(desktop, 'scripts/launch-check.mjs'), join(out, 'linux-unpacked')])
  run('node', [join(desktop, 'scripts/sizes.mjs'), out])
}
