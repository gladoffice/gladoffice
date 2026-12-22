// SPDX-License-Identifier: Apache-2.0
// The stage -> fly-through rename tool (docs/spec/fly-through.md, The names).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { migrateJsonText, newPath, rewrite } from '../migrate-flythrough.mjs'

const TOOL = fileURLToPath(new URL('../migrate-flythrough.mjs', import.meta.url))

test("a template's stage becomes flyThrough and a second run changes nothing", () => {
  const old = JSON.stringify(
    {
      pages: [{ id: 'a', stage: { kind: 'canvas' }, elements: [{ id: 'stage', name: 'stage' }] }],
      stage: { kind: 'strip', theme: 'meadow' },
    },
    null,
    2,
  )
  const once = migrateJsonText(old)
  assert.deepEqual(JSON.parse(once), {
    pages: [
      { id: 'a', flyThrough: { kind: 'canvas' }, elements: [{ id: 'stage', name: 'stage' }] },
    ],
    flyThrough: { kind: 'strip', theme: 'meadow' },
  })
  assert.equal(migrateJsonText(once), once)
  // a word list keyed "stage" is not a fly-through
  const lexicon = '{"stage":["Bühne"]}'
  assert.equal(migrateJsonText(lexicon), lexicon)
})

test("the rules rename the fly-through's files, names and words and keep the other stages", () => {
  assert.equal(
    newPath('packages/artboard/src/stage/strip/themes.ts'),
    'packages/artboard/src/fly-through/strip/themes.ts',
  )
  assert.equal(
    newPath('packages/artboard/src/components/stage/StageMode.svelte'),
    'packages/artboard/src/components/fly-through/FlyThroughMode.svelte',
  )
  assert.equal(newPath('docs/spec/slides-stage.md'), 'docs/spec/fly-through.md')
  assert.equal(
    newPath('packages/artboard/src/components/show/stage.ts'),
    'packages/artboard/src/components/show/stage.ts',
  )
  const code = [
    "import { stageOf, type StageKind } from '../edit'",
    "import { stageLightFields } from '../../video/stage-lightfield'",
    '// the continuous stage at a stop (docs/spec/slides-stage.md, 2.4)',
    "const STAGE_KINDS: StageKind[] = ['strip']",
    "el.setAttribute('data-stage-plane', t('Hero|platformer stage'))",
    "if (op.op === 'setStage') return doc.stage",
  ].join('\n')
  assert.equal(
    rewrite('packages/artboard/src/stage/strip/view.ts', code),
    [
      "import { flyThroughOf, type FlyThroughKind } from '../edit'",
      "import { stageLightFields } from '../../video/stage-lightfield'",
      '// the fly-through at a stop (docs/spec/fly-through.md, 2.4)',
      "const FLY_THROUGH_KINDS: FlyThroughKind[] = ['strip']",
      "el.setAttribute('data-fly-through-plane', t('Hero|platformer fly-through'))",
      "if (op.op === 'setFlyThrough') return doc.flyThrough",
    ].join('\n'),
  )
  // elsewhere only the moved imports and the names they bring
  assert.equal(
    rewrite(
      'packages/artboard/src/components/dialogs/PresentMode.svelte',
      "import { stageOf } from '../../stage/edit'\nconst stage = stageOf(doc) // the stage\n",
    ),
    "import { flyThroughOf } from '../../fly-through/edit'\nconst stage = flyThroughOf(doc) // the stage\n",
  )
  // a dictionary renames its keys, never a translation
  assert.equal(
    rewrite('packages/artboard/src/i18n/locales/de.ts', "  'Hero|platformer stage': 'Held',\n"),
    "  'Hero|platformer fly-through': 'Held',\n",
  )
})

// core.autocrlf off: GitHub's Windows runner turns it on globally, and its checkouts would
// write the compared files with CRLF
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  )
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

test('an old-name patch series applies with git am -3 after the rename', () => {
  const root = mkdtempSync(join(tmpdir(), 'flythrough-test-'))
  try {
    const repo = join(root, 'repo')
    mkdirSync(repo)
    git(repo, 'init', '-q', '-b', 'main')
    const files = {
      'packages/artboard/src/stage/road/themes.ts':
        "// SPDX-License-Identifier: MIT\nimport type { RoadStage } from '../../types-stage'\n\nexport const THEMES = ['neon', 'snow']\nexport const themeOf = (stage: RoadStage) => stage.theme\n",
      'packages/artboard/src/types-stage.ts':
        "export interface RoadStage {\n  kind: 'road'\n  theme: string\n}\n",
      'packages/artboard/src/i18n/en.ts':
        "export const en = {\n  'Snow|road scenery': 'Snow|road scenery',\n}\n",
      'packages/templates/templates/a.json':
        '{\n  "stage": {\n    "kind": "road",\n    "theme": "neon"\n  }\n}\n',
    }
    for (const [path, text] of Object.entries(files)) put(repo, path, text)
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'base')
    const base = git(repo, 'rev-parse', 'HEAD').trim()
    // the delivery: made against the old names
    git(repo, 'switch', '-q', '-c', 'delivery')
    put(
      repo,
      'packages/artboard/src/stage/road/themes.ts',
      files['packages/artboard/src/stage/road/themes.ts'].replace("'snow']", "'snow', 'ice']"),
    )
    put(
      repo,
      'packages/artboard/src/stage/road/ice.ts',
      "import { themeOf } from './themes'\nexport const ice = themeOf\n",
    )
    put(
      repo,
      'packages/templates/templates/a.json',
      files['packages/templates/templates/a.json'].replace('neon', 'ice'),
    )
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'The ice theme')
    git(repo, 'format-patch', '-q', base, '-o', join(root, 'old'))
    // the rename, then a later change on the renamed branch next to the delivery's lines
    git(repo, 'switch', '-q', 'main')
    for (const path of Object.keys(files)) {
      const text = rewrite(path, readFileSync(join(repo, path), 'utf8'))
      rmSync(join(repo, path))
      put(repo, newPath(path), text)
    }
    const themes = join(repo, 'packages/artboard/src/fly-through/road/themes.ts')
    writeFileSync(
      themes,
      readFileSync(themes, 'utf8').replace(
        '// SPDX-License-Identifier: MIT',
        '// SPDX-License-Identifier: Apache-2.0',
      ),
    )
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'rename')
    execFileSync(
      'node',
      [TOOL, 'patches', '--base', base, '--out', join(root, 'new'), join(root, 'old')],
      { cwd: repo },
    )
    const patches = readdirSync(join(root, 'new')).map((n) => join(root, 'new', n))
    git(repo, 'am', '-q', '-3', ...patches)
    assert.equal(
      readFileSync(themes, 'utf8'),
      "// SPDX-License-Identifier: Apache-2.0\nimport type { RoadFlyThrough } from '../../types-fly-through'\n\nexport const THEMES = ['neon', 'snow', 'ice']\nexport const themeOf = (flyThrough: RoadFlyThrough) => flyThrough.theme\n",
    )
    assert.match(
      readFileSync(join(repo, 'packages/artboard/src/fly-through/road/ice.ts'), 'utf8'),
      /themeOf/,
    )
    assert.equal(
      JSON.parse(readFileSync(join(repo, 'packages/templates/templates/a.json'), 'utf8')).flyThrough
        .theme,
      'ice',
    )
    assert.equal(git(repo, 'log', '-1', '--format=%s'), 'The ice theme\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
