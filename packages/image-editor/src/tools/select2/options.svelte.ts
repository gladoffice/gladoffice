// SPDX-License-Identifier: Apache-2.0
// Quick selection's options (docs/spec/image-editor.md, More selection tools), reactive for its bar.
export class QuickSelectOptions {
  /** grow over the visible picture instead of the active layer */
  allLayers = $state(false)
}
