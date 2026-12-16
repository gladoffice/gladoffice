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
  | 'sign'
  | 'createId'
  | 'applyRedactions'
  | 'toImages'
  | 'ocr'
  | 'extractText'
  | 'extractImages'
  | 'print';

export interface DialogRequest {
  kind: DialogKind;
  /** Free-form payload (e.g. the rectangle drawn by the link tool). */
  payload?: Record<string, unknown>;
}

interface UiState {
  passwordPrompt: PasswordPrompt | null;
  dialog: DialogRequest | null;
  errorDialog: { title: string; message: string } | null;
  busy: string | null;
  /** Progress line shown under the busy spinner (e.g. "OCR page 2 of 5"). */
  busyDetail: string | null;
  busyCancel: (() => void) | null;

  setPasswordPrompt(p: PasswordPrompt | null): void;
  openDialog(kind: DialogKind, payload?: Record<string, unknown>): void;
  closeDialog(): void;
  showError(title: string, message: string): void;
  clearError(): void;
  setBusy(label: string | null): void;
  setBusyDetail(detail: string | null): void;
  setBusyCancel(cancel: (() => void) | null): void;
}

export const uiStore = createStore<UiState>((set) => ({
  passwordPrompt: null,
  dialog: null,
  errorDialog: null,
  busy: null,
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
  showError(title, message) {
    set({ errorDialog: { title, message } });
  },
  clearError() {
    set({ errorDialog: null });
  },
  setBusy(busy) {
    set(busy ? { busy } : { busy, busyDetail: null, busyCancel: null });
  },
  setBusyDetail(busyDetail) {
    set({ busyDetail });
  },
  setBusyCancel(busyCancel) {
    set({ busyCancel });
  },
}));
