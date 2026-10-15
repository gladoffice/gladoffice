// SPDX-License-Identifier: Apache-2.0
// The logo lives in logo.ts, which the build's site pages import too (no import.meta.env there).
export { gladofficeLogo } from './logo'

/** The build's version, with its commit when built from git (docs/spec/shell.md, About). */
export const version: string = import.meta.env.GLADOFFICE_VERSION ?? ''
