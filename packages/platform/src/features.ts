// SPDX-License-Identifier: Apache-2.0
/**
 * Build-time feature switches (docs/spec/architecture.md, Feature switches). Each is a bare
 * identifier the web build (apps/web/vite.config.ts) and the CLI build
 * (packages/cli/build.mjs) define from the environment variable of the same name; with no
 * value (Vitest, Playwright, dev servers) the part is off. The build folds the constant, so
 * code behind `if (FEATURE_3D)` and its `import()`s drop out of an off build. A bare
 * identifier, not `import.meta.env`, so CommonJS loaders (Playwright's specs) read it too.
 */

declare const __GLADOFFICE_FEATURE_3D__: string | undefined

/** the 3D editor and every way to make or edit 3D content (docs/spec/scene3d.md, Feature switch) */
export const FEATURE_3D: boolean =
  typeof __GLADOFFICE_FEATURE_3D__ !== 'undefined' && __GLADOFFICE_FEATURE_3D__ === 'on'
