import { useState } from 'react'
import { PropertiesPanel } from '../PropertiesPanel'

export function SidePanel() {
  const [activeTab, setActiveTab] = useState<'properties' | 'layers'>('properties')

  return (
    <aside className="side-panel" aria-label="Inspector">
      <div className="panel-tabs" role="tablist" aria-label="Inspector panels">
        <button
          className={`panel-tab${activeTab === 'properties' ? ' is-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeTab === 'properties'}
          onClick={() => setActiveTab('properties')}
        >
          Properties
        </button>
        <button
          className={`panel-tab${activeTab === 'layers' ? ' is-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeTab === 'layers'}
          onClick={() => setActiveTab('layers')}
        >
          Layers
        </button>
      </div>
      {activeTab === 'properties' ? (
        <PropertiesPanel />
      ) : (
        <div className="empty-panel">
          <p>Layers</p>
          <span>Layer controls will appear in the next editing milestone.</span>
        </div>
      )}
    </aside>
  )
}
