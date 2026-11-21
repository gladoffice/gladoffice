// SPDX-License-Identifier: Apache-2.0
import '@testing-library/jest-dom/vitest';
import { initI18n } from '@/app/i18n.svelte';

if (!HTMLElement.prototype.showPopover)
  HTMLElement.prototype.showPopover = function () {
    this.style.display = 'block';
  };
if (!HTMLElement.prototype.hidePopover)
  HTMLElement.prototype.hidePopover = function () {
    this.style.display = 'none';
  };
if (!HTMLDialogElement.prototype.showModal)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
if (!HTMLDialogElement.prototype.close)
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };

// step summaries and other strings outside components read the interface language
await initI18n();
