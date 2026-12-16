// SPDX-License-Identifier: Apache-2.0
// AGENTS.md, Licenses: a changed GenOffice file says Apache-2.0 and `Modified by GladOffice.`;
// a new source file says Apache-2.0 (a template MIT, third-party code its own licence).
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, test } from 'node:test'

import { isChecked, licenceOf, problemOf, withoutAddedHeader } from '../check-licence-headers.mjs'

const script = fileURLToPath(new URL('../check-licence-headers.mjs', import.meta.url))
const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const APACHE = '// SPDX-License-Identifier: Apache-2.0\n// Modified by GladOffice.\n'
const upstream = 'export const a = 1\n'

test('an unchanged GenOffice file needs no header, and gaining only the SPDX line is no change', () => {
  assert.equal(problemOf('a.ts', upstream, upstream), '')
  assert.equal(
    problemOf('a.ts', `// SPDX-License-Identifier: Apache-2.0\n${upstream}`, upstream),
    '',
  )
})

test('a changed GenOffice file without Apache-2.0 and the notice fails', () => {
  const changed = 'export const a = 2\n'
  assert.match(
    problemOf('a.ts', changed, upstream),
    /without Apache-2.0 and "Modified by GladOffice\."/,
  )
  assert.match(
    problemOf('a.ts', `// Modified by GladOffice.\n${changed}`, upstream),
    /without Apache-2\.0$/,
  )
  assert.match(
    problemOf('a.ts', `// SPDX-License-Identifier: MIT\n${changed}`, upstream),
    /Apache-2\.0 \(says MIT\)/,
  )
  assert.equal(problemOf('a.ts', `${APACHE}${changed}`, upstream), '')
})

test('the header forms of each file type are read, after a shebang too', () => {
  const changed = 'body { color: red }\n'
  assert.equal(
    problemOf(
      'a.css',
      `/* SPDX-License-Identifier: Apache-2.0; Modified by GladOffice. */\n${changed}`,
      'x\n',
    ),
    '',
  )
  assert.equal(
    problemOf(
      'a.svelte',
      '<!-- SPDX-License-Identifier: Apache-2.0 -->\n<!-- Modified by GladOffice. -->\n<p></p>\n',
      '<b></b>\n',
    ),
    '',
  )
  assert.equal(problemOf('a.mjs', `#!/usr/bin/env node\n${APACHE}${changed}`, 'x\n'), '')
  assert.equal(licenceOf('<!-- SPDX-License-Identifier: MIT -->\n'), 'MIT')
})

test('withoutAddedHeader keeps a notice that explains the change, and the rest of the file', () => {
  const text = `// SPDX-License-Identifier: Apache-2.0\n// Modified by GladOffice. Adds b.\n${upstream}`
  assert.equal(withoutAddedHeader(text), `// Modified by GladOffice. Adds b.\n${upstream}`)
  assert.equal(withoutAddedHeader(`${APACHE}${upstream}`), upstream)
})

test('a GenOffice file rewritten with no upstream code left needs no notice', () => {
  assert.equal(
    problemOf(
      'packages/cli/src/commands/image.ts',
      '// SPDX-License-Identifier: Apache-2.0\nx\n',
      'y\n',
    ),
    '',
  )
})

test('a new file says Apache-2.0; a template may say MIT, third-party code its own licence', () => {
  assert.match(problemOf('b.ts', upstream, undefined), /new file without/)
  assert.equal(
    problemOf('b.ts', `// SPDX-License-Identifier: Apache-2.0\n${upstream}`, undefined),
    '',
  )
  assert.match(
    problemOf('b.ts', `// SPDX-License-Identifier: MIT\n${upstream}`, undefined),
    /new file that says MIT, not Apache-2\.0/,
  )
  assert.equal(
    problemOf(
      'packages/templates/src/b.ts',
      `// SPDX-License-Identifier: MIT\n${upstream}`,
      undefined,
    ),
    '',
  )
  assert.equal(
    problemOf(
      'b.ts',
      `// SPDX-License-Identifier: MIT\n// Portions Copyright (c) Someone. MIT.\n${upstream}`,
      undefined,
    ),
    '',
  )
})

test('a new file with a licence GladOffice does not accept fails', () => {
  const header = (licence, copyright = '') =>
    `// SPDX-License-Identifier: ${licence}\n${copyright}${upstream}`
  const third = '// Copyright (c) Someone Else\n'
  for (const refused of ['GPL-3.0-only', 'LGPL-2.1-or-later', 'AGPL-3.0', 'MPL-2.0', 'Custom'])
    for (const path of ['b.ts', 'packages/templates/src/b.ts'])
      assert.match(
        problemOf(path, header(refused, third), undefined),
        new RegExp(`new file that says ${refused}, a licence GladOffice does not accept`),
      )
  assert.equal(problemOf('b.ts', header('BSD-3-Clause', third), undefined), '')
  assert.match(
    problemOf('b.ts', header('BSD-3-Clause'), undefined),
    /says BSD-3-Clause, not Apache-2\.0/,
  )
})

test('vendored code, generated output and data are not checked', () => {
  assert.equal(isChecked('apps/x/src/vendor/lucide/icons.ts'), false)
  assert.equal(isChecked('packages/x/generated/a.ts'), false)
  assert.equal(isChecked('packages/x/tests/fixtures/a.ts'), false)
  assert.equal(isChecked('packages/x/data.json'), false)
  assert.equal(isChecked('packages/x/src/a.svelte'), true)
})

/** a repository whose first commit is the "clone base" */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-check-licence-'))
  roots.push(root)
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  git('init', '-q')
  const write = (entries) => {
    for (const [rel, text] of Object.entries(entries)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      writeFileSync(join(root, rel), text)
    }
    git('add', '-A')
    git('commit', '-q', '-m', 'files')
    return git('rev-parse', 'HEAD')
  }
  const base = write(files)
  const run = () =>
    spawnSync(process.execPath, [script, '--base', base], { cwd: root, encoding: 'utf8' })
  return { write, run }
}

test('the command compares with the base commit and names each problem', () => {
  const { write, run } = repo({ 'src/up.ts': upstream, 'src/kept.ts': upstream })
  assert.equal(run().status, 0)
  write({ 'src/up.ts': 'export const a = 2\n', 'src/new.ts': 'x\n', 'data/new.json': '{}' })
  const failed = run()
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /src\/up\.ts: changed GenOffice file without Apache-2\.0/)
  assert.match(failed.stderr, /src\/new\.ts: new file without an SPDX-License-Identifier line/)
  assert.doesNotMatch(failed.stderr, /kept\.ts|new\.json/)
  write({
    'src/up.ts': `${APACHE}export const a = 2\n`,
    'src/new.ts': '// SPDX-License-Identifier: MIT\nx\n',
  })
  assert.match(run().stderr, /src\/new\.ts: new file that says MIT, not Apache-2\.0/)
  write({ 'src/new.ts': '// SPDX-License-Identifier: Apache-2.0\nx\n' })
  assert.equal(run().status, 0)
})

test('a checkout without the base commit stops with exit 2', () => {
  const { run } = repo({ 'a.ts': upstream })
  const missing = spawnSync(process.execPath, [script, '--base', '0123456789abcdef'], {
    cwd: dirname(script),
    encoding: 'utf8',
  })
  assert.equal(run().status, 0)
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /None of the clone bases/)
})
