// SPDX-License-Identifier: Apache-2.0
// The logo lives in logo.ts, which the build's site pages import too (no import.meta.env there).
export { gladofficeLogo } from './logo'

/** The build's version, with its commit when built from git (docs/spec/shell.md, About). */
export const version: string = import.meta.env.GLADOFFICE_VERSION ?? ''

/**
 * The release name a version's SemVer prerelease tag gives, "Alpha" or "Beta"; none for
 * a stable version (docs/spec/architecture.md, Releases and version numbers). Release
 * names are never translated.
 */
export function releaseName(of: string): string {
  const tag = /^\d+\.\d+\.\d+-(alpha|beta)\b/.exec(of)?.[1]
  return tag ? tag[0]!.toUpperCase() + tag.slice(1) : ''
}
