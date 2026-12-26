// SPDX-License-Identifier: Apache-2.0
// What OK does in the dialogs named at `loadDialogActions` (chrome/types.ts). It is fetched before
// such a dialog shows, so that OK acts at once, on the sheet and the selection of that moment.
export { handleApplyAdvancedFilter } from './advanced-filter-action'
export { consolidateDefaultReference, handleCreateConsolidate } from './consolidate-action'
export { handleCreatePivot, handleEditPivotApply } from './pivot-dialog-actions'
