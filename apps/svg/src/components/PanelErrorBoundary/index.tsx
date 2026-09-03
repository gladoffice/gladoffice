import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react'
import { t } from '../../i18n'

interface PanelErrorBoundaryProps {
  children: ReactNode
  panelKey: string
  fallbackClassName: string
}

interface PanelErrorBoundaryState {
  failed: boolean
  resetKey: number
}

export class PanelErrorBoundary extends Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  state: PanelErrorBoundaryState = { failed: false, resetKey: 0 }

  static getDerivedStateFromError(): Partial<PanelErrorBoundaryState> {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Panel render failed', error, info.componentStack)
  }

  private reload = () => {
    this.setState((state) => ({ failed: false, resetKey: state.resetKey + 1 }))
  }

  render() {
    if (this.state.failed) {
      const panel = t(this.props.panelKey)
      return (
        <section className={`panel-error ${this.props.fallbackClassName}`} role="alert">
          <strong>{t('panel.errorTitle', { panel })}</strong>
          <span>{t('panel.errorHint')}</span>
          <button type="button" onClick={this.reload}>{t('panel.reload')}</button>
        </section>
      )
    }

    return <Fragment key={this.state.resetKey}>{this.props.children}</Fragment>
  }
}
