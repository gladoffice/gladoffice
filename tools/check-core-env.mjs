// SPDX-License-Identifier: Apache-2.0
// Environment-free core packages (docs/spec/architecture.md, Dependency rules): the code
// shared by the web app, the desktop app, the npm packages and the CLI runs without a
// browser and without a UI framework. For each core package this scans the non-test source
// files (its own files only, no imports followed) with the TypeScript parser and reports
//   - imports of a UI framework (svelte, react, …), of a .svelte file, of a GladOffice
//     package that is not core (apps, @gladoffice/artboard, the @gladoffice/ui root, …) and
//     relative imports that leave the package;
//   - runtime uses of browser globals (window, document, localStorage, DOMParser, …) that
//     resolve to no declaration in the file and are not guarded by `typeof X`.
// Type positions, type-only imports, property names (`x.window`) and `typeof X` are fine.
// A permitted use is listed in ALLOWED with a one-line reason.
//
// A package with UI beside an environment-free model (CORE_ENTRIES) is checked from its
// model entries instead: every file their value imports reach inside the package, followed
// statically and through import(), is scanned the same way, and a stylesheet import is
// reported too.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// required, not imported: Node's ESM loader would scan the 9 MB CommonJS file for its exports
const ts = createRequire(import.meta.url)('typescript')
const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Upstream engine packages (AGENTS.md): checked, but never edited; a use is allowed instead. */
const ENGINES = [
  'docx-engine',
  'pptx-engine',
  'pptx-render',
  'pptx-ops',
  'xlsx-gateway',
  'xlsx-wasm',
  'pdf2docx',
  'html2docx',
  'file-parse',
  'font-metrics',
  'zip-gate',
]

/** The core packages (packages/<name>): what the web app, desktop, npm packages and CLI share. */
const CORE = [
  'agent-core',
  'audio-core',
  'bridge-protocol',
  'diagram-core',
  'docs-core',
  'gladdoc',
  'gladformat',
  'gladsheet',
  'i18n',
  'markdown-docx',
  'math-latex',
  'geo',
  'model-library',
  'music-core',
  'ooxml-repair',
  'pdf-vector',
  'pipelines',
  'scene3d-core',
  'sheets-core',
  'site-content',
  'subtitles-core',
  'tools-core',
  'cloud-storage',
  ...ENGINES,
]

/**
 * Packages with a UI whose model layer is environment-free (docs/spec/architecture.md,
 * Artboard layers): the files (package-relative) where that layer starts.
 */
const CORE_ENTRIES = {
  artboard: [
    'src/model.ts',
    'src/export/video/encoder.ts',
    'src/agent/design-ops.ts',
    'src/agent/tools.ts',
    'src/agent/critic.ts',
    'src/agent/validate.ts',
    'src/layout/resolve.ts',
    'src/keep/fit.ts',
    'src/video/rows.ts',
    'src/video/data-film.ts',
  ],
}

