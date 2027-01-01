// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { compile } from 'svelte/compiler'
import { warningFilter } from '../svelte-warnings.mjs'

const cwd = fileURLToPath(new URL('../../', import.meta.url))
const oxlintBin = join(cwd, 'node_modules', '.bin', 'oxlint')
const oxlintConfig = join(cwd, '.oxlintrc.json')

/** The config as Oxlint reads it: JSON with comments allowed. */
const oxlintRc = () => JSON.parse(readFileSync(oxlintConfig, 'utf8').replace(/^\s*\/\/.*$/gm, ''))

/** Oxlint on one fixture file: its exit status and what it said. */
function oxlint(name, text) {
  const dir = mkdtempSync(join(tmpdir(), 'oxlint-fixture-'))
  try {
    writeFileSync(join(dir, name), text)
    const run = spawnSync(oxlintBin, ['-c', oxlintConfig, join(dir, name)], { encoding: 'utf8' })
    return { status: run.status, output: run.stdout + run.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('lint ignores nested worktrees and still checks authored source', async () => {
  const lint = new ESLint({ cwd })
  assert.equal(await lint.isPathIgnored('.claude/worktrees/example/apps/docs/src/App.svelte'), true)
  assert.equal(await lint.isPathIgnored('apps/pdf/src/web-svelte/CommentMargin.svelte'), false)
  assert.equal(await lint.isPathIgnored('packages/ai-web/src/AgentPanel.svelte'), false)
  assert.ok(oxlintRc().ignorePatterns.includes('.claude/worktrees/**'))
  const run = oxlint('lint-fixture.ts', 'const text: string = "ready"\nexport { text }\n')
  assert.equal(run.status, 0, run.output)
})

test('eslint reads svelte files in every folder and nothing else', async () => {
  const lint = new ESLint({ cwd })
  const unused = '<script lang="ts">\n  const unused = 1\n</script>\n\n<p>ready</p>\n'
  // folders no list ever named: a new folder is linted from its first file
  for (const folder of ['apps/web/src', 'packages/viewer-kit/src', 'packages/not-yet-made/src']) {
    const [result] = await lint.lintText(unused, { filePath: `${folder}/Fixture.svelte` })
    assert.equal(result.errorCount, 1, folder)
    assert.equal(result.messages[0].ruleId, '@typescript-eslint/no-unused-vars', folder)
  }
  const [clean] = await lint.lintText(
    '<script lang="ts">\n  let n = $state(0)\n</script>\n\n<p>{n}</p>\n',
    {
      filePath: 'apps/web/src/Clean.svelte',
    },
  )
  assert.equal(clean.errorCount, 0)
  // TypeScript and JavaScript are Oxlint's
  assert.equal(await lint.isPathIgnored('apps/web/tests/file-kind.test.ts'), true)
  assert.equal(await lint.isPathIgnored('tools/check-imports.mjs'), true)
})

test('oxlint reads typescript and javascript and leaves svelte files to eslint', () => {
  assert.notEqual(oxlint('fixture.ts', 'const unused = 1\n').status, 0)
  assert.notEqual(oxlint('fixture.mjs', 'const unused = 1\n').status, 0)
  assert.equal(
    oxlint('Fixture.svelte', '<script lang="ts">\n  const unused = 1\n</script>\n').status,
    0,
  )
})

test('Svelte leaves out its three warnings on old syntax and keeps every other', async () => {
  const source = `<script>\n  let { a } = $props()\n</script>
{#if a}{@const b = a}<p class:b use:a>{b}</p>{/if}<img src="x.png" />`
  const codes = (options) =>
    compile(source, { runes: true, ...options })
      .warnings.map((warning) => warning.code)
      .sort()
  const old = ['action_deprecated', 'class_directive_deprecated', 'const_tag_deprecated']
  assert.deepEqual(codes({}), ['a11y_missing_attribute', ...old].sort())
  assert.deepEqual(codes({ warningFilter }), ['a11y_missing_attribute'])
  const tracked = spawnSync('git', ['ls-files', '*svelte.config.*'], { cwd, encoding: 'utf8' })
  for (const file of tracked.stdout.trim().split('\n'))
    assert.match(readFileSync(join(cwd, file), 'utf8'), /\bwarningFilter\b/, file)
})

test('oxlint and eslint ignore the same paths', async () => {
  const { default: config } = await import('../../eslint.config.mjs')
  const eslint = new Set(config[0].ignores)
  const oxlint = new Set(oxlintRc().ignorePatterns)
  // each side's own extra: ESLint's default JS files, Oxlint's default Svelte and Astro files
  for (const only of ['**/*.{js,mjs,cjs}']) eslint.delete(only)
  for (const only of ['**/*.svelte', '**/*.astro']) oxlint.delete(only)
  assert.deepEqual([...oxlint].sort(), [...eslint].sort())
})
