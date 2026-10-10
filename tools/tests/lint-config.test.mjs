// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

test('lint ignores nested worktrees and still checks authored source', async () => {
  const cwd = fileURLToPath(new URL('../../', import.meta.url))
  const lint = new ESLint({ cwd })
  assert.equal(await lint.isPathIgnored('.claude/worktrees/example/apps/docs/src/App.tsx'), true)
  assert.equal(await lint.isPathIgnored('apps/web/tests/file-kind.test.ts'), false)
  assert.equal(await lint.isPathIgnored('apps/pdf/src/web-svelte/CommentMargin.svelte'), false)
  assert.equal(await lint.isPathIgnored('packages/ai-web/src/AgentPanel.svelte'), false)
  const [result] = await lint.lintText('const text: string = "ready"\nexport { text }\n', {
    filePath: 'apps/web/tests/lint-fixture.ts',
  })
  assert.equal(result.errorCount, 0)
})