/** Subpaths of non-core packages a core package may import: environment-free helpers. */
const ALLOWED_SUBPATHS = new Set([
  // @gladoffice/platform's helpers that need no browser (its root is the browser boundary)
  '@gladoffice/platform/op-catalog',
  // the search-in-any-language contract (libraries.md, 9): types and a setter, no globals
  '@gladoffice/platform/search-lexicon',
  // the picture Type filter's table (IMAGES.md §12): plain data and pure functions
  '@gladoffice/platform/picture-mediums.mjs',
  // picture_search's and svg_asset_search's definitions: data only, no search code
  '@gladoffice/platform/library-search-tools',
  // the libraries' colour names (IMAGES.md §12, `colours`): plain data and pure functions
  '@gladoffice/platform/picture-colours.mjs',
  '@gladoffice/platform/agent-surface',
  '@gladoffice/platform/document-edits',
  // the XML tag reader and PNG writer the xlsx gateway's package reader uses: string and byte code only
  '@gladoffice/platform/xml-tag',
  '@gladoffice/platform/png',
  '@gladoffice/platform/base64',
  '@gladoffice/platform/zip-parts',
  // a ZIP's entry names from its bytes: no globals
  '@gladoffice/platform/zip-names',
  '@gladoffice/platform/trusted-types',
  '@gladoffice/platform/timed-worker',
  '@gladoffice/platform/features',
  '@gladoffice/platform/video-categories',
  '@gladoffice/platform/text',
  '@gladoffice/platform/contrast',
  '@gladoffice/platform/chart-colors',
  '@gladoffice/platform/palette-map',
  // what the accessibility checks judge alike: string code, no globals
  '@gladoffice/platform/accessibility',
  // numbers as a Region writes them: Intl and strings, no globals
  '@gladoffice/platform/region-number',
  // the same by the viewer's Region (the Docs chart's cells): no storage or page reads as unset
  '@gladoffice/platform/typed-number',
  // reads the styles of a node it is given, no global
  '@gladoffice/platform/text-case',
  // which letters are written right to left: two patterns
  '@gladoffice/platform/text-direction',
  '@gladoffice/platform/text-order',
  '@gladoffice/platform/text-legacy',
  '@gladoffice/platform/composed-text',
  '@gladoffice/platform/escape',
  '@gladoffice/platform/cut-text',
  '@gladoffice/platform/digits',
  '@gladoffice/platform/expression',
  '@gladoffice/platform/part-path',
  '@gladoffice/platform/numbered-name',
  // the alignment of two lists of strings (gladsheet's rows, Docs' HTML anchors)
  '@gladoffice/platform/lcs',
  '@gladoffice/platform/sha256',
  // a CSS tokenizer over strings (markdown-docx refuses Mermaid sources that would load)
  '@gladoffice/platform/css-loads',
  // when the page's fonts have loaded: nothing without `document.fonts`
  '@gladoffice/platform/font-loads',
  // the Region and the dates written into documents: without storage or a page, the system's
  '@gladoffice/platform/region',
  // Word's and ZIP's clock times: Date arithmetic only
  '@gladoffice/platform/wall-time',
  // the byte comparison of the Word field guard (docs-core field-check): byte code only
  '@gladoffice/platform/same-bytes',
  // whether an error says that a chunk did not load: one pattern over its message
  '@gladoffice/platform/stale-chunk',
  '@gladoffice/platform/unzip-capped',
  // where a published website is: a type and its checks
  '@gladoffice/platform/github-place',
  '@gladoffice/platform/site-place',
  '@gladoffice/platform/site-worker',
  // an exported website file's media type: one table by extension
  '@gladoffice/platform/web-file-type',
  '@gladoffice/platform/zip-head',
  // the format a file's first bytes name, and the encrypted-Office test: byte code only
  '@gladoffice/platform/magic',
  // the .gladaudio package's limits and ZIP reader, one for every reader (gladaudio.md, Limits)
  '@gladoffice/platform/audio-package',
  // the font-embedding types and their setting comparison (docs/spec/font-embedding.md)
  '@gladoffice/platform/font-embed',
  '@gladoffice/platform/json-lines',
  // a batch recipe's steps and their options (conversions.md, 10.9): data and pure functions
  '@gladoffice/platform/recipes',
  // the name rule of a format's growing lists (docs/format/README.md)
  '@gladoffice/platform/catalog-name',
  // the one error every format reader gives for a newer major (docs/format/README.md)
  '@gladoffice/platform/newer-format',
  // the entries each package's reader reads and its folder limits: data, regular
  // expressions and pure functions over the media types (gladdoc.md, Ownership)
  '@gladoffice/platform/package-entries',
  // the React-free subpaths of @gladoffice/ui (React-free subpaths of `@gladoffice/ui`)
  '@gladoffice/ui/color',
  '@gladoffice/ui/css-colors',
  '@gladoffice/ui/font-list',
  '@gladoffice/ui/pasted-html',
  '@gladoffice/ui/safe-external-url',
  '@gladoffice/ui/scroll-into-view',
  // whether a key is an input method's: one expression, no imports and no globals
  '@gladoffice/ui/composing',
  // the letter a shortcut means: one function over the event, no globals
  '@gladoffice/ui/letter-key',
  // colour conversions and swatch data, no imports and no globals (style-never's hue families)
  '@gladoffice/ui/swatches',
  '@gladoffice/ui/shape-clip',
  '@gladoffice/ui/shape-paths',
  '@gladoffice/ui/wordart-presets',
  '@gladoffice/ui/toast-bus',
  // a typed value's unit words: strings only
  '@gladoffice/ui/units',
  // the artboard model's font fallbacks, script tables and hosted-font list, and the
  // yield helper
  '@gladoffice/fonts/fallback',
  '@gladoffice/fonts/drawn-width',
  '@gladoffice/fonts/scripts',
  '@gladoffice/fonts/hosted/manifest.json',
  '@gladoffice/fonts/hosted',
  // OpenType table lookups over bytes, no imports and no globals (a docx font's charset)
  '@gladoffice/fonts/sfnt',
  '@gladoffice/platform/yield-to-main',
  // long work in slices: MessageChannel and performance, which Node has too
  '@gladoffice/platform/slices',
  // the stored Motion setting the player reads (motion.md, 1.5); no storage reads as unset
  '@gladoffice/platform/local-pref',
  '@gladoffice/platform/motion-level',
  // Living Photo's environment-free data model (types, clean, plan); runtime, analyse and
  // brush stay out
  '@gladoffice/living-photo',
])

