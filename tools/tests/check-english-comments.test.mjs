// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const script = fileURLToPath(new URL('../check-english-comments.mjs', import.meta.url))

test('the English guard permits original music titles but checks report prose', () => {
  const root = mkdtempSync(join(tmpdir(), 'music-report-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: root })
    const report = 'packages/music-library/reports/popularity.md'
    const path = join(root, report)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '| classical-okano-momiji | Momiji 紅葉 | 39 | A familiar school song. |\n')
    execFileSync('git', ['add', report], { cwd: root })
    const check = () => spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' })
    assert.equal(check().status, 0)
    writeFileSync(path, '| classical-okano-momiji | Momiji 紅葉 | 39 | 紅葉 |\n')
    const rejected = check()
    assert.equal(rejected.status, 1)
    assert.match(rejected.stderr, /Comments and documentation must be English-only/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('TODO.md and markup, style and workflow comments keep Chinese only inside quotes', () => {
  const root = mkdtempSync(join(tmpdir(), 'english-guard-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: root })
    const status = (file, text) => {
      writeFileSync(join(root, file), text)
      execFileSync('git', ['add', file], { cwd: root })
      const run = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' })
      writeFileSync(join(root, file), '')
      return run.status
    }
    assert.equal(status('TODO.md', '- the search term `生日` and "满版"\n'), 0)
    assert.equal(status('TODO.md', '- decided: 都按建议\n'), 1)
    assert.equal(status('a.svelte', '<p title="日">日</p>\n<!-- the date as "12月25日" -->\n'), 0)
    // interpolated, so that the guard does not read these fixtures as comments of this file
    const zh = '日期'
    assert.equal(status('a.svelte', `<input accept="image/*" />\n<p>${zh}</p>\n<!-- a -->\n`), 0)
    assert.equal(status('a.svelte', `<!--\n  ${zh}\n-->\n`), 1)
    assert.equal(status('a.astro', `---\n// ${zh}\n---\n`), 1)
    assert.equal(status('a.css', `/*\n  ${zh}\n*/\n`), 1)
    assert.equal(status('a.yml', `name: ${zh} # fine\n`), 0)
    assert.equal(status('a.yml', `name: x # ${zh}\n`), 1)
    assert.equal(status('a.toml', `name = "${zh}" # fine\n`), 0)
    assert.equal(status('a.toml', `# ${zh}\n`), 1)
    // a block comment without stars, and the code after it
    assert.equal(status('a.ts', `/*\n  ${zh}\n*/\n`), 1)
    assert.equal(status('a.ts', `/*\n  a\n*/ // ${zh}\n`), 1)
    assert.equal(status('a.ts', `/*\n  a\n*/ const a = '${zh}'\n`), 0)
    assert.equal(status('a.ts', `/* a */\nconst a = '${zh}'\n/* b */\n`), 0)
    assert.equal(status('a.ts', `const a = 'x/*'\nconst b = '${zh}'\n`), 0)
    // Japanese and Russian prose; a glyph or a quoted name is the subject
    const [ja, ru] = ['これはコメント', 'Это комментарий']
    assert.equal(status('a.ts', `// ${ja}\n`), 1)
    assert.equal(status('a.ts', `// ${ru}\n`), 1)
    assert.equal(status('a.ts', `// あ and Қ, "${ja}", '${ru}'\n`), 0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
