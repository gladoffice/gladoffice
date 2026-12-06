// SPDX-License-Identifier: Apache-2.0
// The toolbar's and the panel's fields are LazySelects (MIGRATION-native-controls.md, Fields of
// an opening): every test file starts with Select loaded, as the editor has it once idle.
import { loadSelect } from '@gladoffice/ui/svelte/LazySelect.svelte'

await loadSelect()