const FRAMEWORK = /^(?:svelte|react|react-dom|preact|vue|@tiptap\/react|@sveltejs\/)(?:\/|$)/

/** Browser globals a core package must not use unguarded. */
const BROWSER_GLOBALS = new Set([
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'caches',
  'customElements',
  'getComputedStyle',
  'matchMedia',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'alert',
  'confirm',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLCanvasElement',
  'HTMLImageElement',
  'HTMLInputElement',
  'SVGElement',
  'DocumentFragment',
  'Range',
  'DOMParser',
  'XMLSerializer',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'CanvasRenderingContext2D',
  'OffscreenCanvas',
  'Image',
  'ImageData',
  'createImageBitmap',
  'FontFace',
  'FileReader',
  'AudioContext',
  'OfflineAudioContext',
  'Worker',
])

// Node gets a standard DOM from jsdom: the CLI installs it before it loads an editor
// (packages/cli/src/dom.ts, which also stubs the frame and observer calls)
const EDITOR_DOM = 'needs a DOM: a ProseMirror editor view or its layout; jsdom in Node'
const PAGE = 'runs inside the browser page the injected BrowserDriver owns'
const WEBGL = 'draws with WebGL: needs a browser page or worker'

/**
 * Permitted uses, per package: `path` is a file or a folder (ending in /) of the package,
 * `names` the globals or import specifiers allowed there, `reason` why.
 */
