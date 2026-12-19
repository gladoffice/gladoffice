// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): UI code and the English dictionaries write
// keyboard shortcuts in Mac notation (⇧⌘S, ⌥-drag), which the shared formatter
// (`platformShortcuts`, @gladoffice/i18n) shows in the system's own form. This scan fails
// on Windows notation ("Ctrl+S", "Alt + drag", "Shift-click"), on "Cmd", on Mac glyphs out
// of Apple's ⌃⌥⇧⌘ order and on a "+" after the glyphs ("⌘+K"). Comments, tests, the other
// languages' dictionaries (they follow English through the translation queue), the upstream
// engines and the CLI are not scanned; ALLOWED holds the deliberate exceptions.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Upstream engine packages (AGENTS.md) and code that is not the app's UI. */
const SKIP = new RegExp(
  '^packages/(?:docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate|cli)/' +
    '|/(?:tests?|e2e|fixtures|vendor|scripts)/|\\.(?:test|spec)\\.[cm]?[jt]sx?$|\\.d\\.ts$',
)
const LANGS = 'zh|zh-TW|ja|ko|fr|de|es|th|id|ru|ar|pt|it|pl|cs|nl|ms|he|hi|vi'
/** another language's dictionary: a language-named file in an i18n or locales folder */
const OTHER_LANGUAGE = new RegExp(
  `/(?:[\\w-]*(?:i18n|locales?)|translations)/(?:.*/)?(?:${LANGS})\\.(?:ts|json)$`,
)

/**
 * The deliberate exceptions: a file (all its lines) or a file and a line pattern, with the
 * reason.
 */
