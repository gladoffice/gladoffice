// SPDX-License-Identifier: Apache-2.0
// The .px editor (README.md in this folder, "The editor"). A classic script, so the page
// also works opened from disk in Firefox and WebKit. The page that editor.mjs writes
// defines PX (px-core.mjs and px-edit.mjs) and PALETTES before this script. The `.px` text
// is the only state of the drawing: canvas edits rewrite its rows, text edits redraw.
/* global PX, PALETTES */
;(() => {
  'use strict'
  const $ = (id) => document.getElementById(id)
  const SERVER = location.protocol.startsWith('http')
  const FALLBACK = '#FF00FF'
  const NEW_TEXT = (id, w, h, palette) =>
    PX.writePx({
      comments: ['SPDX-License-Identifier: CC0-1.0'],
      header: [
        ['id', id],
        ['name', 'New asset'],
        ['tags', 'pixel, new, asset'],
        ['category', 'objects'],
        ['view', 'icon'],
        ['grid', `${w}x${h}`],
        ['palette', palette],
        ['author', 'unknown'],
      ],
      legend: [],
      frames: [{ name: null, rows: Array.from({ length: h }, () => '.'.repeat(w)) }],
    })

  const state = {
    text: '',
    name: 'untitled.px',
    path: null, // server path of the open .px
    saved: '',
    frame: 0,
    tool: 'pencil',
    letter: '.',
    zoom: 0, // 0: fit
    view: 'original',
    lock: { top: false, right: false, bottom: false, left: false },
    undo: [],
    redo: [],
    clip: '',
    playing: null,
    files: [], // server: relative paths of .px and .pxmap files
    texts: new Map(), // asset id → .px text (opened files and files fetched for the map)
    mapPath: null,
    mapTimer: null,
  }
  let doc = null

  // ---- reading the text -------------------------------------------------------------

  function analyse(text) {
    const parsed = PX.parsePx(text)
    const h = (k) => parsed.header[k]?.value
    const frames = parsed.frames.map((f) => ({ name: f.name, rows: f.rows.map((r) => r.text) }))
    let grid = PX.parseGrid(h('grid'))
    if (!grid) {
      const rows = frames[0]?.rows ?? []
      grid = [Math.max(1, ...rows.map((r) => r.length)), Math.max(1, rows.length)]
    }
    const palette = PALETTES[h('palette')] ?? null
    const colours = palette ? PX.paletteColours(palette) : new Map()
    const expectId = state.name.endsWith('.px') ? state.name.slice(0, -3) : undefined
    const result = PX.compilePx(text, PALETTES, { expectId })
    const clips = Object.fromEntries(parsed.clips.map((c) => [c.name, c.frames]))
    return {
      parsed,
      id: h('id') ?? '',
      frames,
      grid,
      palette,
      colours,
      legend: parsed.legend,
      tile: h('tile') ?? '',
      category: h('category') ?? '',
      view: h('view') ?? '',
      fps: Number(h('fps')) || 8,
      clips,
      result,
    }
  }

  /** The colour of a letter in the chosen view, or null (transparent). */
  function colourOf(d, letter, view = state.view) {
    if (!d.legend.has(letter)) return letter === '.' ? null : FALLBACK
    const ref = d.legend.get(letter)
    if (ref === null) return null
    const hex = d.colours.get(ref) ?? FALLBACK
    return view === 'original' || !PALETTES[view] ? hex : PX.shadeOf(hex, PALETTES[view])
  }

  function drawRows(ctx, d, rows, scale, ox = 0, oy = 0, view = state.view) {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const c = colourOf(d, row[x], view)
        if (!c) continue
        ctx.fillStyle = c
        ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale)
      }
    })
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.className = 'checker'
    return c
  }

  const lowestRow = (rows) => {
    for (let y = rows.length - 1; y >= 0; y--)
      if ([...rows[y]].some((ch) => ch !== '.' && doc.legend.get(ch) !== null)) return y
    return -1
  }

  // ---- changing the text ------------------------------------------------------------

  function setText(text, { record = true, keepSource = false } = {}) {
    if (text === state.text) return
    if (record) {
      state.undo.push(state.text)
      if (state.undo.length > 300) state.undo.shift()
      state.redo = []
    }
    state.text = text
    doc = analyse(text)
    state.frame = Math.min(state.frame, Math.max(0, doc.frames.length - 1))
    if (!keepSource) $('source').value = text
    renderAll()
  }

  function load(name, text, path = null) {
    state.name = name
    state.path = path
    state.saved = text
    state.undo = []
    state.redo = []
    state.frame = 0
    state.text = ''
    setText(text, { record: false })
    const tiled = !!doc.tile
    for (const side of Object.keys(state.lock)) state.lock[side] = tiled
    document
      .querySelectorAll('[data-lock]')
      .forEach((el) => (el.checked = state.lock[el.dataset.lock]))
    const first = [...doc.legend.keys()].find((l) => l !== '.')
    state.letter = first ?? '.'
    if (doc.id) state.texts.set(doc.id, text)
    renderAll()
  }

  const frameRows = () => {
    const [W, H] = doc.grid
    const rows = (doc.frames[state.frame]?.rows ?? []).slice(0, H)
    while (rows.length < H) rows.push('.'.repeat(W))
    return rows.map((r) => (r.length < W ? r + '.'.repeat(W - r.length) : r))
  }

  const locked = (x, y) => {
    const [W, H] = doc.grid
    const l = state.lock
    return (
      (l.top && y === 0) ||
      (l.bottom && y === H - 1) ||
      (l.left && x === 0) ||
      (l.right && x === W - 1)
    )
  }

  function paint(rows, x, y, letter) {
    const [W, H] = doc.grid
    if (x < 0 || y < 0 || x >= W || y >= H || locked(x, y)) return false
    if (rows[y][x] === letter) return false
    rows[y] = rows[y].slice(0, x) + letter + rows[y].slice(x + 1)
    return true
  }

  function flood(rows, x, y, letter) {
    const [W, H] = doc.grid
    const from = rows[y]?.[x]
    if (from === undefined || from === letter) return
    const stack = [[x, y]]
    const grid = rows.map((r) => [...r])
    while (stack.length) {
      const [px, py] = stack.pop()
      if (px < 0 || py < 0 || px >= W || py >= H || grid[py][px] !== from || locked(px, py))
        continue
      grid[py][px] = letter
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1])
    }
    grid.forEach((r, i) => (rows[i] = r.join('')))
  }

  function commitRows(rows, record) {
    if (!doc.frames.length) return
    setText(PX.setFrameRows(state.text, state.frame, rows), { record })
  }

  // ---- the drawing canvas -----------------------------------------------------------

  const canvas = $('canvas')
  let stroke = null

  function scale() {
    if (state.zoom) return state.zoom
    const [W, H] = doc.grid
    const box = canvas.parentElement.clientWidth - 24
    return Math.max(2, Math.min(32, Math.floor(Math.min(box / W, 640 / H))))
  }

  function cellAt(e) {
    const r = canvas.getBoundingClientRect()
    const s = scale()
    return [Math.floor((e.clientX - r.left) / s), Math.floor((e.clientY - r.top) / s)]
  }

  function line(x0, y0, x1, y1, fn) {
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      fn(x0, y0)
      if (x0 === x1 && y0 === y1) return
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!doc.frames.length) return
    e.preventDefault()
    const [x, y] = cellAt(e)
    const rows = frameRows()
    if (state.tool === 'pick' || e.altKey) {
      const letter = rows[y]?.[x]
      if (letter !== undefined) state.letter = letter
      if (state.tool === 'pick') setTool('pencil')
      renderLegend()
      return
    }
    const letter = e.button === 2 || state.tool === 'erase' ? '.' : state.letter
    if (state.tool === 'fill') {
      flood(rows, x, y, letter)
      commitRows(rows, true)
      return
    }
    canvas.setPointerCapture(e.pointerId)
    stroke = { letter, last: [x, y], first: true }
    if (paint(rows, x, y, letter)) {
      commitRows(rows, true)
      stroke.first = false
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = cellAt(e)
    const rows = frameRows()
    const letter = rows[y]?.[x]
    $('status').textContent =
      x >= 0 && y >= 0 && x < doc.grid[0] && y < doc.grid[1]
        ? `x ${x}, y ${y} · ${letter ?? ''} = ${letter === undefined ? '' : (doc.legend.get(letter) ?? 'transparent')}${locked(x, y) ? ' · locked' : ''}`
        : ''
    if (!stroke) return
    let changed = false
    line(
      stroke.last[0],
      stroke.last[1],
      x,
      y,
      (px, py) => (changed = paint(rows, px, py, stroke.letter) || changed),
    )
    stroke.last = [x, y]
    if (changed) {
      commitRows(rows, stroke.first)
      stroke.first = false
    }
  })
  const endStroke = () => (stroke = null)
  canvas.addEventListener('pointerup', endStroke)
  canvas.addEventListener('pointercancel', endStroke)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())

  function renderCanvas() {
    const [W, H] = doc.grid
    const s = scale()
    canvas.width = W * s
    canvas.height = H * s
    canvas.style.backgroundSize = `${s * 2}px ${s * 2}px`
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    const n = doc.frames.length
    if ($('onion').checked && n > 1) {
      ctx.globalAlpha = 0.3
      drawRows(ctx, doc, doc.frames[(state.frame - 1 + n) % n].rows, s)
      if (n > 2) {
        ctx.globalAlpha = 0.12
        drawRows(ctx, doc, doc.frames[(state.frame + 1) % n].rows, s)
      }
      ctx.globalAlpha = 0.55
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.globalAlpha = 1
    }
    if (doc.frames[state.frame]) drawRows(ctx, doc, doc.frames[state.frame].rows, s)
    if ($('grid').checked && s >= 6) {
      ctx.strokeStyle = 'rgba(128,128,128,0.35)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = 0; x <= W; x++) {
        ctx.moveTo(x * s + 0.5, 0)
        ctx.lineTo(x * s + 0.5, H * s)
      }
      for (let y = 0; y <= H; y++) {
        ctx.moveTo(0, y * s + 0.5)
        ctx.lineTo(W * s, y * s + 0.5)
      }
      ctx.stroke()
      if (W % 8 === 0 && H % 8 === 0 && W >= 16) {
        ctx.strokeStyle = 'rgba(128,128,128,0.7)'
        ctx.beginPath()
        for (let x = 0; x <= W; x += 8) {
          ctx.moveTo(x * s + 0.5, 0)
          ctx.lineTo(x * s + 0.5, H * s)
        }
        for (let y = 0; y <= H; y += 8) {
          ctx.moveTo(0, y * s + 0.5)
          ctx.lineTo(W * s, y * s + 0.5)
        }
        ctx.stroke()
      }
    }
    // Locked edges: hatched.
    ctx.fillStyle = 'rgba(120,120,140,0.35)'
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (locked(x, y) && (x + y) % 2 === 0) ctx.fillRect(x * s, y * s, s, s)
    if ($('guides').checked && doc.frames.length) {
      const ground = lowestRow(doc.frames[0].rows) + 1
      const here = lowestRow(doc.frames[state.frame]?.rows ?? []) + 1
      ctx.lineWidth = 2
      ctx.strokeStyle = '#d23c3c'
      ctx.beginPath()
      ctx.moveTo(0, ground * s)
      ctx.lineTo(W * s, ground * s)
      ctx.stroke()
      if (here !== ground && here > 0) {
        ctx.strokeStyle = '#e8a33a'
        ctx.setLineDash([s, s])
        ctx.beginPath()
        ctx.moveTo(0, here * s)
        ctx.lineTo(W * s, here * s)
        ctx.stroke()
      }
      ctx.strokeStyle = '#2f6fd0'
      ctx.setLineDash([s / 2, s / 2])
      ctx.beginPath()
      ctx.moveTo((W / 2) * s, 0)
      ctx.lineTo((W / 2) * s, H * s)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  // ---- panels -----------------------------------------------------------------------

  function setTool(tool) {
    state.tool = tool
    document
      .querySelectorAll('[data-tool]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)))
  }

  function swatchButton(letter, ref, colour) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'chip'
    b.setAttribute('aria-pressed', String(letter === state.letter))
    const sw = document.createElement('span')
    sw.className = colour ? 'sw' : 'sw none'
    if (colour) sw.style.background = colour
    const code = document.createElement('code')
    code.textContent = letter
    const label = document.createElement('span')
    label.textContent = ref ?? 'transparent'
    b.append(sw, code, label)
    b.onclick = () => {
      state.letter = letter
      if (state.tool === 'erase' || state.tool === 'pick') setTool('pencil')
      renderLegend()
    }
    return b
  }

  function renderLegend() {
    const box = $('legend')
    box.replaceChildren()
    for (const [letter, ref] of doc.legend)
      box.append(swatchButton(letter, ref, colourOf(doc, letter)))
    const add = $('paletteAdd')
    add.replaceChildren()
    const inLegend = new Set(doc.legend.values())
    for (const [ref, hex] of doc.colours) {
      if (inLegend.has(ref)) continue
      const b = document.createElement('button')
      b.type = 'button'
      b.title = `${ref} ${hex}`
      b.style.background = state.view === 'original' ? hex : PX.shadeOf(hex, PALETTES[state.view])
      b.onclick = () => {
        const letter = PX.freeLetter(doc.legend, ref)
        if (!letter) return alert('All 62 letters are taken.')
        state.letter = letter
        setText(PX.addLegend(state.text, letter, ref))
      }
      add.append(b)
    }
    if (!doc.palette) add.textContent = 'Set "palette:" in the source to a known palette.'
  }

  function figure(el, caption) {
    const f = document.createElement('figure')
    const c = document.createElement('figcaption')
    c.textContent = caption
    f.append(el, c)
    return f
  }

  function sprite(rows, s, view) {
    const [W, H] = doc.grid
    const c = makeCanvas(W * s, H * s)
    drawRows(c.getContext('2d'), doc, rows, s, 0, 0, view)
    return c
  }

  function tiling(rows) {
    const t = doc.tile.split(/\s+/)
    if (!doc.tile) return null
    const kind = t[0]
    const piece = t[t.indexOf('piece') + 1] && t.includes('piece') ? t[t.indexOf('piece') + 1] : ''
    const horiz =
      kind === 'wrap-x' || (/top|bottom|middle/.test(piece) && !/left|right/.test(piece))
    const vert =
      kind === 'strip-y' ||
      (/left|right/.test(piece) && !/top|bottom/.test(piece) && kind !== 'slice3')
    const [nx, ny] =
      kind === 'fill' || piece === 'fill' ? [3, 3] : horiz ? [3, 1] : vert ? [1, 3] : [0, 0]
    if (!nx) return null
    const [W, H] = doc.grid
    const s = W * nx > 160 ? 1 : 2
    const c = makeCanvas(W * nx * s, H * ny * s)
    const ctx = c.getContext('2d')
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) drawRows(ctx, doc, rows, s, i * W * s, j * H * s)
    return figure(c, `tiled ${nx}×${ny}`)
  }

  function renderPreviews() {
    const box = $('previews')
    box.replaceChildren()
    const rows = doc.frames[state.frame]?.rows ?? []
    const [W, H] = doc.grid
    box.append(figure(sprite(rows, 1), '1×'), figure(sprite(rows, 4), '4×'))
    box.append(figure(sprite(rows, 4, 'moss-4'), 'moss-4 4×'))
    const k = Math.max(1, Math.floor(240 / Math.max(W, H)))
    if (k > 4 && W * k <= 280) box.append(figure(sprite(rows, k), `240 px box (${k}×)`))
    const t = tiling(rows)
    if (t) box.append(t)
  }

  function renderFrames() {
    const box = $('frames')
    box.replaceChildren()
    const [W, H] = doc.grid
    const s = Math.max(1, Math.floor(48 / Math.max(W, H)))
    doc.frames.forEach((f, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.setAttribute('aria-pressed', String(i === state.frame))
      b.append(sprite(f.rows, s), f.name ?? 'pixels')
      b.onclick = () => {
        state.frame = i
        renderAll()
      }
      box.append(b)
    })
    $('deleteFrame').disabled = doc.frames.length < 2
    $('renameFrame').disabled = doc.frames[state.frame]?.name == null
  }

  function renderProblems() {
    const box = $('problems')
    box.replaceChildren()
    const { errors, warnings, svg } = doc.result
    const line = (cls, p) => {
      const d = document.createElement('div')
      d.className = cls
      d.textContent = `${cls} [${p.rule}]${p.line ? ` line ${p.line}` : ''}: ${p.message}`
      box.append(d)
    }
    errors.forEach((p) => line('error', p))
    warnings.forEach((p) => line('warning', p))
    const ok = document.createElement('div')
    ok.className = 'ok'
    ok.textContent = svg
      ? `Builds: SVG ${new TextEncoder().encode(svg).length} bytes, ${doc.frames.length} frame(s), ${errors.length} errors, ${warnings.length} warnings.`
      : `${errors.length} error(s): no SVG until they are fixed.`
    box.append(ok)
  }

  // ---- playback ---------------------------------------------------------------------

  function renderClips() {
    const pick = $('clip')
    const names = Object.keys(doc.clips)
    const want = names.includes(state.clip) ? state.clip : (names[0] ?? '')
    const key = names.join() || '(none)'
    if (pick.dataset.key !== key) {
      pick.dataset.key = key
      pick.replaceChildren(...names.map((n) => new Option(n, n)))
      if (!names.length) pick.append(new Option('(no clips)', ''))
    }
    pick.value = want
    state.clip = want
    if (document.activeElement !== $('fps')) $('fps').value = doc.fps
    if (!state.playing) drawPlayer(0)
  }

  function drawPlayer(step) {
    const [W, H] = doc.grid
    const c = $('player')
    const s = Math.max(1, Math.min(4, Math.floor(280 / W)))
    c.width = W * s
    c.height = H * s
    const names = doc.clips[state.clip] ?? [doc.frames[0]?.name]
    const name = names[step % names.length]
    const f = doc.frames.find((fr) => fr.name === name) ?? doc.frames[0]
    if (f) drawRows(c.getContext('2d'), doc, f.rows, s)
  }

  function togglePlay() {
    if (state.playing) {
      clearInterval(state.playing)
      state.playing = null
      $('play').textContent = 'Play'
      return
    }
    let step = 0
    const fps = Math.max(1, Math.min(30, Number($('fps').value) || doc.fps))
    state.playing = setInterval(() => drawPlayer(++step), 1000 / fps)
    $('play').textContent = 'Stop'
  }

  // ---- the map ----------------------------------------------------------------------

  const assetCache = new Map() // text → analysed asset

  function assetFor(id) {
    if (id === doc.id) return doc
    const text = state.texts.get(id)
    if (text === undefined) return null
    if (!assetCache.has(text)) {
      const saved = state.name
      state.name = `${id}.px`
      assetCache.set(text, analyse(text))
      state.name = saved
    }
    return assetCache.get(text)
  }

  async function fetchMapAssets(map) {
    if (!SERVER) return
    const wanted = Object.values(map.legend).filter((id) => id && !state.texts.has(id))
    await Promise.all(
      wanted.map(async (id) => {
        const path = state.files.find((p) => p.split('/').pop() === `${id}.px`)
        if (!path) return
        const r = await fetch(`/api/file?path=${encodeURIComponent(path)}`)
        if (r.ok) state.texts.set(id, await r.text())
      }),
    )
  }

  let mapStart = performance.now()
  function renderMap() {
    const text = $('mapText').value
    const c = $('map')
    const note = $('mapNote')
    if (!text.trim()) {
      c.width = c.height = 0
      note.textContent =
        'Open or pick a .pxmap, or write one below; the asset you edit shows live in it.'
      return
    }
    let map
    try {
      map = PX.parsePxmap(text)
    } catch (e) {
      note.textContent = e.message
      return
    }
    const [cw, ch] = map.cell
    const s = map.zoom
    const cols = Math.max(0, ...map.rows.map((r) => r.length))
    c.width = cols * cw * s
    c.height = map.rows.length * ch * s
    const ctx = c.getContext('2d')
    const missing = new Set()
    const t = (performance.now() - mapStart) / 1000
    map.rows.forEach((row, y) =>
      [...row].forEach((key, x) => {
        const id = map.legend[key]
        if (!id) return
        const a = assetFor(id)
        if (!a) return missing.add(id)
        let f = a === doc ? doc.frames[state.frame] : a.frames[0]
        if ($('mapAnimate').checked) {
          const names = Object.values(a.clips)[0]
          if (names)
            f = a.frames.find((fr) => fr.name === names[Math.floor(t * a.fps) % names.length]) ?? f
        }
        if (f) drawRows(ctx, a, f.rows, s, x * cw * s, y * ch * s)
      }),
    )
    note.textContent = missing.size
      ? `Not loaded: ${[...missing].join(', ')}${SERVER ? '' : ' (open those .px files too)'}`
      : `${cols}×${map.rows.length} cells of ${cw}×${ch}, ${s}×`
  }

  function animateMap() {
    clearInterval(state.mapTimer)
    state.mapTimer = $('mapAnimate').checked ? setInterval(renderMap, 1000 / 12) : null
    mapStart = performance.now()
    renderMap()
  }

  // ---- files ------------------------------------------------------------------------

  async function refreshFiles() {
    if (!SERVER) return
    const r = await fetch('/api/list')
    state.files = (await r.json()).files
    renderFiles()
  }

  function renderFiles() {
    const box = $('files')
    const q = $('filter').value.trim().toLowerCase()
    box.replaceChildren()
    for (const path of state.files.filter((p) => p.toLowerCase().includes(q)).slice(0, 500)) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = path
      b.title = path
      b.setAttribute('aria-current', String(path === state.path || path === state.mapPath))
      b.onclick = () => openPath(path)
      box.append(b)
    }
    const maps = state.files.filter((p) => p.endsWith('.pxmap'))
    const pick = $('mapPick')
    if (pick.options.length !== maps.length + 1) {
      pick.replaceChildren(new Option('No map', ''), ...maps.map((p) => new Option(p, p)))
      pick.value = state.mapPath ?? ''
    }
  }

  async function openPath(path) {
    if (path.endsWith('.px') && !confirmDiscard()) return
    const r = await fetch(`/api/file?path=${encodeURIComponent(path)}`)
    if (!r.ok) return alert(await r.text())
    const text = await r.text()
    if (path.endsWith('.pxmap')) return openMap(text, path)
    load(path.split('/').pop(), text, path)
    renderFiles()
  }

  async function openMap(text, path = null) {
    state.mapPath = path
    $('mapText').value = text
    try {
      await fetchMapAssets(PX.parsePxmap(text))
    } catch {
      // A broken map shows its message in renderMap.
    }
    if (path) $('mapPick').value = path
    renderMap()
    renderFiles()
  }

  const confirmDiscard = () => state.text === state.saved || confirm('Discard the unsaved changes?')

  async function openLocal(files) {
    const list = [...files]
    let first = null
    for (const f of list) {
      const text = await f.text()
      if (f.name.endsWith('.pxmap')) await openMap(text)
      else {
        state.texts.set(f.name.replace(/\.px$/, ''), text)
        first ??= { name: f.name, text }
      }
    }
    if (first && confirmDiscard()) load(first.name, first.text)
    renderMap()
  }

  function download(name, text, type) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type }))
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  async function save() {
    if (SERVER && state.path) {
      const r = await fetch(`/api/file?path=${encodeURIComponent(state.path)}`, {
        method: 'PUT',
        body: state.text,
      })
      const answer = await r.json().catch(() => ({ message: 'no answer' }))
      if (!r.ok) return alert(answer.message)
      state.saved = state.text
      $('status').textContent = answer.message
    } else {
      download(state.name, state.text, 'text/plain')
      state.saved = state.text
    }
    if (doc.id) state.texts.set(doc.id, state.text)
    renderTitle()
  }

  function renderTitle() {
    const dirty = state.text !== state.saved
    $('fileName').textContent = (state.path ?? state.name) + (dirty ? ' •' : '')
    document.title = `${dirty ? '• ' : ''}${state.name} · Pixel editor`
  }

  // ---- wiring -----------------------------------------------------------------------

  function renderAll() {
    renderTitle()
    renderCanvas()
    renderLegend()
    renderPreviews()
    renderFrames()
    renderProblems()
    renderClips()
    renderMap()
  }

  const undo = () => {
    if (!state.undo.length) return
    state.redo.push(state.text)
    setText(state.undo.pop(), { record: false })
  }
  const redo = () => {
    if (!state.redo.length) return
    state.undo.push(state.text)
    setText(state.redo.pop(), { record: false })
  }

  function uniqueName(base) {
    const names = new Set(doc.frames.map((f) => f.name))
    const stem = base.replace(/-\d+$/, '')
    for (let i = 2; ; i++) if (!names.has(`${stem}-${i}`)) return `${stem}-${i}`
  }

  $('addFrame').onclick = () => {
    const f = doc.frames[state.frame]
    if (!f) return
    const first = f.name ?? 'frame-1'
    const name = uniqueName(f.name ?? 'frame-1')
    setText(PX.insertFrame(state.text, state.frame, name, frameRows(), first))
    state.frame++
    renderAll()
  }
  $('deleteFrame').onclick = () => {
    if (doc.frames.length < 2 || !confirm(`Delete frame ${doc.frames[state.frame].name}?`)) return
    setText(PX.deleteFrame(state.text, state.frame))
  }
  $('renameFrame').onclick = () => {
    const f = doc.frames[state.frame]
    const name = f?.name && prompt('Frame name (kebab-case); clips follow:', f.name)
    if (name && name !== f.name) setText(PX.renameFrame(state.text, state.frame, name.trim()))
  }
  $('new').onclick = () => {
    if (!confirmDiscard()) return
    const id = prompt('Asset id (kebab-case, ends in -pixel):', 'objects-new-thing-pixel')
    if (!id) return
    const grid = PX.parseGrid(prompt('Grid (WxH):', '16x16') ?? '') ?? [16, 16]
    const names = Object.keys(PALETTES).filter((p) => p !== 'moss-4')
    const palette = prompt(`Palette (${names.join(', ')}):`, names[0]) ?? names[0]
    load(`${id}.px`, NEW_TEXT(id, grid[0], grid[1], palette), SERVER ? `${id}.px` : null)
    state.saved = ''
    renderTitle()
  }
  $('open').onclick = () => $('openInput').click()
  $('openInput').onchange = (e) => openLocal(e.target.files).then(() => (e.target.value = ''))
  $('save').onclick = save
  $('saveSvg').onclick = () => {
    if (!doc.result.svg) return alert('Fix the errors first: no SVG yet.')
    download(`${doc.id}.svg`, doc.result.svg, 'image/svg+xml')
  }
  $('undo').onclick = undo
  $('redo').onclick = redo
  document
    .querySelectorAll('[data-tool]')
    .forEach((b) => (b.onclick = () => setTool(b.dataset.tool)))
  document.querySelectorAll('[data-lock]').forEach(
    (el) =>
      (el.onchange = () => {
        state.lock[el.dataset.lock] = el.checked
        renderCanvas()
      }),
  )
  for (const id of ['onion', 'grid', 'guides']) $(id).onchange = renderCanvas
  $('view').replaceChildren(
    new Option('Original colours', 'original'),
    ...Object.values(PALETTES)
      .filter((p) => p.swatches.length === 1 && Object.keys(p.swatches[0].tones ?? {}).length === 3)
      .map((p) => new Option(p.id, p.id)),
  )
  $('view').onchange = (e) => {
    state.view = e.target.value
    renderAll()
  }
  $('zoom').replaceChildren(
    new Option('Fit', '0'),
    ...[2, 4, 6, 8, 12, 16, 24, 32].map((z) => new Option(`${z}×`, String(z))),
  )
  $('zoom').onchange = (e) => {
    state.zoom = Number(e.target.value)
    renderCanvas()
  }
  $('clip').onchange = (e) => {
    state.clip = e.target.value
    drawPlayer(0)
  }
  $('play').onclick = togglePlay
  $('fps').onchange = () => {
    if (state.playing) {
      togglePlay()
      togglePlay()
    }
  }
  $('mapAnimate').onchange = animateMap
  $('mapPick').onchange = (e) => (e.target.value ? openPath(e.target.value) : openMap(''))
  $('mapText').oninput = () => renderMap()
  $('filter').oninput = renderFiles

  let typing = null
  $('source').addEventListener('input', () => {
    const before = state.text
    clearTimeout(typing)
    typing = setTimeout(() => {
      state.undo.push(before)
      state.redo = []
      setText($('source').value, { record: false, keepSource: true })
    }, 150)
  })

  document.addEventListener('keydown', (e) => {
    const typingInField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault()
      save()
      return
    }
    if (typingInField) return
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      redo()
    } else if (mod) return
    else if (e.key === '[' || e.key === ']') {
      const n = doc.frames.length
      state.frame = (state.frame + (e.key === ']' ? 1 : n - 1)) % n
      renderAll()
    } else if (e.key === ' ') {
      e.preventDefault()
      togglePlay()
    } else {
      const tool = { b: 'pencil', e: 'erase', f: 'fill', i: 'pick' }[e.key.toLowerCase()]
      if (tool) setTool(tool)
      else if (e.key.toLowerCase() === 'o') {
        $('onion').checked = !$('onion').checked
        renderCanvas()
      } else if (e.key.toLowerCase() === 'g') {
        $('grid').checked = !$('grid').checked
        renderCanvas()
      }
    }
  })
  document.addEventListener('dragover', (e) => e.preventDefault())
  document.addEventListener('drop', (e) => {
    e.preventDefault()
    if (e.dataTransfer?.files?.length) openLocal(e.dataTransfer.files)
  })
  window.addEventListener('beforeunload', (e) => {
    if (state.text !== state.saved) e.preventDefault()
  })
  window.addEventListener('resize', () => state.zoom || renderCanvas())

  setTool('pencil')
  if (SERVER) $('filesPanel').classList.remove('hidden')
  const first = Object.keys(PALETTES).find((p) => p !== 'moss-4') ?? 'meadow-24'
  load('objects-new-thing-pixel.px', NEW_TEXT('objects-new-thing-pixel', 16, 16, first))
  refreshFiles().catch((e) => ($('status').textContent = `File list: ${e.message}`))
  // For tests: the page's state and text.
  window.pxEditor = {
    get text() {
      return state.text
    },
    get frame() {
      return state.frame
    },
    load,
    openMap,
  }
})()
