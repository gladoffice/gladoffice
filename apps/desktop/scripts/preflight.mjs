// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const defaultRoot = fileURLToPath(new URL('../../../', import.meta.url))
const nativeLibraries = [
  'gtk+-3.0',
  'webkit2gtk-4.1',
  'javascriptcoregtk-4.1',
  'libsoup-3.0',
  'librsvg-2.0',
]

export function readSources(root = defaultRoot) {
  const nativeRoot = resolve(root, 'apps/desktop/src-tauri')
  const config = JSON.parse(readFileSync(resolve(nativeRoot, 'tauri.conf.json'), 'utf8'))
  // These inspectors target Linux, where Tauri merges this platform overlay.
  const linuxPath = resolve(nativeRoot, 'tauri.linux.conf.json')
  if (existsSync(linuxPath)) {
    const linux = JSON.parse(readFileSync(linuxPath, 'utf8'))
    config.build = { ...config.build, ...linux.build }
    config.bundle.linux.deb.files = {
      ...config.bundle.linux.deb.files,
      ...linux.bundle?.linux?.deb?.files,
    }
  }
  return {
    root,
    nativeRoot,
    config,
    desktop: readFileSync(resolve(nativeRoot, 'gladoffice.desktop'), 'utf8'),
    native: readFileSync(resolve(nativeRoot, 'src/launch_files.rs'), 'utf8'),
    shell: readFileSync(resolve(root, 'apps/web/src/file-kind.ts'), 'utf8'),
    cargo: readFileSync(resolve(nativeRoot, 'Cargo.toml'), 'utf8'),
  }
}

function check(id, ok, detail) {
  return { id, ok, detail }
}

export function inspectSources({ config, desktop, native, shell, nativeRoot }) {
  const advertised = config.bundle.fileAssociations.flatMap((association) => association.ext)
  // Read only the declared arrays, not strings in comments, tests or fallback routes.
  const nativeList = native.match(/const OPENABLE:.*?=\s*&\[([\s\S]*?)\];/)?.[1] ?? ''
  const nativeExtensions = [...nativeList.matchAll(/"([a-z0-9]+)"/g)].map((match) => match[1])
  const editorBlock = shell.slice(
    shell.indexOf('export const editors:'),
    shell.indexOf('// Formats that are binary'),
  )
  const shellExtensions = [...editorBlock.matchAll(/extensions:\s*\[([^\]]*)\]/g)].flatMap(
    (match) => [...match[1].matchAll(/'([a-z0-9]+)'/g)].map((extension) => extension[1]),
  )
  const missingNative = advertised.filter((extension) => !nativeExtensions.includes(extension))
  const missingShell = advertised.filter((extension) => !shellExtensions.includes(extension))
  const targets = [...config.bundle.targets].sort()
  const icons = config.bundle.icon.filter((icon) => !existsSync(resolve(nativeRoot, icon)))
  return [
    check(
      'native-routes',
      missingNative.length === 0,
      missingNative.length
        ? `Missing: ${missingNative.join(', ')}`
        : `${advertised.length} advertised extensions accepted`,
    ),
    check(
      'shell-routes',
      missingShell.length === 0,
      missingShell.length
        ? `Missing: ${missingShell.join(', ')}`
        : 'Every advertised extension has an existing editor route',
    ),
    check(
      'bundle-targets',
      JSON.stringify(targets) === JSON.stringify(['deb', 'dmg', 'nsis']),
      targets.join(', '),
    ),
    check(
      'desktop-template',
      /^Exec=\{\{exec\}\} %F$/m.test(desktop) &&
        /^MimeType=\{\{mime_type\}\}$/m.test(desktop) &&
        /^Type=Application$/m.test(desktop) &&
        config.bundle.linux?.deb?.desktopTemplate === './gladoffice.desktop',
      'Template must retain executable, file-list and MIME placeholders',
    ),
    check(
      'linux-payload-mapping',
      config.bundle.linux?.deb?.files?.['/usr/share/mime/packages/gladoffice.xml'] ===
        './resources/gladoffice.xml' &&
        config.bundle.linux?.deb?.files?.['/usr/share/doc/gladoffice/licenses'] ===
          '../../../dist/licenses',
      'Package the custom MIME definition and unchanged build license directory',
    ),
    check(
      'native-notice-mapping',
      config.build.beforeBundleCommand === 'node scripts/native-notices.mjs' &&
        config.bundle.linux?.deb?.files?.['/usr/share/doc/gladoffice/native-licenses'] ===
          './target/native-notices',
      'Linux bundling generates and separately packages the locked native notice inventory',
    ),
    check(
      'linux-mime-source',
      existsSync(resolve(nativeRoot, 'resources/gladoffice.xml')),
      'The package-owned shared-MIME source exists; generated licenses follow the frontend build',
    ),
    check('binary-name', config.mainBinaryName === 'gladoffice', config.mainBinaryName),
    check(
      'frontend-build',
      config.build.frontendDist === '../../../dist' &&
        config.build.beforeBuildCommand === 'bun --cwd ../.. run build:web',
      'Tauri builds the shared frontend itself',
    ),
    check(
      'icons',
      icons.length === 0,
      icons.length ? `Missing: ${icons.join(', ')}` : 'Configured icon files exist',
    ),
  ]
}

