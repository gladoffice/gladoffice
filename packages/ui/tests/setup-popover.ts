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
// Like browsers, an Escape keydown that nobody cancelled is a close request for the
// topmost modal dialog: it gets `cancel`, and closes unless that is cancelled too.
// (A key dispatched at window itself never reaches an element, so it is left alone.)
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  const modals: HTMLDialogElement[] = []
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
    modals.push(this)
  }
  HTMLDialogElement.prototype.close = function () {
    modals.splice(modals.indexOf(this) >>> 0, 1)
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  const dispatch = EventTarget.prototype.dispatchEvent
  EventTarget.prototype.dispatchEvent = function (event: Event) {
    const result = dispatch.call(this, event)
    const key = event as KeyboardEvent
    if (event.type === 'keydown' && key.key === 'Escape' && !key.isComposing && result) {
      const top = modals.filter((dialog) => dialog.open && dialog.isConnected).at(-1)
      if (top && this !== window && dispatch.call(top, new Event('cancel', { cancelable: true })))
        top.close()
    }
    return result
  }
}