const ALLOWED = {
  'docs-core': [
    {
      path: 'src/editor/',
      names: [
        'window',
        'document',
        'navigator',
        'Node',
        'Element',
        'HTMLElement',
        'DOMParser',
        'Image',
        'getComputedStyle',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
      reason: `the editor's node views and plugins: ${EDITOR_DOM}`,
    },
    {
      path: 'src/editor/math-clipboard.ts',
      names: ['sessionStorage'],
      reason: 'inside try/catch: without storage the copy stays in this frame',
    },
    {
      path: 'src/ai/doc-writer.ts',
      names: ['window', 'Element'],
      reason: `scrolls the streamed text: ${EDITOR_DOM}`,
    },
    {
      path: 'src/ai/protocol/parse-html.ts',
      names: ['Node', 'DOMParser'],
      reason: `reads HTML into the document: ${EDITOR_DOM}`,
    },
    {
      path: 'src/ai/tools/tool-helpers.ts',
      names: ['Image'],
      reason: `reads a picture's size: ${EDITOR_DOM}`,
    },
    { path: 'src/dom-range.ts', names: ['document'], reason: `probe ranges: ${EDITOR_DOM}` },
    {
      path: 'src/docx-crypto.ts',
      names: ['DOMParser', 'XMLSerializer'],
      reason: 'reads and writes the EncryptionInfo XML: needs a DOM; jsdom in Node',
    },
    {
      path: 'src/font-check.ts',
      names: ['document'],
      reason: 'inside try/catch: measures fonts on a canvas',
    },
    {
      path: 'src/line-metrics/font-availability.ts',
      names: ['document'],
      reason: `line layout: ${EDITOR_DOM}`,
    },
    {
      path: 'src/line-metrics/line-css.ts',
      names: ['getComputedStyle'],
      reason: `line layout: ${EDITOR_DOM}`,
    },
    {
      path: 'src/model3d/picture.ts',
      names: ['Element'],
      reason: `pointer targets: ${EDITOR_DOM}`,
    },
    {
      path: 'src/pagination-lines/',
      names: ['document', 'Element', 'getComputedStyle'],
      reason: `pagination: ${EDITOR_DOM}`,
    },
    {
      path: 'src/pagination-measure.ts',
      names: ['document', 'getComputedStyle'],
      reason: `pagination: ${EDITOR_DOM}`,
    },
    {
      path: 'src/pagination-sections.ts',
      names: ['HTMLElement', 'getComputedStyle'],
      reason: `pagination: ${EDITOR_DOM}`,
    },
    {
      path: 'src/pagination-vertical.ts',
      names: ['getComputedStyle'],
      reason: `pagination: ${EDITOR_DOM}`,
    },
    {
      path: 'src/phased-content.ts',
      names: ['requestAnimationFrame', 'cancelAnimationFrame'],
      reason: `waits for a painted frame, with a timer fallback: ${EDITOR_DOM}`,
    },
  ],
  'markdown-docx': [
    {
      path: 'src/diagrams.ts',
      names: ['window', 'document', 'Image'],
      reason: 'Mermaid, DOMPurify and the picture decode need a DOM; jsdom in Node',
    },
  ],
  'scene3d-core': [
    {
      path: 'src/view/scene-view.ts',
      names: [
        'document',
        'getComputedStyle',
        'matchMedia',
        'MutationObserver',
        'ResizeObserver',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
      reason: 'the live 3D view on the page (TODO: a view subpath outside the core)',
    },
    {
      path: 'src/anim/player.ts',
      names: ['requestAnimationFrame', 'cancelAnimationFrame'],
      reason:
        'animationFrames() drives a player on the page; Player itself takes the time from its caller',
    },
    {
      path: 'src/embed/live.ts',
      names: ['requestAnimationFrame', 'cancelAnimationFrame'],
      reason: `the live embed redraws on the next frame; ${WEBGL}`,
    },
    {
      path: 'src/embed/clip.ts',
      names: ['OffscreenCanvas'],
      reason: `a canvas in a worker; ${WEBGL}`,
    },
    {
      path: 'src/render/stage.ts',
      names: ['OffscreenCanvas'],
      reason: `a canvas in a worker; ${WEBGL}`,
    },
    {
      path: 'src/render/frames.ts',
      names: ['createImageBitmap'],
      reason: `video frames of the canvas; ${WEBGL}`,
    },
  ],
  html2docx: [
    {
      path: 'src/browser/',
      names: ['window', 'document', 'Node', 'getComputedStyle'],
      reason: PAGE,
    },
    {
      path: 'src/convert.ts',
      names: ['window', 'document', 'getComputedStyle'],
      reason: `page functions: ${PAGE}`,
    },
    { path: 'src/drivers/playwright.ts', names: ['window'], reason: `page functions: ${PAGE}` },
  ],
  artboard: [
    {
      path: 'src/agent/script-fonts.ts',
      names: ['../../../fonts/src/scripts.mjs'],
      reason: "the fonts' script table shared with the build tools: plain JavaScript",
    },
  ],
  platform: [
    {
      path: 'src/base64.ts',
      names: ['FileReader'],
      reason:
        "blobToDataUrl reads a Blob with the browser's FileReader (pages and workers); the byte helpers need none",
    },
  ],
  ui: [
    {
      path: 'src/pasted-html.ts',
      names: ['DOMParser', 'document'],
      reason: 'reads pasted HTML: needs a DOM; jsdom in Node',
    },
  ],
  'xlsx-wasm': [
    {
      path: 'src/default-worker.ts',
      names: ['Worker'],
      reason: 'starts the default engine worker',
    },
  ],
}

const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|svelte)$/
const SKIP_DIR = new Set([
  'node_modules',
  'dist',
  'tests',
  'test',
  '__tests__',
  'generated',
  'vendor',
])
const TEST_FILE = /\.(?:test|spec|bench)\.[^.]+$|\.d\.ts$/

/** The non-test source files under a package's src/. */
function sourceFiles(dir) {
  let names
  try {
    names = readdirSync(dir).sort()
  } catch {
    return []
  }
  return names.flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return SKIP_DIR.has(name) ? [] : sourceFiles(path)
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : []
  })
}

