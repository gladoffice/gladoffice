import { useEffect, useRef } from 'react'
import { t } from '../../i18n'
import { Icon } from '../Icons'

const SHORTCUTS = [
  ['shortcuts.keys.open', 'shortcuts.open'],
  ['shortcuts.keys.escape', 'shortcuts.escape'],
  ['shortcuts.keys.undo', 'shortcuts.undo'],
  ['shortcuts.keys.redo', 'shortcuts.redo'],
  ['shortcuts.keys.save', 'shortcuts.save'],
  ['shortcuts.keys.saveAs', 'shortcuts.saveAs'],
  ['shortcuts.keys.copy', 'shortcuts.copy'],
  ['shortcuts.keys.paste', 'shortcuts.paste'],
  ['shortcuts.keys.duplicate', 'shortcuts.duplicate'],
  ['shortcuts.keys.group', 'shortcuts.group'],
  ['shortcuts.keys.ungroup', 'shortcuts.ungroup'],
  ['shortcuts.keys.delete', 'shortcuts.delete'],
  ['shortcuts.keys.convertToPath', 'shortcuts.convertToPath'],
  ['shortcuts.keys.select', 'shortcuts.selectTool'],
  ['shortcuts.keys.node', 'shortcuts.nodeTool'],
  ['shortcuts.keys.insertAnchor', 'shortcuts.insertAnchor'],
  ['shortcuts.keys.deleteAnchors', 'shortcuts.deleteAnchors'],
  ['shortcuts.keys.nudgeAnchors', 'shortcuts.nudgeAnchors'],
  ['shortcuts.keys.selectAllAnchors', 'shortcuts.selectAllAnchors'],
  ['shortcuts.keys.freeHandle', 'shortcuts.freeHandle'],
  ['shortcuts.keys.rectangle', 'shortcuts.rectangleTool'],
  ['shortcuts.keys.ellipse', 'shortcuts.ellipseTool'],
  ['shortcuts.keys.line', 'shortcuts.lineTool'],
  ['shortcuts.keys.polygon', 'shortcuts.polygonTool'],
  ['shortcuts.keys.pen', 'shortcuts.penTool'],
  ['shortcuts.keys.text', 'shortcuts.textTool'],
  ['shortcuts.keys.hand', 'shortcuts.handTool'],
  ['shortcuts.keys.toggleMode', 'shortcuts.toggleMode'],
  ['shortcuts.keys.playPause', 'shortcuts.playPause'],
  ['shortcuts.keys.previousFrame', 'shortcuts.previousFrame'],
  ['shortcuts.keys.nextFrame', 'shortcuts.nextFrame'],
  ['shortcuts.keys.start', 'shortcuts.start'],
  ['shortcuts.keys.end', 'shortcuts.end'],
  ['shortcuts.keys.finishPath', 'shortcuts.finishPath'],
  ['shortcuts.keys.panCanvas', 'shortcuts.panCanvas'],
  ['shortcuts.keys.constrain', 'shortcuts.constrain'],
  ['shortcuts.keys.toggleSelection', 'shortcuts.toggleSelection'],
  ['shortcuts.keys.zoom', 'shortcuts.zoom'],
  ['shortcuts.keys.horizontalScroll', 'shortcuts.horizontalScroll'],
  ['shortcuts.keys.bypassSnap', 'shortcuts.bypassSnap'],
] as const

export function ShortcutsModal({ onClose }: { onClose(): void }) {
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButton.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return (
    <div
      className="shortcuts-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="shortcuts-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
      >
        <header>
          <div>
            <h1 id="shortcuts-modal-title">{t('shortcuts.title')}</h1>
            <p>{t('shortcuts.description')}</p>
          </div>
          <button
            ref={closeButton}
            type="button"
            aria-label={t('shortcuts.close')}
            title={t('shortcuts.close')}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="shortcuts-table-wrap">
          <table>
            <thead>
              <tr><th>{t('shortcuts.shortcut')}</th><th>{t('shortcuts.action')}</th></tr>
            </thead>
            <tbody>
              {SHORTCUTS.map(([shortcut, action]) => (
                <tr key={shortcut}>
                  <td><kbd>{t(shortcut)}</kbd></td>
                  <td>{t(action)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
