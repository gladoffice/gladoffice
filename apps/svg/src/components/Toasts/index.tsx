import { t, translateMessage } from '../../i18n'
import { useToastStore } from '../../store/toasts'
import { Icon } from '../Icons'

// The toast state lives in `store/toasts`; these re-exports keep the existing
// `components/Toasts` import site for everything that raises a toast.
export { showToast, showToasts } from '../../store/toasts'
export type { ToastTone } from '../../store/toasts'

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
