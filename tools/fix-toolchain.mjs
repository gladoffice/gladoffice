// SPDX-License-Identifier: Apache-2.0
// `bun run fix:toolchain`: redoes the mechanical part of the TypeScript 6/7 and lint change
// (docs/spec/quality.md, Type checking and lint) on code that came in from a branch cut before
// it: run it after merging such a branch, then `bun run lint`, `bun run format:check` and
// `bun run typecheck:all`. Idempotent; it changes nothing that is already right.
//   1. every `typescript` range in a package.json becomes `~6.0.3`;
//   2. a bare `tsc` in a `typecheck` script becomes `node ../../tools/tsgo.mjs` (TypeScript 7),
//      or the TypeScript 6 binary for a `tsconfig.tools.json` check;
//   3. Oxlint's safe fixes (`prefer-as-const`, `no-useless-escape`, `no-regex-spaces`);
//   4. Prettier on the files the change touches (`bun run format`: those changed since the merge
//      base with `next`; `FORMAT_BASE_REF=<branch> bun run fix:toolchain` measures from a branch).
// What is left is for `bun run lint` to name and a person to fix.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const TYPESCRIPT_RANGE = '~6.0.3'
// the rules whose fix cannot change what the code does (`prefer-const` is not one of them:
// it turns a loop index that only the loop body moves into a `const`)
const SAFE_OXLINT_FIXES = {
  'typescript/prefer-as-const': 'error',
  'no-useless-escape': 'error',
  'no-regex-spaces': 'error',
}

/** A `typecheck` script with every bare `tsc` on the compiler it means. */
export function fixScript(script, depth) {
  return script.replace(/(^|&& )tsc ((?:(?!&&).)*)/g, (_, lead, args) =>
    args.includes('tsconfig.tools.json')
      ? `${lead}node ${depth}node_modules/typescript/bin/tsc ${args}`
      : `${lead}node ${depth}tools/tsgo.mjs ${args}`,
  )
}

/** A package.json's text with the TypeScript range and the bare `tsc` scripts fixed. */
export function fixPackageText(text, { isRoot = false } = {}) {
  const pkg = JSON.parse(text)
  const depth = isRoot ? '' : '../../'
  let out = text.replace(/"typescript": "[^"]*"/g, `"typescript": "${TYPESCRIPT_RANGE}"`)
  for (const script of Object.values(pkg.scripts ?? {})) {
    if (!/(^|&& )tsc /.test(script)) continue
    out = out.replace(JSON.stringify(script), JSON.stringify(fixScript(script, depth)))
  }
  return out
}

/** The package.json files of the root and of every workspace under apps/ and packages/. */
function packageFiles() {
  const files = [{ path: join(root, 'package.json'), isRoot: true }]
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      if (entry.isDirectory())
        files.push({ path: join(root, group, entry.name, 'package.json'), isRoot: false })
    }
  }
  return files
}

function run(command, args) {
  return spawnSync(command, args, { cwd: root, stdio: 'inherit' }).status ?? 1
}

function main() {
  let changed = 0
  for (const { path, isRoot } of packageFiles()) {
    let text
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    const fixed = fixPackageText(text, { isRoot })
    if (fixed !== text) {
      writeFileSync(path, fixed)
      changed++
      console.log(`fixed ${path.slice(root.length)}`)
    }
  }
  console.log(`${changed} package.json file(s) changed`)
  // Oxlint with only the safe rules: the real config's ignore list, none of its other rules
  const { ignorePatterns } = JSON.parse(
    readFileSync(join(root, '.oxlintrc.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
  )
  const dir = mkdtempSync(join(tmpdir(), 'fix-toolchain-'))
  try {
    const config = join(dir, 'oxlintrc.json')
    writeFileSync(
      config,
      JSON.stringify({
        plugins: ['typescript'],
        categories: { correctness: 'off' },
        ignorePatterns,
        rules: SAFE_OXLINT_FIXES,
      }),
    )
    run(join(root, 'node_modules', '.bin', 'oxlint'), ['-c', config, '--fix'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return run(process.execPath, [join(root, 'tools', 'format-changed.mjs'), '--write'])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
