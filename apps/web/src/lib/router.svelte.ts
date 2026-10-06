/**
 * Hash routing, so the static build works on any host (and inside Tauri) without
 * server-side rewrites: `#/templates/poster?q=sale` → path `/templates/poster`, query `q=sale`.
 */
class Route {
  path = $state('/')
  query = $state.raw(new URLSearchParams())

  constructor() {
    this.read()
    window.addEventListener('hashchange', () => this.read())
  }

  read() {
    const [path, query = ''] = location.hash.slice(1).split('?')
    this.path = path || '/'
    this.query = new URLSearchParams(query)
  }
}

export const route = new Route()

/** Go to an app path (`/editor/abc`); `replace` keeps the current history entry. */
export function navigate(to: string, { replace = false } = {}) {
  if (!replace) {
    location.hash = to
    return
  }
  history.replaceState(history.state, '', `#${to}`)
  route.read()
}
