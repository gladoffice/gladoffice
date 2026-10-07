// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/// Imported from its own electron-utils subpath rather than the package
/// barrel: the barrel drags Electron-only modules into headless bundles, and
/// tests that mock the barrel would otherwise have to mock this helper too.
export { atomicWriteFile } from '@gladoffice/electron-utils/atomic-write'
