// SPDX-License-Identifier: Apache-2.0
// Docs loads its ribbon tabs and dialogs on first use (editors.md, Docs, First open).
// Tests that drive the whole ribbon or editor load them up front, as the idle preload
// does in the app, so a click renders at once. `tests/ribbon-lazy-tabs.test.ts` and
// `tests/docs-lazy-dialogs.test.ts` cover the loading.
import { loadDocsDialogs } from '../../src/web-svelte/docs-dialogs'
import { loadRibbonTabs } from '../../src/web-svelte/ribbon-tabs'

await Promise.all([loadRibbonTabs(), loadDocsDialogs()])
