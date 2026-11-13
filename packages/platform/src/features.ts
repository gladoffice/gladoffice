// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Build-time feature switches (docs/spec/architecture.md, Feature switches). Each is read
 * from a value the web build (apps/web/vite.config.ts) and the CLI build
 * (packages/cli/build.mjs) define from the environment variable of the same name; with no
 * value (Vitest, dev servers) the part is off. The build folds the constant, so code behind
 * `if (FEATURE_3D)` and its `import()`s drop out of an off build.
 */

/** the 3D editor and every way to make or edit 3D content (docs/spec/scene3d.md, Feature switch) */
export const FEATURE_3D: boolean = import.meta.env.GLADOFFICE_FEATURE_3D === 'on'
