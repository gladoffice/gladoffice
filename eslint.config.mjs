// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Exclude reproducible third-party WASM glue and generated
// measurement/smoke output and nested worktrees, not authored source.
// Repo-wide lint config (lint only — no formatter, so no whole-repo format diff).
// Rules are tuned so the current codebase passes cleanly; tighten incrementally.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import svelte from 'eslint-plugin-svelte'

export default tseslint.config(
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
      // the Knowledge site's output (docs/spec/knowledge-site.md)
      'dist-knowledge/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'scripts/drivers/**',
      'apps/*/build/**',
      'packages/*/src/vendor/**',
      // Browser-side extractor fragments are function-body slices (top-level
      // return), not modules; they are injected as raw text.
      'packages/html2docx/src/browser/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
  },
  {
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
    },
  },
  {
    // tsc already checks undefined identifiers with full type info; eslint's
    // no-undef false-positives on TS-only constructs.
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
    },
  },
  {
    // html2docx's generation layer is ported JS under @ts-nocheck until it is
    // typed file by file (packages/html2docx/README.md).
    files: ['packages/html2docx/src/generate.ts', 'packages/html2docx/src/generate/**/*.ts'],
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
    },
  },
  {
    // The Docs core is shared by the React island, the Svelte UI and the CLI:
    // no UI framework, no app code, and only the React-free @gladoffice/ui subpaths.
    files: ['packages/docs-core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@gladoffice/ui',
              message: 'The package root exports React components; import a React-free subpath.',
            },
          ],
          patterns: [
            {
              group: ['react', 'react/*', 'react-dom', 'react-dom/*', '@tiptap/react', 'svelte'],
              message: '@gladoffice/docs-core stays framework-free.',
            },
            { group: ['**/apps/**'], message: '@gladoffice/docs-core never imports app code.' },
          ],
        },
      ],
    },
  },
  {
    // The PDF engine initialises state it then sets on every path
    // (`let ok = false; try { …; ok = true }`); it was linted with oxlint,
    // which has no such rule.
    files: ['apps/pdf/src/**/*.ts'],
    rules: {
      'no-useless-assignment': 'off',
    },
  },
  {
    // Classic hooks rules only; the React-Compiler rule set (refs, purity,
    // immutability, …) is not adopted yet.
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  // Svelte components (the artboard editor and its gallery), parsed with TypeScript
  ...svelte.configs['flat/recommended'].map((config) => ({
    ...config,
    files: [
      'packages/artboard/**/*.svelte',
      'packages/ui/**/*.svelte',
      'packages/fonts/**/*.svelte',
      'apps/sheets/**/*.svelte',
      'apps/docs/**/*.svelte',
      'apps/pdf/**/*.svelte',
      'packages/ai-web/**/*.svelte',
    ],
  })),
  {
    files: [
      'packages/artboard/**/*.svelte',
      'packages/ui/**/*.svelte',
      'packages/fonts/**/*.svelte',
      'apps/sheets/**/*.svelte',
      'apps/docs/**/*.svelte',
      'apps/pdf/**/*.svelte',
      'packages/ai-web/**/*.svelte',
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'] },
    },
    rules: {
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
  {
    // Svelte 5 runes are compiler globals in .svelte.ts modules
    files: ['**/*.svelte.ts'],
    languageOptions: {
      globals: {
        $state: 'readonly',
        $derived: 'readonly',
        $effect: 'readonly',
        $props: 'readonly',
      },
    },
  },
  {
    // Plain JS build/tool scripts run in Node without type info.
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // template tools, the deploy smoke test, the style site's share cards and the 3D fidelity
    // run drive a browser page: callbacks run there
    files: [
      'packages/templates/tools/**/*.mjs',
      'tools/smoke-deploy.mjs',
      'apps/styles-site/scripts/share.mjs',
      'tools/hyperframes-fidelity/run.mjs',
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // the style site's page scripts (`*.client.js`, inlined or served to the browser)
    files: ['apps/styles-site/src/**/*.client.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // the conversion map runs in the page: the Knowledge site inlines it, the app imports it
    files: ['packages/ui/src/convert-map-core.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // the office-format converter's frame and LibreOffice worker scripts run in a browser
    files: ['tools/lo-wasm/runtime/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
  },
)
