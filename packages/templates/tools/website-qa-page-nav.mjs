// SPDX-License-Identifier: MIT
/**
 * The website template QA scan's measures for its Menu and section-gap passes, inside an
 * exported page (docs/spec/quality.md, Website template QA scan; split from
 * website-qa-page.mjs). Each export is a self-contained function for `page.evaluate`: it may
 * only use its own arguments and the page's globals.
 */

/** the collapsed-nav menu buttons drawn now: their index among every menu button */
export function menuToggles() {
  const all = Array.from(
    document.querySelectorAll('details.al-menu>summary,details.r-menu>summary'),
  )
  return all
    .map((s, i) => {
      const r = s.getBoundingClientRect()
      const cs = getComputedStyle(s)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' ? i : -1
    })
    .filter((i) => i >= 0)
}

/**
 * Menu button `i` (`menuToggles`), opened: the window, the panel's box and whether it scrolls,
 * and each link's box, text colour, the colour under it (the first ancestor with a ground at
 * least half opaque, else the page's) and whether a tap on its middle reaches it.
 */
export function menuPanel(i) {
  const s = document.querySelectorAll('details.al-menu>summary,details.r-menu>summary')[i]
  const d = s?.parentElement
  if (!d) return null
  const parse = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return null
    const p = m[1].split(/[\s,/]+/).filter(Boolean)
    const a = p.length > 3 ? parseFloat(p[3]) * (p[3].endsWith('%') ? 0.01 : 1) : 1
    return {
      hex:
        '#' +
        p
          .slice(0, 3)
          .map((v) => Math.round(Number(v)).toString(16).padStart(2, '0'))
          .join(''),
      a,
    }
  }
  const groundOf = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor)
      if (c && c.a >= 0.5) return c.hex
    }
    return parse(getComputedStyle(document.body).backgroundColor)?.hex ?? '#ffffff'
  }
  const nav = d.querySelector('nav')
  const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })
  const panel = nav ? box(nav.getBoundingClientRect()) : null
  const de = document.documentElement
  const links = Array.from(d.querySelectorAll('nav a')).map((a) => {
    const r = a.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + Math.min(r.height / 2, 20)
    const hit =
      cx >= 0 && cy >= 0 && cx < de.clientWidth && cy < innerHeight
        ? document.elementFromPoint(cx, cy)
        : null
    return {
      text: (a.textContent ?? '').trim().slice(0, 60),
      box: box(r),
      fg: parse(getComputedStyle(a).color)?.hex ?? null,
      bg: groundOf(a),
      reached: !!hit && (hit === a || a.contains(hit)),
      offscreenY: cy >= innerHeight,
    }
  })
  return {
    vw: de.clientWidth,
    vh: innerHeight,
    panel,
    scrolls: !!nav && nav.scrollHeight > nav.clientHeight + 1,
    id: d.closest('[data-el-id]')?.getAttribute('data-el-id') ?? null,
    links,
  }
}

/**
 * Per top-level section of an auto-layout page, its content blocks' boxes in page px (texts,
 * pictures, links and buttons that are drawn; a picture as large as its section is its
 * ground and left out) and the font size of each text, for `gapFindings`.
 */
export function sectionBlocks() {
  const root = document.querySelector('.al-page') ?? document.querySelector('[data-artboard-page]')
  if (!root) return []
  const sy = scrollY
  const sections = Array.from(
    root.querySelectorAll(':scope>[data-el-id],:scope>.al-pin>[data-el-id]'),
  )
  const drawn = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return null
    for (let n = el; n && n !== root; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05)
        return null
    }
    return r
  }
  return sections.map((sec) => {
    const sr = sec.getBoundingClientRect()
    const blocks = []
    for (const el of sec.querySelectorAll(
      '[data-el-type="text"],[data-el-type="image"],[data-el-type="media"],a,button',
    )) {
      if (el.closest('.al-menu,.al-acc,.al-cta-bar')) continue
      // a text inside a link or button counts once, as the control
      if (
        el.matches('[data-el-type="text"]') &&
        el.parentElement?.closest('a,button') &&
        sec.contains(el.parentElement.closest('a,button'))
      )
        continue
      const r = drawn(el)
      if (!r) continue
      const type = el.matches('a,button') ? 'control' : el.getAttribute('data-el-type')
      if (
        type !== 'text' &&
        type !== 'control' &&
        r.width >= sr.width * 0.9 &&
        r.height >= sr.height * 0.6
      )
        continue
      blocks.push({
        id: el.getAttribute('data-el-id'),
        type,
        y: r.top + sy,
        h: r.height,
        fontSize:
          type === 'text'
            ? parseFloat(getComputedStyle(el.querySelector('[style*="font-size"]') ?? el).fontSize)
            : 0,
      })
    }
    return { id: sec.getAttribute('data-el-id'), y: sr.top + sy, h: sr.height, blocks }
  })
}