function isTypePosition(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return true
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return true
    if (ts.isHeritageClause(n))
      return n.token === ts.SyntaxKind.ImplementsKeyword || ts.isInterfaceDeclaration(n.parent)
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isImportEqualsDeclaration(n))
      return true
    if (ts.isStatement(n) || ts.isSourceFile(n)) return false
  }
  return false
}

const K = ts.SyntaxKind
/** Declarations whose `name` binds a value (a coarse scope: shadowing anywhere in the file counts). */
const DECLARES = new Set([
  K.VariableDeclaration,
  K.Parameter,
  K.BindingElement,
  K.FunctionDeclaration,
  K.FunctionExpression,
  K.ClassDeclaration,
  K.ClassExpression,
  K.EnumDeclaration,
  K.ModuleDeclaration,
  K.ImportClause,
  K.ImportSpecifier,
  K.NamespaceImport,
  K.ImportEqualsDeclaration,
])
/** Parents whose `name` is a property or label, never a reference to a global. */
const NAMES_A_MEMBER = new Set([
  K.PropertyAccessExpression,
  K.QualifiedName,
  K.PropertyAssignment,
  K.PropertyDeclaration,
  K.PropertySignature,
  K.MethodDeclaration,
  K.MethodSignature,
  K.GetAccessor,
  K.SetAccessor,
  K.EnumMember,
  K.JsxAttribute,
  K.ExportSpecifier,
  K.NamespaceExport,
  K.LabeledStatement,
  K.BreakStatement,
  K.ContinueStatement,
])

/** 'declares' when the identifier is the name a declaration binds, 'ref' for a value use, else null. */
function identifierRole(id) {
  const p = id.parent
  if (DECLARES.has(p.kind) && p.name === id) {
    const typeOnly =
      (p.kind === K.ImportSpecifier && (p.isTypeOnly || p.parent.parent.isTypeOnly)) ||
      (p.kind === K.ImportClause && p.isTypeOnly)
    return typeOnly ? null : 'declares'
  }
  if (NAMES_A_MEMBER.has(p.kind) && (p.name === id || p.label === id)) return null
  if (p.kind === K.BindingElement && p.propertyName === id) return null
  if (p.kind === K.ImportSpecifier && p.propertyName === id) return null
  return 'ref'
}

/**
 * What a `typeof name` comparison says when it holds: 'defined' (`typeof name !== 'undefined'`,
 * `typeof name === 'function'`), 'undefined' (`=== 'undefined'`, `!== 'function'`), else null.
 * Only a bare identifier counts: `typeof x.name` tests a property, not the global.
 */
function typeofSense(cond, name) {
  if (!ts.isBinaryExpression(cond)) return null
  const op = cond.operatorToken.kind
  const equal = op === K.EqualsEqualsEqualsToken || op === K.EqualsEqualsToken
  if (!equal && op !== K.ExclamationEqualsEqualsToken && op !== K.ExclamationEqualsToken)
    return null
  const [test, literal] = ts.isTypeOfExpression(cond.left)
    ? [cond.left, cond.right]
    : [cond.right, cond.left]
  if (!ts.isTypeOfExpression(test) || !ts.isStringLiteralLike(literal)) return null
  let operand = test.expression
  while (ts.isParenthesizedExpression(operand)) operand = operand.expression
  if (!ts.isIdentifier(operand) || operand.text !== name) return null
  return equal === (literal.text === 'undefined') ? 'undefined' : 'defined'
}

const AND = K.AmpersandAmpersandToken
const OR = K.BarBarToken

