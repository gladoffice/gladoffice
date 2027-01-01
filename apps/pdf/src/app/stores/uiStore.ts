// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createStore } from '@/app/stores/store.svelte';
import type { OpenedFile } from '@/platform/types';

interface PasswordPrompt {
  file: OpenedFile;
  wrong: boolean;
}

export type DialogKind =
  | 'trust'
  | 'bates'
  | 'compare'
  | 'measure'
  | 'batch'
  | 'imageTools'
  | 'pageSize'
  | 'nup'
  | 'splitGrid'
  | 'addFiles'
  | 'deletePages'
  | 'extractPages'
  | 'replacePages'
  | 'crop'
  | 'split'
  | 'compress'
  | 'headerFooter'
  | 'pageNumbers'
  | 'watermark'
  | 'background'
  | 'link'
  | 'properties'
  | 'quickSign'
  | 'protect'
  | 'removeSecurity'
  | 'removeMetadata'
  | 'hiddenData'
  | 'sign'
  | 'createId'
  | 'applyRedactions'
  | 'toImages'
  | 'ocr'
  | 'extractText'
  | 'extractImages'
  | 'translate'
  | 'print';

export interface DialogRequest {
  kind: DialogKind;
  /** Free-form payload (e.g. the rectangle drawn by the link tool). */
  payload?: Record<string, unknown>;
}

interface UiState {
  passwordPrompt: PasswordPrompt | null;
  dialog: DialogRequest | null;
  /** `mistake`: what the user entered cannot be taken; nothing to report */
  errorDialog: { title: string; message: string; mistake?: boolean } | null;
  busy: string | null;
  /** The editor takes no input until `busy` ends (docs/spec/editors/pdf.md, One after the other). */
  inert: boolean;
  /** An operation or undo waits for its turn: the overlay shows, also over `typing`. */
  waiting: boolean;
  /** Progress line shown under the busy spinner (e.g. "OCR page 2 of 5"). */
  busyDetail: string | null;
  busyCancel: (() => void) | null;

  setPasswordPrompt(p: PasswordPrompt | null): void;
  openDialog(kind: DialogKind, payload?: Record<string, unknown>): void;
  closeDialog(): void;
  showError(title: string, message: string, mistake?: boolean): void;
  clearError(): void;
  setBusy(label: string | null, inert?: boolean): void;
  setBusyDetail(detail: string | null): void;
  setBusyCancel(cancel: (() => void) | null): void;
}

export const uiStore = createStore<UiState>((set) => ({
  passwordPrompt: null,
  dialog: null,
  errorDialog: null,
  busy: null,
  inert: false,
  waiting: false,
  busyDetail: null,
  busyCancel: null,

  setPasswordPrompt(passwordPrompt) {
    set({ passwordPrompt });
  },
  openDialog(kind, payload) {
    set({ dialog: { kind, ...(payload ? { payload } : {}) } });
  },
  closeDialog() {
    set({ dialog: null });
  },
  showError(title, message, mistake = false) {
    set({ errorDialog: { title, message, ...(mistake ? { mistake } : {}) } });
  },
  clearError() {
    set({ errorDialog: null });
  },
  setBusy(busy, inert = false) {
    set(busy ? { busy, inert } : { busy, inert, busyDetail: null, busyCancel: null });
  },
  setBusyDetail(busyDetail) {
    set({ busyDetail });
  },
  setBusyCancel(busyCancel) {
    set({ busyCancel });
  },
}));
