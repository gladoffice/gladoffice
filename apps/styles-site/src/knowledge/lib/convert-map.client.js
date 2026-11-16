// SPDX-License-Identifier: Apache-2.0
// The conversion maps (docs/spec/knowledge-site.md, Conversion diagrams): one cached file,
// `/_knowledge/cmap.<hash>.js`, for every page with a map. Each `[data-cmap]` section carries
// its data in a JSON block. Choosing a format highlights what it converts to, links each result
// to its conversion page (or to the app that does it when there is no page) and draws an arrow
// to each one in another box; on a narrow screen it draws none and lists the results under the
// chosen box instead. Choosing it again or Escape clears. `data-start` chooses a format at once,
// quietly (a format page's own). Without this script the maps stay hidden and the lists are the
// page. On /conversions it also folds the lists on a narrow screen, all but the first.
;(() => {
  const narrow = matchMedia('(max-width: 760px)')
  const NS = 'http://www.w3.org/2000/svg'
  let active = null

  for (const sec of document.querySelectorAll('[data-cmap]')) {
    const data = JSON.parse(sec.querySelector('script[type="application/json"]').textContent)
    const map = sec.querySelector('.cmap')
    const svg = map.querySelector('.cmap-arrows')
    const live = sec.querySelector('.cmap-live')
    const node = (ext) => map.querySelector(`.cmap-node[data-ext="${ext}"]`)
    let chosen = null

    const draw = () => {
      svg.querySelectorAll('path.a').forEach((p) => p.remove())
      // one column: the arrows would run down the whole page; the list under the box says it
      if (!chosen || narrow.matches) return
      const box = map.getBoundingClientRect()
      svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
      const own = node(chosen).closest('.cmap-box')
      const src = node(chosen).getBoundingClientRect()
      const x1 = src.left + src.width / 2 - box.left
      const y1 = src.top + src.height / 2 - box.top
      svg.style.color = getComputedStyle(own.querySelector('h3')).color
      for (const [to] of data.to[chosen]) {
        // a neighbour in the same box has its ring; an arrow there would hide under the chips
        if (node(to).closest('.cmap-box') === own) continue
        const r = node(to).getBoundingClientRect()
        const cx = r.left + r.width / 2 - box.left
        const cy = r.top + r.height / 2 - box.top
        const dx = cx - x1
        const dy = cy - y1
        const len = Math.hypot(dx, dy) || 1
        // stop at the target's edge
        const cut = Math.min(r.width, r.height) / 2 + 6
        const x2 = cx - (dx / len) * cut
        const y2 = cy - (dy / len) * cut
        const lead = Math.min(src.width, src.height) / 2 + 2
        const x0 = x1 + (dx / len) * lead
        const y0 = y1 + (dy / len) * lead
        // short arrows run straight; long ones bend so arrows to one row do not overlap
        const bend = len < 160 ? 0 : Math.min(80, len / 6)
        const mx = (x0 + x2) / 2 - (dy / len) * bend
        const my = (y0 + y2) / 2 + (dx / len) * bend
        const p = document.createElementNS(NS, 'path')
        p.setAttribute('class', 'a')
        p.setAttribute('d', `M${x0},${y0} Q${mx},${my} ${x2},${y2}`)
        p.setAttribute('marker-end', 'url(#cmap-head)')
        svg.append(p)
      }
    }

    const clear = (say) => {
      if (!chosen) return
      node(chosen).querySelector('button').setAttribute('aria-pressed', 'false')
      map.querySelectorAll('.is-src, .is-to').forEach((n) => n.classList.remove('is-src', 'is-to'))
      map.querySelectorAll('.cmap-go, .cmap-list').forEach((a) => a.remove())
      map.removeAttribute('data-sel')
      chosen = null
      draw()
      if (say) live.textContent = data.t.cleared
    }

    const choose = (ext, say) => {
      clear(false)
      chosen = ext
      active = api
      const n = node(ext)
      n.classList.add('is-src')
      n.querySelector('button').setAttribute('aria-pressed', 'true')
      map.setAttribute('data-sel', ext)
      // the results as links right under the chosen box (shown on a narrow screen only)
      const list = document.createElement('ul')
      list.className = 'cmap-list kind'
      list.setAttribute('style', n.closest('.cmap-box').getAttribute('style'))
      const names = []
      for (const [to, href, name, app] of data.to[ext]) {
        const t = node(to)
        t.classList.add('is-to')
        const a = document.createElement('a')
        a.className = app ? 'cmap-go cmap-app' : 'cmap-go'
        a.href = href
        a.setAttribute('aria-label', name)
        t.append(a)
        const li = document.createElement('li')
        const b = document.createElement('a')
        b.href = href
        b.append(t.querySelector('svg').cloneNode(true), name)
        li.append(b)
        list.append(li)
        names.push(to.toUpperCase())
      }
      n.closest('.cmap-box').after(list)
      draw()
      if (say)
        live.textContent = data.t.chosen
          .replace('{format}', ext.toUpperCase())
          .replace('{count}', String(names.length))
          .replace('{list}', names.join(', '))
    }

    const api = {
      escape() {
        const ext = chosen
        clear(true)
        node(ext).querySelector('button').focus()
      },
      get chosen() {
        return chosen
      },
    }
    map.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ext]')
      if (!b) return
      if (chosen === b.dataset.ext) clear(true)
      else choose(b.dataset.ext, true)
    })
    addEventListener('resize', draw)
    sec.hidden = false
    if (sec.dataset.start && data.to[sec.dataset.start]) choose(sec.dataset.start, false)
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active?.chosen) active.escape()
  })

  // /conversions' lists: folded on a narrow screen but the first; a jump link opens the list
  // it leads to
  const fold = () => {
    if (narrow.matches)
      document.querySelectorAll('details.cgroup').forEach((d, i) => (d.open = i === 0))
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fold)
  else fold()
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#c-"]')
    const d = a && document.getElementById(a.getAttribute('href').slice(1))?.closest('details')
    if (d) d.open = true
  })
})()