/** Does `cond` being true mean the global `name` exists? */
function definedWhenTrue(cond, name) {
  if (ts.isParenthesizedExpression(cond)) return definedWhenTrue(cond.expression, name)
  if (ts.isPrefixUnaryExpression(cond) && cond.operator === K.ExclamationToken)
    return definedWhenFalse(cond.operand, name)
  if (ts.isBinaryExpression(cond) && cond.operatorToken.kind === AND)
    return definedWhenTrue(cond.left, name) || definedWhenTrue(cond.right, name)
  if (ts.isBinaryExpression(cond) && cond.operatorToken.kind === OR)
    return definedWhenTrue(cond.left, name) && definedWhenTrue(cond.right, name)
  // 'name' in globalThis
  if (
    ts.isBinaryExpression(cond) &&
    cond.operatorToken.kind === K.InKeyword &&
    ts.isStringLiteralLike(cond.left) &&
    cond.left.text === name &&
    ts.isIdentifier(cond.right) &&
    cond.right.text === 'globalThis'
  )
    return true
  return typeofSense(cond, name) === 'defined'
}

/** Does `cond` being false mean the global `name` exists? */
function definedWhenFalse(cond, name) {
  if (ts.isParenthesizedExpression(cond)) return definedWhenFalse(cond.expression, name)
  if (ts.isPrefixUnaryExpression(cond) && cond.operator === K.ExclamationToken)
    return definedWhenTrue(cond.operand, name)
  if (ts.isBinaryExpression(cond) && cond.operatorToken.kind === OR)
    return definedWhenFalse(cond.left, name) || definedWhenFalse(cond.right, name)
  if (ts.isBinaryExpression(cond) && cond.operatorToken.kind === AND)
    return definedWhenFalse(cond.left, name) && definedWhenFalse(cond.right, name)
  return typeofSense(cond, name) === 'undefined'
}

/** Exits the block (return, throw, continue, break) */
function exits(stmt) {
  if (ts.isBlock(stmt)) return stmt.statements.length > 0 && exits(stmt.statements.at(-1))
  return (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isContinueStatement(stmt) ||
    ts.isBreakStatement(stmt)
  )
}

/**
 * Is this use guarded by a `typeof name` test that holds only where the global exists: an
 * if/else branch, a ?: branch, the right of && or ||, or after an early exit in the same block?
 */
function isGuarded(node, name) {
  let child = node
  for (let n = node.parent; n; child = n, n = n.parent) {
    if (ts.isTypeOfExpression(n)) return true
    if (ts.isIfStatement(n) || ts.isConditionalExpression(n)) {
      const cond = ts.isIfStatement(n) ? n.expression : n.condition
      const yes = ts.isIfStatement(n) ? n.thenStatement : n.whenTrue
      const no = ts.isIfStatement(n) ? n.elseStatement : n.whenFalse
      if (child === yes && definedWhenTrue(cond, name)) return true
      if (child === no && definedWhenFalse(cond, name)) return true
    }
    if (ts.isBinaryExpression(n) && child === n.right) {
      if (n.operatorToken.kind === AND && definedWhenTrue(n.left, name)) return true
      if (n.operatorToken.kind === OR && definedWhenFalse(n.left, name)) return true
    }
    if (ts.isBlock(n) || ts.isSourceFile(n) || ts.isCaseClause(n) || ts.isDefaultClause(n)) {
      for (const s of n.statements) {
        if (s === child) break
        if (ts.isIfStatement(s) && exits(s.thenStatement) && definedWhenFalse(s.expression, name))
          return true
      }
    }
  }
  return false
}

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
}

/**
 * The findings of one source file: `{ line, kind: 'import' | 'global', name }`.
 * `isCoreImport(specifier)` says whether a bare @gladoffice/… specifier is allowed;
 * `leavesPackage(specifier)` whether a relative one leaves the package.
 */
