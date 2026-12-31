// SPDX-License-Identifier: Apache-2.0
// The conversion maps (docs/spec/help-site.md, Conversion diagrams): one cached file,
// `/help/_assets/cmap.<hash>.js`, for every page with a map: the shared choosing
// (`mountConvertMap`, @gladoffice/ui/convert-map-core, put before this part by
// chrome-files.mjs `mapScript`) and this site's part. Each `[data-cmap]` section carries its
// data in a JSON block. Choosing a format highlights what it converts to, links each result to
// its conversion page (or to the app that does it when there is no page) and draws an arrow to
// each one in another box; on a narrow screen it draws none and lists the results under the
// chosen box instead. Choosing it again or Escape clears. `data-start` chooses a format at once,
// quietly (a format page's own). Without this script the maps stay hidden and the lists are the
// page. On /conversions it also folds the lists on a narrow screen, all but the first.
/* global mountConvertMap */
;(() => {
  const narrow = matchMedia('(max-width: 760px)')
  let active = null

  for (const sec of document.querySelectorAll('[data-cmap]')) {
    const data = JSON.parse(sec.querySelector('script[type="application/json"]').textContent)
    const map = sec.querySelector('.cmap')
    const live = sec.querySelector('.cmap-live')
    const node = (ext) => map.querySelector(`.cmap-node[data-ext="${ext}"]`)

    const core = mountConvertMap({
      map,
      narrow,
      targets: (ext) => data.to[ext].map(([to]) => to),
      onClear(quiet) {
        map.querySelectorAll('.cmap-go, .cmap-list').forEach((a) => a.remove())
        if (!quiet) live.textContent = data.t.cleared
      },
      onChoose(ext, quiet) {
        active = api
        const n = node(ext)
        // the results as links right under the chosen box (shown on a narrow screen only)
        const list = document.createElement('ul')
        list.className = 'cmap-list kind'
        list.setAttribute('style', n.closest('.cmap-box').getAttribute('style'))
        const names = []
        for (const [to, href, name, app] of data.to[ext]) {
          const t = node(to)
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
        if (!quiet)
          live.textContent = data.t.chosen
            .replace('{format}', ext.toUpperCase())
            .replace('{count}', String(names.length))
            .replace('{list}', names.join(', '))
      },
    })

    const api = {
      escape() {
        const ext = core.chosen
        core.clear(false)
        node(ext).querySelector('button').focus()
      },
      get chosen() {
        return core.chosen
      },
    }
    sec.hidden = false
    if (sec.dataset.start && data.to[sec.dataset.start]) core.choose(sec.dataset.start, true)
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active?.chosen) active.escape()
  })

  // the row of jump links scrolls sideways on a phone, and Chromium leaves a half-hidden link
  // where it is when Tab reaches it (as Browse.svelte's showTab)
  document.querySelector('.jumps')?.addEventListener('focusin', (e) => {
    if (e.target.matches(':focus-visible'))
      e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
