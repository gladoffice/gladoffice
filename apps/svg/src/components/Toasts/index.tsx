import { create } from 'zustand'
import { t, translateMessage } from '../../i18n'
import type { TranslationMessage } from '../../i18n'
import { Icon } from '../Icons'

export type ToastTone = 'warning' | 'error' | 'info'

interface ToastMessage {
  id: number
  message: string | TranslationMessage
  tone: ToastTone
}

interface ToastState {
  messages: ToastMessage[]
  add(messages: Array<string | TranslationMessage>, tone: ToastTone): void
  dismiss(id: number): void
}

let toastSequence = 0

const useToastStore = create<ToastState>((set) => ({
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

export function Toasts() {
  const messages = useToastStore((state) => state.messages)
  const dismiss = useToastStore((state) => state.dismiss)
  if (messages.length === 0) return null

  return (
    <aside className="toast-list" aria-label={t('toast.notifications')}>
      {messages.map((message) => (
        <div className={`toast is-${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'} key={message.id}>
          <span className="toast-mark" aria-hidden="true"><Icon name={message.tone === 'error' ? 'error' : message.tone === 'warning' ? 'warning' : 'info'} /></span>
          <span>{typeof message.message === 'string' ? message.message : translateMessage(message.message)}</span>
          <button type="button" aria-label={t('toast.dismiss')} title={t('toast.dismiss')} onClick={() => dismiss(message.id)}><Icon name="close" /></button>
        </div>
      ))}
    </aside>
  )
}
