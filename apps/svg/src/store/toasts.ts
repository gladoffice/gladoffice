import { createStore } from 'zustand/vanilla'
import type { TranslationMessage } from '../i18n'

/**
 * Transient notifications. The state lives here so any layer can raise a toast
 * without importing a component; `components/Toasts` only renders it.
 */

export type ToastTone = 'warning' | 'error' | 'info'

export interface ToastMessage {
  id: number
  message: string | TranslationMessage
  tone: ToastTone
}

export interface ToastState {
  messages: ToastMessage[]
  add(messages: Array<string | TranslationMessage>, tone: ToastTone): void
  dismiss(id: number): void
}

let toastSequence = 0

export const useToastStore = createStore<ToastState>((set) => ({
  messages: [],
  add(messages, tone) {
    const additions = messages.filter((message) => typeof message !== 'string' || Boolean(message)).map((message) => ({
      id: ++toastSequence,
      message,
      tone,
    }))
    if (additions.length === 0) return
    set((state) => ({ messages: [...state.messages, ...additions] }))
  },
  dismiss(id) {
    set((state) => ({ messages: state.messages.filter((message) => message.id !== id) }))
  },
}))

export function showToasts(messages: Array<string | TranslationMessage>, tone: ToastTone = 'warning'): void {
  useToastStore.getState().add(messages, tone)
}

export function showToast(message: string | TranslationMessage, tone: ToastTone = 'info'): void {
  showToasts([message], tone)
}
