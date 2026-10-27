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
