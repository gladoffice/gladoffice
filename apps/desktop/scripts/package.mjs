// SPDX-License-Identifier: Apache-2.0
// Builds the desktop packages with electron-builder (docs/spec/desktop-electron.md, Packaging
// and signing): stages the app (main, preload, the addon) and its resources (the engine, the
// native libraries, the notices), turns electron-builder.json's one association list into
// each system's form, builds, gives the .deb its debconf question and prints the sizes.
//
//   node scripts/package.mjs --out <dir> [--linux deb,AppImage] [--win] [--mac]
//     [--dist <web build>] [--content <dist-usercontent>] [--cargo-target <dir>]
//     [--libraries <dir with onnxruntime/, tesseract/>] [--without-libraries]
//     [--arch x64|arm64]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ADDON, ADDON_IN_APP, BUNDLES, engineName } from '../electron/layout.ts'
import { addAptSource } from './deb-apt-source.mjs'
import { generateBundleNotices } from '../../../tools/gen-web-notices.mjs'

const desktop = fileURLToPath(new URL('..', import.meta.url))
const repo = resolve(desktop, '../..')
export const LIBRARIES = ['onnxruntime', 'tesseract']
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

/** where the .deb installs each menu file */
const MENU_FILES = {
  [`${LINUX_APP_ID}.desktop`]: '/usr/share/kio/servicemenus',
  [`${LINUX_APP_ID}.nemo_action`]: '/usr/share/nemo/actions',
}

/** Dolphin's service menu (by MIME type) and Nemo's action (by extension). */
export function linuxMenus(associations, kinds) {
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
      'Name=Convert with GladOffice…',
      'Icon=gladoffice',
      'Exec=gladoffice --quickbar %F',
      '',
      '[Desktop Action open]',
      'Name=Open with GladOffice',
      'Icon=gladoffice',
      'Exec=gladoffice %F',
      '',
    ].join('\n'),
    [`${LINUX_APP_ID}.nemo_action`]: [
      '[Nemo Action]',
      'Name=Convert with GladOffice…',
      'Comment=Convert the selected files with the GladOffice quick bar',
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
 */
export function builderConfig(base, { stage, output, dist, content, version }) {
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
  config.deb.fpm = [
    `${join(desktop, `resources/${LINUX_APP_ID}.xml`)}=/usr/share/mime/packages/${LINUX_APP_ID}.xml`,
    `${join(desktop, 'apt/gladoffice.gpg')}=/usr/share/gladoffice/gladoffice.gpg`,
    ...Object.entries(MENU_FILES).map(
      ([file, folder]) => `${join(stage, 'menus', file)}=${folder}/${file}`,
    ),
    `${join(dist, 'licenses')}/=/usr/share/doc/gladoffice/licenses`,
    `${join(stage, 'resources/licenses')}/=/usr/share/doc/gladoffice/native-licenses`,
  ]
  // electron-builder runs in the staged app, which has no dependencies: run in apps/desktop it
  // would pack the workspace's node_modules; so the project's own files are named absolutely
  config.directories = { app: join(stage, 'app'), output, buildResources: desktop }
  for (const [part, key] of [
    [config.linux, 'icon'],
    [config.win, 'icon'],
    [config.mac, 'icon'],
    [config.mac, 'entitlements'],
    [config.mac, 'entitlementsInherit'],
    [config.nsis, 'include'],
  ])
    part[key] = join(desktop, part[key])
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
function stageApp({ stage, cargoTarget, libraries, withoutLibraries, version }) {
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
  for (const name of LIBRARIES) {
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
      'Usage: node scripts/package.mjs --out <dir> --linux deb,AppImage | --win | --mac [--arch x64|arm64]',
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
  })
  const base = readJson(join(desktop, 'electron-builder.json'))
  const kinds = readJson(join(repo, 'packages/platform/src/conversions.json')).kinds
  mkdirSync(join(stage, 'menus'))
  for (const [file, text] of Object.entries(linuxMenus(base.fileAssociations, kinds)))
    writeFileSync(join(stage, 'menus', file), text)
  const config = builderConfig(base, {
    stage,
    output: out,
    dist: resolve(values.dist),
    content: resolve(values.content),
    version,
  })
  config.electronVersion = readJson(join(repo, 'node_modules/electron/package.json')).version
  // the Electron already installed, when it is this system's (no download)
  if (values.linux && process.platform === 'linux')
    config.electronDist = join(repo, 'node_modules/electron/dist')
  const { build } = await import('electron-builder')
  await build({
    projectDir: join(stage, 'app'),
    config,
    publish: 'never',
    ...(values.linux && { linux: values.linux.split(',') }),
    ...(values.win && { win: ['nsis'] }),
    ...(values.mac && { mac: ['dmg', 'zip'] }),
    // the system's own architecture unless named: the staged addon and libraries are one
    // architecture's (the macOS x64 package is built on an arm64 runner)
    ...(values.arch && { [values.arch]: true }),
  })
  const deb = join(out, config.deb.artifactName)
  if (existsSync(deb)) {
    addAptSource(deb)
    refreshFeed(join(out, 'latest-linux.yml'), deb)
  }
  // the packaged layout's own start, which the E2E projects (the development layout) never see
  if (values.linux && process.platform === 'linux')
    run('node', [join(desktop, 'scripts/launch-check.mjs'), join(out, 'linux-unpacked')])
  run('node', [join(desktop, 'scripts/sizes.mjs'), out])
}
