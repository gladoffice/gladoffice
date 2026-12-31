// SPDX-License-Identifier: Apache-2.0
// Tabs, files, saving, recovery and the session: everything the shell does with
// documents. Components only render this state and call these functions. The parts
// live in ./workspace/, in the order the code ran in when it was one file (the startup part
// at the end of state.svelte.ts).
export {
  Tab,
  workspace,
  recent,
  ai,
  findTab,
  activeTab,
  hasUnsavedWork,
  moveTab,
  panelOrder,
  broadcast,
  activate,
} from './workspace/state.svelte'
export {
  serialize,
  autosave,
  exportFromEditor,
  requestSave,
  saveEnded,
  saveTab,
  saveAsReopens,
  captureTab,
  markTabSaved,
  captureRev,
  took,
  localVersionsSettled,
} from './workspace/save'
export { replacedFontsOf } from './workspace/fonts'
export { currentTabFormat } from './workspace/tab-format'
export {
  closeTab,
  reopenIn,
  fileMenuState,
  fileMenuNew,
  beginRename,
  renameTab,
  duplicateTab,
  closeOtherTabs,
  closeTabsToTheRight,
  closeAllTabs,
  retryTab,
  createTab,
  createTemplateTab,
  downloadCaption,
} from './workspace/tabs'
export { type EditorModule, controlPlayback, mountInPage } from './workspace/editor'
export {
  openFile,
  openFiles,
  openFilesIn,
  openRecent,
  openFromSystem,
  acceptDroppedFiles,
  acceptDroppedFolders,
} from './workspace/open'
export {
  refreshRecent,
  clearRecent,
  toggleStar,
  forgetRecent,
  setRecentSort,
} from './workspace/recent'
export {
  readyToReload,
  refusedElsewhere,
  reloadRisksWork,
  confirmReload,
  startWorkspace,
  restoreSession,
} from './workspace/state.svelte'