export const ALLOWED = [
  {
    file: 'packages/image-editor/src/keys.ts',
    reason: 'the key table is binding syntax ("Mod+Shift+D"), shown through formatCombo',
  },
  {
    file: /^packages\/image-editor\/src\/(?:packs|editor|tools)\//,
    line: /shortcut: \[|_KEYS = \[/,
    reason: "commands' and modes' bindings in the key table's syntax, shown through formatCombo",
  },
  {
    file: 'apps/docs/src/renderer/shortcuts.ts',
    line: /\bwin: '/,
    reason: "Word's Windows chord where it differs from the Mac's, shown off the Mac only",
  },
  {
    file: /^(?:apps\/docs\/src\/web-svelte\/Ribbon\.svelte|packages\/ui\/src\/ribbon-collapse\.ts)$/,
    line: /(?:IS_MAC|isMac) \?/,
    reason: 'the Windows key where the binding differs by system, formatted by platformShortcuts',
  },
  {
    file: 'packages/docs-core/src/i18n/strings-editor.ts',
    line: /editorJumpHint(?:Win|Mac):/,
    reason:
      'every language in one file: the Windows-only variant, and the Mac variants the translation queue updates',
  },
  {
    file: 'packages/artboard/src/components/dialogs/ShortcutsDialog.svelte',
    line: /tLiteral\('On a Mac, use ⌘ for Ctrl and ⌥ for Alt\.'\)/,
    reason: 'the footnote names the Mac keys themselves and stays literal (owner, 2026-11-20)',
  },
  {
    file: 'packages/artboard/src/i18n/en.ts',
    line: /'On a Mac, use ⌘ for Ctrl and ⌥ for Alt\.'/,
    reason: 'the footnote names the Mac keys themselves and stays literal (owner, 2026-11-20)',
  },
  {
    file: /\.svelte$/,
    line: /\baria-keyshortcuts=|\bdata-command=/,
    reason: "ARIA's own key syntax, and command ids that are not shown",
  },
  {
    file: 'apps/web/src/shell-registry.ts',
    line: /\bwhy: '/,
    reason: 'a note on why a module loads early, never shown',
  },
  {
    file: 'packages/docs-core/src/ai/break-tool.ts',
    reason: 'a tool description the AI model reads, never shown',
  },
  {
    file: /\/agent\//,
    line: /\bdescription: /,
    reason: 'a field description the AI model reads, never shown',
  },
  {
    file: /^packages\/i18n\/src\//,
    reason: 'the formatter itself',
  },
  {
    file: /^apps\/styles-site\//,
    reason: 'the static style site has no system detection and names both keys',
  },
]

const WINDOWS = /\b(?:Ctrl|Strg|Cmd|Command|Option|Alt|Shift)\s*[+-]\s*(?!JIS)(?=[^\s'"`,)])/
/**
 * a ProseMirror or CodeMirror key name ('Mod-Shift-Enter': …, or CodeMirror's
 * { key: 'Mod-Shift-z' }): binding syntax, not shown
 */
const KEYMAP_NAME =
  /(['"])(?:(?:Mod|Ctrl|Alt|Shift|Meta|Cmd)-)+[^'"\s]+\1(?=\s*:)|(?<=\bkey:\s*)(['"])(?:(?:Mod|Ctrl|Alt|Shift|Meta|Cmd)-)+[^'"\s]+\2/g
const CMD = /\bCmd\b/
const ORDER = '⌃⌥⇧⌘'
const GLYPHS = /[⌃⌥⇧⌘]{2,}/g
const PLUS_WORD = /[⌃⌥⇧⌘]\+(?=\p{L})/u

/** the code of a line without a trailing // comment (outside quotes) */
function code(text) {
  for (let at = text.indexOf('//'); at >= 0; at = text.indexOf('//', at + 2)) {
    const before = text.slice(0, at)
    const quotes = (before.match(/['"`]/g) ?? []).length
    if (quotes % 2 === 0 && !/[:\w]$/.test(before)) return before
  }
  return text
}

/** what is wrong with a line's shortcuts, or null (the line is code, not a comment) */
export function shortcutProblem(line) {
  const text = code(line).replace(KEYMAP_NAME, '')
  if (/^\s*(?:\/\/|\*|\/\*|<!--)/.test(text)) return null
  if (WINDOWS.test(text)) return 'Windows notation: write the Mac glyphs (⌘ ⌥ ⇧ ⌃)'
  if (CMD.test(text)) return '"Cmd": write ⌘'
  for (const [run] of text.matchAll(GLYPHS)) {
    const sorted = [...run].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('')
    if (sorted !== run) return `glyphs out of order: ${run} is ${sorted}`
  }
  if (PLUS_WORD.test(text)) return '"+" after the glyphs: ⌘K for a key, ⌘-click for a mouse action'
  return null
}

/** the file's lines with block comments (/* … *\/, <!-- … -->) blanked */
function codeLines(source) {
  let open = null
  return source.split('\n').map((line) => {
    let out = ''
    let rest = line
    while (rest) {
      if (open) {
        const end = rest.indexOf(open)
        if (end < 0) return out
        rest = rest.slice(end + open.length)
        open = null
        continue
      }
      const block = /\/\*|<!--/.exec(rest)
      // a comment opener inside a string is text
      if (!block || (rest.slice(0, block.index).match(/['"`]/g) ?? []).length % 2) return out + rest
      out += rest.slice(0, block.index)
      open = block[0] === '/*' ? '*/' : '-->'
      rest = rest.slice(block.index + 2)
    }
    return out
  })
}

function allowed(file, line) {
  return ALLOWED.some(
    (rule) =>
      (typeof rule.file === 'string' ? rule.file === file : rule.file.test(file)) &&
      (!rule.line || rule.line.test(line)),
  )
}

/** the files the scan reads: UI code and English dictionaries under apps and packages */
export function scanned(file) {
  return (
    /^(?:apps|packages)\/[^/]+\/src\//.test(file) &&
    /\.(?:ts|tsx|svelte|js|mjs)$|\/en\.json$/.test(file) &&
    !SKIP.test(file) &&
    !OTHER_LANGUAGE.test(file)
  )
}

/** every line that breaks the rule, as "file:line  problem  text" */
export function scan(root, files) {
  const problems = []
  for (const file of files) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    codeLines(readFileSync(path, 'utf8')).forEach((line, i) => {
      const problem = shortcutProblem(line)
      if (problem && !allowed(file, line))
        problems.push(`${file}:${i + 1}  ${problem}\n    ${line.trim()}`)
    })
  }
  return problems
}

function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`)
  return result.stdout
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = git(['rev-parse', '--show-toplevel']).trim()
  const files = git(['ls-files', '-co', '--exclude-standard', '--', 'apps', 'packages'], root)
    .split('\n')
    .filter(scanned)
  const problems = scan(root, files)
  if (problems.length === 0) {
    console.log(`Shortcuts in Mac notation (${files.length} files).`)
    process.exit(0)
  }
  console.error(
    'Shortcuts must be written in Mac notation and shown through platformShortcuts\n' +
      '(docs/spec/quality.md, Shortcut display). Deliberate exceptions go in ALLOWED in\n' +
      'tools/check-shortcut-notation.mjs, with the reason.\n',
  )
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}
