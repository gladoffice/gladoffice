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

export interface UiState {
  passwordPrompt: PasswordPrompt | null;
  unsavedPrompt: UnsavedPrompt | null;
  errorDialog: { title: string; message: string } | null;
  aboutOpen: boolean;
  toasts: Toast[];
  busy: string | null;

  setPasswordPrompt(p: PasswordPrompt | null): void;
  /** Ask what to do with unsaved changes; resolves with the user's choice. */
  askUnsaved(name: string): Promise<UnsavedChoice>;
  showError(title: string, message: string): void;
  clearError(): void;
  setAboutOpen(open: boolean): void;
  toast(kind: Toast['kind'], message: string): void;
  dismissToast(id: number): void;
  setBusy(label: string | null): void;
}

let toastId = 0;

export const useUiStore = create<UiState>((set, get) => ({
  passwordPrompt: null,
  unsavedPrompt: null,
  errorDialog: null,
  aboutOpen: false,
  toasts: [],
  busy: null,

  setPasswordPrompt(passwordPrompt) {
    set({ passwordPrompt });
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
    set({ busy });
  },
}));
