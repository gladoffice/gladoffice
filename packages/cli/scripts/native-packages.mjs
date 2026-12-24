// SPDX-License-Identifier: Apache-2.0
// The npm CLI's six platform packages and its optional dependencies on them
// (docs/spec/native-compute.md, The command line, The packages). Nothing here is a workspace
// or committed: a release run writes each platform package from a built addon, and the
// optional dependencies go into a staged copy of `gladoffice`, never into
// packages/cli/package.json, whose `bun install` would ask npm for versions not yet published.
//
//   node packages/cli/scripts/native-packages.mjs platform <os-arch> --addon <file> --notices <dir> --out <dir>
//   node packages/cli/scripts/native-packages.mjs cli <unpacked gladoffice package folder> [<os-arch>,…]
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = resolve(CLI, '../..')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const NOTICE_FILES = ['THIRD-PARTY-NATIVE-NOTICES.txt', 'native-inventory.json']

export const PLATFORMS = readJson(join(CLI, 'native/platforms.json'))

export const packageName = (key) => `@gladoffice/cli-${key}`

const LABELS = { linux: 'Linux', darwin: 'macOS', win32: 'Windows' }
/** "Linux x64 (glibc)" */
const systemOf = (key) => {
  const [os, cpu] = key.split('-')
  const { libc } = PLATFORMS[key]
  return `${LABELS[os]} ${cpu}${libc ? ` (${libc})` : ''}`
}

/** the platform package's package.json: npm installs it only where os, cpu and libc match */
export function platformManifest(key, version) {
  const platform = PLATFORMS[key]
  if (!platform) throw new Error(`No platform ${key} in packages/cli/native/platforms.json`)
  const [os, cpu] = key.split('-')
  const cli = readJson(join(CLI, 'package.json'))
  return {
    name: packageName(key),
    version,
    description: `The native part of the gladoffice command line for ${systemOf(key)}`,
    license: 'Apache-2.0',
    author: cli.author,
    homepage: cli.homepage,
    repository: cli.repository,
    // no `main` and no `exports`: the CLI requires the file by its path
    files: ['gladoffice.node', 'licenses'],
    os: [os],
    cpu: [cpu],
    ...(platform.libc ? { libc: [platform.libc] } : {}),
    engines: cli.engines,
  }
}

const readme = (key, version) => `# ${packageName(key)}

The native part of the [gladoffice](https://www.npmjs.com/package/gladoffice) command line
for ${systemOf(key)}: AVIF encoding,
Trace image and MP3 encoding as a Node addon (\`gladoffice.node\`, Rust target
\`${PLATFORMS[key].target}\`).

\`gladoffice\` ${version} installs it as an optional dependency on this system only; do not
install it on its own. Without it, or when it does not load, the command line does the same
work in WebAssembly. \`GLADOFFICE_WASM_ONLY=1\` turns it off.

Apache-2.0 (\`LICENSE\`); the third-party crates the addon links keep their own licences, in
\`licenses/THIRD-PARTY-NATIVE-NOTICES.txt\`.
`

/**
 * Writes the platform package folder `out`: package.json, the addon as gladoffice.node,
 * LICENSE, README.md and licenses/ (apps/desktop/scripts/native-notices.mjs's output for the
 * platform's target).
 */
export function stagePlatform({
  key,
  addon,
  notices,
  out,
  version = readJson(join(CLI, 'package.json')).version,
}) {
  const manifest = platformManifest(key, version)
  if (!existsSync(addon)) throw new Error(`No addon at ${addon}`)
  for (const file of NOTICE_FILES)
    if (!existsSync(join(notices, file))) throw new Error(`No ${file} in ${notices}`)
  const { target } = readJson(join(notices, 'native-inventory.json'))
  if (target !== PLATFORMS[key].target)
    throw new Error(`The notices in ${notices} are for ${target}, not ${PLATFORMS[key].target}`)
  if (existsSync(out)) throw new Error(`${out} exists: stage into a new folder`)
  mkdirSync(join(out, 'licenses'), { recursive: true })
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(join(out, 'README.md'), readme(key, version))
  copyFileSync(join(ROOT, 'LICENSE'), join(out, 'LICENSE'))
  copyFileSync(addon, join(out, 'gladoffice.node'))
  for (const file of NOTICE_FILES) cpSync(join(notices, file), join(out, 'licenses', file))
  return manifest
}

/**
 * Sets the platform packages of `keys` (all six by default) at the package's own version,
 * exactly, as the `optionalDependencies` of the staged `gladoffice` package in `dir` (an
 * unpacked `npm pack`).
 */
export function addOptionalDependencies(dir, keys = Object.keys(PLATFORMS)) {
  for (const key of keys)
    if (!PLATFORMS[key]) throw new Error(`No platform ${key} in packages/cli/native/platforms.json`)
  if (resolve(dir) === CLI)
    throw new Error('Stage a copy: the workspace package.json keeps no optionalDependencies')
  const path = join(dir, 'package.json')
  const manifest = readJson(path)
  if (manifest.name !== 'gladoffice') throw new Error(`${path} is not the gladoffice package`)
  manifest.optionalDependencies = Object.fromEntries(
    keys.map((key) => [packageName(key), manifest.version]),
  )
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest.optionalDependencies
}

function main([command, ...args]) {
  const options = {}
  const positional = []
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      if (!['--addon', '--notices', '--out'].includes(args[i]) || !args[i + 1])
        throw new Error(`Unknown or incomplete argument: ${args[i]}`)
      options[args[i].slice(2)] = resolve(args[++i])
    } else positional.push(args[i])
  }
  if (
    command === 'platform' &&
    positional.length === 1 &&
    options.addon &&
    options.notices &&
    options.out
  )
    return stagePlatform({ key: positional[0], ...options })
  if (command === 'cli' && [1, 2].includes(positional.length) && !Object.keys(options).length)
    return addOptionalDependencies(positional[0], positional[1]?.split(','))
  throw new Error(
    'Usage: native-packages.mjs platform <os-arch> --addon <file> --notices <dir> --out <dir> | cli <package folder> [<os-arch>,…]',
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
