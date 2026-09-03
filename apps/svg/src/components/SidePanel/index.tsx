export function SidePanel() {
  return (
    <aside className="side-panel" aria-label="Inspector">
      <div className="panel-tabs" role="tablist" aria-label="Inspector panels">
        <button
          className="panel-tab is-active"
          type="button"
          role="tab"
          aria-selected="true"
        >
          Properties
        </button>
        <button
          className="panel-tab"
          type="button"
          role="tab"
          aria-selected="false"
        >
          Layers
        </button>
      </div>
      <div className="empty-panel">
        <p>No selection</p>
        <span>Select an object to inspect its properties.</span>
      </div>
    </aside>
  )
}

