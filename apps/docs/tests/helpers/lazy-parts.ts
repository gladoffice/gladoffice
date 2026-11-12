// SPDX-License-Identifier: Apache-2.0
// Docs loads its ribbon tabs, dialogs and panels on first use (editors.md, Docs, First open).
// Tests that drive the whole ribbon or editor load them up front, as the idle preload
// does in the app, so a click renders at once. `tests/ribbon-lazy-tabs.test.ts` and
// the `tests/docs-lazy-*.test.ts` files cover the loading.
import { loadDocsDialogs } from '../../src/web-svelte/docs-dialogs'
import { loadDocsPanels } from '../../src/web-svelte/docs-panels'
import { loadRibbonTabs } from '../../src/web-svelte/ribbon-tabs'

await Promise.all([loadRibbonTabs(), loadDocsDialogs(), loadDocsPanels()])
