// SPDX-License-Identifier: Apache-2.0
// Docs loads its ribbon tabs on first use (editors.md, Docs, First open). Tests that
// drive the whole ribbon or editor load them up front, as the idle preload does in the
// app, so a click renders at once. `tests/ribbon-lazy-tabs.test.ts` covers the loading.
import { loadRibbonTabs } from '../../src/web-svelte/ribbon-tabs'

await loadRibbonTabs()