export function scanSource(
  code,
  fileName,
  { isCoreImport = () => false, leavesPackage = () => false, onImport } = {},
) {
  const kind = /\.[cm]?jsx?$/.test(fileName)
    ? ts.ScriptKind.JS
    : fileName.endsWith('x')
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS
  // no JSDoc and no parent pointers from the parser (half the time); visit sets the parents
  const sf = ts.createSourceFile(
    fileName,
    code,
    { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone },
    false,
    kind,
  )
  const found = []
  const declared = new Set()
  const uses = []
  const specifier = (spec, node) => {
    onImport?.(spec)
    const bad =
      FRAMEWORK.test(spec) ||
      /\.svelte(?:\.[jt]s)?$/.test(spec) ||
      (onImport !== undefined && /\.css(?:\?.*)?$/.test(spec)) ||
      (spec.startsWith('@gladoffice/') && !isCoreImport(spec)) ||
      (spec.startsWith('.') && leavesPackage(spec))
    if (bad) found.push({ line: lineOf(sf, node), kind: 'import', name: spec })
  }
  const visit = (n, parent) => {
    n.parent = parent
    switch (n.kind) {
      case K.ImportDeclaration:
      case K.ExportDeclaration: {
        const typeOnly = n.kind === K.ImportDeclaration ? n.importClause?.isTypeOnly : n.isTypeOnly
        if (!typeOnly && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier))
          specifier(n.moduleSpecifier.text, n)
        break
      }
      case K.CallExpression:
        if (
          (n.expression.kind === K.ImportKeyword ||
            (ts.isIdentifier(n.expression) && n.expression.text === 'require')) &&
          n.arguments[0] &&
          ts.isStringLiteralLike(n.arguments[0])
        )
          specifier(n.arguments[0].text, n)
        break
      case K.ImportType:
        return
      case K.Identifier:
        if (BROWSER_GLOBALS.has(n.text)) {
          const role = identifierRole(n)
          if (role === 'declares') declared.add(n.text)
          else if (role === 'ref') uses.push([n.text, n])
        }
        return
      case K.PropertyAccessExpression:
        // globalThis.document, self.window: the same global by another path
        if (
          ts.isIdentifier(n.expression) &&
          (n.expression.text === 'globalThis' || n.expression.text === 'self') &&
          BROWSER_GLOBALS.has(n.name.text) &&
          !n.questionDotToken &&
          !(ts.isPropertyAccessExpression(n.parent) && n.parent.questionDotToken)
        )
          uses.push([n.name.text, n])
        break
    }
    ts.forEachChild(n, (child) => visit(child, n))
  }
  visit(sf, undefined)
  for (const [name, node] of uses) {
    if (declared.has(name) || isTypePosition(node) || isGuarded(node, name)) continue
    found.push({ line: lineOf(sf, node), kind: 'global', name })
  }
  return found.sort((x, y) => x.line - y.line)
}

/** The source file an import names (a TypeScript import leaves out the extension). */
function resolveSource(path) {
  for (const candidate of [path, `${path}.ts`, `${path}/index.ts`]) {
    try {
      if (statSync(candidate).isFile()) return SOURCE.test(candidate) ? candidate : undefined
    } catch {
      // not this one
    }
  }
  return undefined
}

const COMMENT_LINE = /^[ \t]*(?:\/\/|\/?\*).*$/gm

/** Module specifiers by text, a superset of the parsed ones (comments included). */
const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"`]([^'"`\n]+)['"`]/g

/**
 * Every finding in the core packages that ALLOWED does not permit, as `pkg/file:line kind name`,
 * and the allow-list entries nothing needs any more (`stale`).
 */