export function runProbe(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  })
  return {
    ok: !result.error && result.status === 0,
    detail:
      [result.error?.message, result.stdout?.trim(), result.stderr?.trim()]
        .filter(Boolean)
        .join('\n') || `Exit ${result.status}`,
  }
}

function atLeast(version, minimum) {
  const actual = version.split('.').map(Number)
  const expected = minimum.split('.').map(Number)
  for (let index = 0; index < Math.max(actual.length, expected.length); index++) {
    if ((actual[index] ?? 0) !== (expected[index] ?? 0))
      return (actual[index] ?? 0) > (expected[index] ?? 0)
  }
  return true
}

export function probeEnvironment({
  root = defaultRoot,
  platform = process.platform,
  nodeVersion = process.versions.node,
  minimumRust = '1.88',
  probe = runProbe,
} = {}) {
  const checks = [
    check('node', atLeast(nodeVersion, '22.12.0'), `Node ${nodeVersion}; requires >=22.12.0`),
  ]
  for (const command of ['cargo', 'rustc', 'bun']) {
    const result = probe(command, ['--version'])
    const version = result.detail.match(/\b(\d+\.\d+\.\d+)/)?.[1]
    const valid =
      command === 'rustc'
        ? version && atLeast(version, minimumRust)
        : command === 'bun'
          ? version && atLeast(version, '1.4.0')
          : true
    checks.push(check(command, Boolean(result.ok && valid), result.detail))
  }
  const cli = probe(process.execPath, [
    resolve(root, 'node_modules/@tauri-apps/cli/tauri.js'),
    '--version',
  ])
  checks.push(check('tauri-cli', cli.ok, cli.detail))
  if (platform === 'linux') {
    for (const library of nativeLibraries) {
      const result = probe('pkg-config', ['--modversion', library])
      checks.push(check(`native-${library}`, result.ok, result.detail))
    }
    for (const command of ['cc', 'make', 'dpkg-deb', 'patchelf']) {
      const result = probe(command, ['--version'])
      checks.push(check(command, result.ok, result.detail.split('\n')[0]))
    }
  } else {
    checks.push(
      check(
        'native-platform',
        false,
        `Native ${platform} prerequisites still need the platform-specific Cargo/build gate`,
      ),
    )
  }
  return checks
}

export function preflight(root = defaultRoot) {
  const sources = readSources(root)
  const minimumRust = sources.cargo.match(/^rust-version\s*=\s*"([^"]+)"/m)?.[1] ?? '1.88'
  const checks = [...inspectSources(sources), ...probeEnvironment({ root, minimumRust })]
  return {
    readyForBuild: checks.every((entry) => entry.ok),
    built: false,
    frontendPresent: existsSync(resolve(root, 'dist/index.html')),
    checks,
    remainingGates: [
      'Full Cargo tests',
      'Scheduled Tauri bundle build',
      'Inspect the actual package',
      'Installed OS open/save and association checks',
    ],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const report = preflight()
    console.log(JSON.stringify(report, null, 2))
    if (!report.readyForBuild) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
