import { useState } from 'react'
import { LayersPanel } from '../LayersPanel'
import { PropertiesPanel } from '../PropertiesPanel'
import { t } from '../../i18n'

export function SidePanel() {
  const [activeTab, setActiveTab] = useState<'properties' | 'layers'>('properties')

  return (
    <aside className="side-panel" aria-label={t('side.inspector')}>
      <div className="panel-tabs" role="tablist" aria-label={t('side.panels')}>
        <button
          className={`panel-tab${activeTab === 'properties' ? ' is-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeTab === 'properties'}
          onClick={() => setActiveTab('properties')}
        >
          {t('side.properties')}
        </button>
        <button
          className={`panel-tab${activeTab === 'layers' ? ' is-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeTab === 'layers'}
          onClick={() => setActiveTab('layers')}
        >
          {t('side.layers')}
        </button>
      </div>
      {activeTab === 'properties' ? (
        <PropertiesPanel />
      ) : (
        <LayersPanel />
      )}
    </aside>
  )
}