export function checkCore({
  root = repo,
  core = CORE,
  allowed = ALLOWED,
  subpaths = ALLOWED_SUBPATHS,
  entries = CORE_ENTRIES,
} = {}) {
  const packages = join(root, 'packages')
  const coreSet = new Set(core)
  const isCoreImport = (spec) =>
    coreSet.has(/^@gladoffice\/([^/]+)/.exec(spec)?.[1]) || subpaths.has(spec)
  // a global's name, bare or as globalThis.name, self.name, window.name
  const globalWord = new RegExp(
    `(?:(?<![.\\w$])|(?<=(?<![.\\w$])(?:globalThis|self|window)\\.))(?:${[...BROWSER_GLOBALS].join('|')})\\b`,
  )
  const problems = []
  const used = new Map()
  const scanned = new Set()

  function checkFile(pkg, file, onImport) {
    scanned.add(pkg)
    const dir = join(packages, pkg)
    const rel = relative(dir, file).split(sep).join('/')
    if (file.endsWith('.svelte')) {
      problems.push(`packages/${pkg}/${rel} svelte component`)
      return
    }
    // a relative import may reach another core package (the engines import each other so)
    const leavesPackage = (spec) => {
      const to = relative(packages, resolve(file, '..', spec)).split(sep)
      return to[0] === '..' || (to[0] !== pkg && !coreSet.has(to[0]))
    }
    const badSpecifier = (spec) =>
      FRAMEWORK.test(spec) ||
      /\.svelte(?:\.[jt]s)?$/.test(spec) ||
      (spec.startsWith('@gladoffice/') && !isCoreImport(spec)) ||
      (spec.startsWith('.') && leavesPackage(spec))
    const code = readFileSync(file, 'utf8')
    // parse only what can hold a finding: a browser global's name on a line that is not a
    // comment (prettier never starts a code line with `*` or `//`), or a suspect specifier
    // (always for a file whose imports are followed)
    if (
      !onImport &&
      !globalWord.test(code.replace(COMMENT_LINE, '')) &&
      ![...code.matchAll(SPECIFIER)].some((m) => badSpecifier(m[1]))
    )
      return
    for (const f of scanSource(code, file, { isCoreImport, leavesPackage, onImport })) {
      const allow = (allowed[pkg] ?? []).find(
        (a) =>
          (a.path.endsWith('/') ? rel.startsWith(a.path) : rel === a.path) &&
          a.names.includes(f.name),
      )
      if (allow) used.set(allow, (used.get(allow) ?? new Set()).add(f.name))
      else problems.push(`packages/${pkg}/${rel}:${f.line} ${f.kind} ${f.name}`)
    }
  }

  for (const pkg of core)
    for (const file of sourceFiles(join(packages, pkg, 'src'))) checkFile(pkg, file)
  // a model layer: what its entries reach inside the package, followed import by import
  for (const [pkg, files] of Object.entries(entries)) {
    const dir = join(packages, pkg)
    if (!existsSync(dir)) continue
    const missing = files.filter((f) => !existsSync(join(dir, f)))
    for (const f of missing) problems.push(`packages/${pkg}/${f} model entry is missing`)
    const queue = files.filter((f) => !missing.includes(f)).map((f) => join(dir, f))
    const seen = new Set(queue)
    while (queue.length) {
      const file = queue.shift()
      checkFile(pkg, file, (spec) => {
        if (!spec.startsWith('.')) return
        const next = resolveSource(resolve(file, '..', spec.replace(/[?#].*$/, '')))
        if (next && next.startsWith(dir + sep) && !seen.has(next)) {
          seen.add(next)
          queue.push(next)
        }
      })
    }
  }
  // the module behind each allowed subpath (or root) of a non-core package is checked too,
  // with the package's own files it imports
  for (const spec of subpaths) {
    const [, pkg, sub] = /^@gladoffice\/([^/]+)(?:\/(.+))?$/.exec(spec) ?? []
    const key = sub ? `./${sub}` : '.'
    const { exports } = JSON.parse(readFileSync(join(packages, pkg, 'package.json'), 'utf8'))
    if (typeof exports?.[key] !== 'string') {
      problems.push(`${spec} is not exported`)
      continue
    }
    const dir = join(packages, pkg)
    const queue = [join(dir, exports[key])]
    const seen = new Set(queue)
    while (queue.length) {
      const file = queue.shift()
      checkFile(pkg, file, (next) => {
        if (!next.startsWith('.')) return
        const found = resolveSource(resolve(file, '..', next.replace(/[?#].*$/, '')))
        if (found && found.startsWith(dir + sep) && !seen.has(found)) {
          seen.add(found)
          queue.push(found)
        }
      })
    }
  }
  const stale = [...scanned].flatMap((pkg) =>
    (allowed[pkg] ?? [])
      .map((a) => [a, a.names.filter((name) => !used.get(a)?.has(name))])
      .filter(([, unused]) => unused.length)
      .map(([a, unused]) => `packages/${pkg}/${a.path} (${unused.join(', ')})`),
  )
  return { problems, stale }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { problems, stale } = checkCore()
  for (const p of problems) console.error(p)
  for (const s of stale) console.error(`allowed but not used: ${s}`)
  if (problems.length || stale.length) {
    console.error(
      `\n${problems.length} browser or UI dependencies in core packages (docs/spec/architecture.md, Environment-free core packages).`,
    )
    process.exit(1)
  }
  console.log(
    `check-core-env: ${CORE.length} core packages and the model layer of ${Object.keys(CORE_ENTRIES).join(', ')} are free of browser and UI dependencies.`,
  )
}
