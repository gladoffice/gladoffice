// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Exclude reproducible third-party WASM glue and generated
// measurement/smoke output and nested worktrees, not authored source.
// The Svelte half of `bun run lint` (docs/spec/quality.md, Type checking and lint): ESLint with
// eslint-plugin-svelte reads every `.svelte` file, matched by pattern, never by folder. The
// TypeScript and JavaScript half is Oxlint's (.oxlintrc.json), so the ignore list below must
// stay the same as that file's (tools/tests/lint-config.test.mjs).
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import svelte from 'eslint-plugin-svelte'

const files = ['**/*.svelte']
// the shared configs, narrowed to `.svelte` files; the typescript-eslint entries that carry
// their own `files` only switch rules for .ts files, which Oxlint reads
const forSvelte = (configs) =>
  configs
    .filter((config) => config.files === undefined || config.name?.startsWith('svelte'))
    .map((config) => ({ ...config, files }))

export default [
  {
    ignores: [
      '.claude/worktrees/**',
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.build/**',
      '**/release/**',
      '**/target/**',
      'packages/xlsx-wasm/generated/**',
      // the exported pages' light field runtime, bundled by tools/build-lightfield-runtime.mjs
      'packages/artboard/src/lightfield/runtime.gen.js',
      // and their code runtime, bundled by tools/build-code-site-runtime.mjs
      'packages/artboard/src/code/site.gen.js',
      'packages/xlsx-wasm/profiles/**',
      'packages/xlsx-wasm/results/**',
      'packages/xlsx-wasm/.tools/**',
      '**/coverage/**',
      // the style site's generated types, renders and output (docs/spec/styles-site.md)
      'apps/styles-site/.astro/**',
      'apps/styles-site/.cache/**',
      'dist-styles/**',
      'dist-styles-thumb/**',
      'dist-styles-preview/**',
      // the Help site's and the developer docs' output (docs/spec/help-site.md, docs-site.md)
      'dist-help/**',
      'dist-docs/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'scripts/drivers/**',
      'apps/*/build/**',
      'packages/*/src/vendor/**',
      // Browser-side extractor fragments are function-body slices (top-level
      // return), not modules; they are injected as raw text.
      'packages/html2docx/src/browser/**',
      // ESLint reads `.svelte` files only; its default is every .js, .mjs and .cjs file too
      '**/*.{js,mjs,cjs}',
    ],
  },
  ...forSvelte([
    js.configs.recommended,
    ...tseslint.configs.recommended,
    ...svelte.configs['flat/recommended'],
  ]),
  {
    files,
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        tsconfigRootDir: import.meta.dirname,
        parser: tseslint.parser,
        extraFileExtensions: ['.svelte'],
      },
    },
    rules: {
      // The codebase interoperates with untyped vendor APIs (Univer, pptxgenjs,
      // Electron IPC payloads); `any` at those boundaries is deliberate.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      // Empty catch = deliberate fail-open; other empty blocks still flagged.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // the scripts are TypeScript: svelte-check and tsc know every identifier, and this rule
      // takes DOM type names (BlobPart, EventListener) for undefined variables
      'no-undef': 'off',
      // the editor's lists are keyed where identity matters; static lists render once
      'svelte/require-each-key': 'off',
      // {@html} only injects the presenter's own animation keyframes (artboard-* names)
      'svelte/no-at-html-tags': 'off',
      // module-level caches and local scratch sets are not reactive state
      'svelte/prefer-svelte-reactivity': 'off',
      // explicit {#snippet children()} blocks are kept where they name the slot
      'svelte/no-useless-children-snippet': 'off',
    },
  },
]
