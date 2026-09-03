import { create } from 'zustand'
import { Icon } from '../Icons'

export type ToastTone = 'warning' | 'error' | 'info'

interface ToastMessage {
  id: number
  message: string
  tone: ToastTone
}

interface ToastState {
  messages: ToastMessage[]
  add(messages: string[], tone: ToastTone): void
  dismiss(id: number): void
}

let toastSequence = 0

const useToastStore = create<ToastState>((set) => ({
  messages: [],
  add(messages, tone) {
    const additions = messages.filter(Boolean).map((message) => ({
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

export function showToasts(messages: string[], tone: ToastTone = 'warning'): void {
  useToastStore.getState().add(messages, tone)
}

export function showToast(message: string, tone: ToastTone = 'info'): void {
  showToasts([message], tone)
}

export function Toasts() {
  const messages = useToastStore((state) => state.messages)
  const dismiss = useToastStore((state) => state.dismiss)
  if (messages.length === 0) return null

  return (
    <aside className="toast-list" aria-label="Notifications">
      {messages.map((message) => (
        <div className={`toast is-${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'} key={message.id}>
          <span className="toast-mark" aria-hidden="true"><Icon name={message.tone === 'error' ? 'error' : message.tone === 'warning' ? 'warning' : 'info'} /></span>
          <span>{message.message}</span>
          <button type="button" aria-label="Dismiss notification" title="Dismiss notification" onClick={() => dismiss(message.id)}><Icon name="close" /></button>
        </div>
      ))}
    </aside>
  )
}
