// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/// Re-exported from its own electron-utils subpath on purpose: the CLI bundles
/// this module (packages/cli/src/formats/xlsx.ts), and the package barrel pulls
/// in renderer/main-only modules that import 'electron' at top level, which a
/// plain Node process cannot resolve.
export { atomicWriteFile } from '@gladoffice/electron-utils/atomic-write'
