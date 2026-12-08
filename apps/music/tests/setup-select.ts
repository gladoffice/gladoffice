// SPDX-License-Identifier: Apache-2.0
// The toolbar's and the panel's fields are LazySelects (docs/spec/shell.md, Selects are our
// own): every test file starts with Select loaded, as the editor has it once idle.
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'

await loadSelect()
