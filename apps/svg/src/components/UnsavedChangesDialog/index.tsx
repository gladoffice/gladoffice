import { useEffect, useRef } from 'react'
import { t } from '../../i18n'

interface UnsavedChangesDialogProps {
  documentName: string
  onSave(): void
  onDiscard(): void
  onCancel(): void
}

/** Desktop close guard: Save / Don't save / Cancel, styled like the export dialog. */
export function UnsavedChangesDialog({ documentName, onSave, onDiscard, onCancel }: UnsavedChangesDialogProps) {
  const saveButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    saveButton.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onCancel])

  return (
    <div className="export-dialog-backdrop">
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-dialog-title"
        aria-describedby="unsaved-dialog-body"
      >
        <h1 id="unsaved-dialog-title">{t('unsaved.title')}</h1>
        <p id="unsaved-dialog-body">{t('unsaved.body', { name: documentName })}</p>
        <footer className="confirm-dialog-footer">
          <button className="export-action-secondary" type="button" onClick={onCancel}>
            {t('unsaved.cancel')}
          </button>
          <div>
            <button className="export-action-secondary is-danger" type="button" onClick={onDiscard}>
              {t('unsaved.discard')}
            </button>
            <button ref={saveButton} className="export-action-primary" type="button" onClick={onSave}>
              {t('unsaved.save')}
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}
