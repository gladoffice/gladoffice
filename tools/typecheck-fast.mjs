// SPDX-License-Identifier: Apache-2.0
// `bun run typecheck:fast [workspace name ...]`: the local opt-in for a faster Svelte type check
// (docs/spec/quality.md, Type checking and lint). It runs the `typecheck` script of every
// workspace that has a `svelte-check` in it, with svelte-check given `--tsgo-experimental-api`,
// so the scripts stay the one place that names the checks. Never in CI: the experimental API
// needs the files inside the tsconfig's root and may change between releases.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/** A `typecheck` script with svelte-check on the experimental tsgo API; other commands as they are. */
export const fastScript = (script) =>
  script.replace(/\bsvelte-check\b/g, 'svelte-check --tsgo-experimental-api')

/** Every workspace whose `typecheck` script runs svelte-check: { name, dir, script }. */
export function svelteWorkspaces() {
  const found = []
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      const file = join(root, group, entry.name, 'package.json')
      if (!entry.isDirectory() || !existsSync(file)) continue
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      const script = pkg.scripts?.typecheck
      if (script && /\bsvelte-check\b/.test(script)) {
        found.push({ name: pkg.name, dir: join(root, group, entry.name), script })
      }
    }
  }
  return found
}

function main(names) {
  const selected = svelteWorkspaces().filter((w) => names.length === 0 || names.includes(w.name))
  if (selected.length === 0) {
    console.error('No workspace with a svelte-check typecheck matches.')
    return 2
  }
  const env = {
    ...process.env,
    PATH: join(root, 'node_modules', '.bin') + delimiter + process.env.PATH,
  }
  const failed = []
  const started = Date.now()
  for (const { name, dir, script } of selected) {
    const t = Date.now()
    console.log(`\n== ${name}`)
    const run = spawnSync(fastScript(script), { cwd: dir, env, shell: true, stdio: 'inherit' })
    console.log(
      `-- ${name}: ${run.status === 0 ? 'ok' : 'FAILED'} in ${((Date.now() - t) / 1000).toFixed(1)} s`,
    )
    if (run.status !== 0) failed.push(name)
  }
  console.log(`\n${selected.length} workspaces in ${((Date.now() - started) / 1000).toFixed(0)} s`)
  if (failed.length > 0) console.error(`Failed: ${failed.join(', ')}`)
  return failed.length > 0 ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)))
}
