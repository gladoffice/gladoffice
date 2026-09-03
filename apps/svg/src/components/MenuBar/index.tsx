const menus = ['File', 'Edit', 'View']

export function MenuBar() {
  return (
    <header className="menu-bar">
      <div className="app-title" aria-label="Application name">
        <span className="app-mark" aria-hidden="true" />
        <span>SVG Motion</span>
      </div>
      <nav className="menu-items" aria-label="Application menu">
        {menus.map((menu) => (
          <button className="menu-button" type="button" key={menu}>
            {menu}
          </button>
        ))}
      </nav>
    </header>
  )
}

