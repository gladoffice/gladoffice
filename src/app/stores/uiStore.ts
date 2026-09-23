import { create } from 'zustand';
import type { OpenedFile } from '@/platform/types';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export interface PasswordPrompt {
  file: OpenedFile;
  wrong: boolean;
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface UnsavedPrompt {
  name: string;
  resolve: (choice: UnsavedChoice) => void;
}

export type DialogKind =
  | 'trust'
  | 'bates'
  | 'compare'
  | 'measure'
  | 'batch'
  | 'html'
  | 'pdfa'
  | 'scanner'
  | 'insertPages'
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
  | 'combine'
  | 'quickSign'
  | 'protect'
  | 'removeSecurity'
  | 'sign'
  | 'createId'
  | 'applyRedactions'
  | 'toImages'
  | 'ocr'
  | 'extractText'
  | 'print';

export interface DialogRequest {
  kind: DialogKind;
  /** Free-form payload (e.g. the rectangle drawn by the link tool). */
  payload?: Record<string, unknown>;
}

export interface UiState {
  passwordPrompt: PasswordPrompt | null;
  dialog: DialogRequest | null;
  unsavedPrompt: UnsavedPrompt | null;
  errorDialog: { title: string; message: string } | null;
  aboutOpen: boolean;
  toasts: Toast[];
  busy: string | null;
  /** Progress line shown under the busy spinner (e.g. "OCR page 2 of 5"). */
  busyDetail: string | null;
  busyCancel: (() => void) | null;

  setPasswordPrompt(p: PasswordPrompt | null): void;
  openDialog(kind: DialogKind, payload?: Record<string, unknown>): void;
  closeDialog(): void;
  /** Ask what to do with unsaved changes; resolves with the user's choice. */
  askUnsaved(name: string): Promise<UnsavedChoice>;
  showError(title: string, message: string): void;
  clearError(): void;
  setAboutOpen(open: boolean): void;
  toast(kind: Toast['kind'], message: string): void;
  dismissToast(id: number): void;
  setBusy(label: string | null): void;
  setBusyDetail(detail: string | null): void;
  setBusyCancel(cancel: (() => void) | null): void;
}

let toastId = 0;

export const useUiStore = create<UiState>((set, get) => ({
  passwordPrompt: null,
  dialog: null,
  unsavedPrompt: null,
  errorDialog: null,
  aboutOpen: false,
  toasts: [],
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
  askUnsaved(name) {
    return new Promise<UnsavedChoice>((resolve) => {
      set({
        unsavedPrompt: {
          name,
          resolve: (choice) => {
            set({ unsavedPrompt: null });
            resolve(choice);
          },
        },
      });
    });
  },
  showError(title, message) {
    set({ errorDialog: { title, message } });
  },
  clearError() {
    set({ errorDialog: null });
  },
  setAboutOpen(aboutOpen) {
    set({ aboutOpen });
  },
  toast(kind, message) {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, kind, message }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 8000 : 4000);
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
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
