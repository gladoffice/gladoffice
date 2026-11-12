// SPDX-License-Identifier: Apache-2.0
// jsdom has no top layer. Browser E2E covers native stacking and motion.
if (typeof HTMLElement !== 'undefined') {
  HTMLElement.prototype.showPopover = function () {
    this.style.display = 'block'
  }
  HTMLElement.prototype.hidePopover = function () {
    this.style.display = 'none'
  }
}
// jsdom has <dialog> but neither showModal() nor close(): opening sets `open`, closing
// clears it and fires `close`, as browsers do (no inertness or focus handling).
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
}
