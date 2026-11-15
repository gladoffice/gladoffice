// SPDX-License-Identifier: Apache-2.0
// The shader backgrounds' runtime (docs/spec/motion.md, 9.14): a preset's fragment shader on
// a canvas over its shape, drawn for the step's clock, and the still frame static exports
// show. A runtime piece of its own: an HTML export carries it only when a page uses it.

/** what the runtime draws: compiled from a preset (shader-presets.ts shaderPlan) */
export interface ShaderPlan {
  /** the preset */
  p: string
  /** its fragment shader (never a document's: the preset's own) */
  f: string
  /** four colours as twelve numbers 0–1 */
  c: number[]
  /**
   * a website's: the colours in its other scheme (`od`: the dark one), drawn while the page
   * shows that scheme (docs/spec/editors/design-styles.md, Light and dark colours)
   */
  o?: number[]
  od?: boolean
  /** intensity 0–1, speed 0.25–4 */
  i: number
  s: number
  /** ms into the loop the still frame shows and the loop starts at */
  st: number
  /** the period, ms */
  d: number
  /** the periods it plays (a bounded loop, docs/spec/motion.md, 1.5); absent: endless */
  r?: number
  /** the noise domain's offset from the element's id */
  sd: [number, number]
  /** the outline the canvas is clipped to (px), when the shape is not a rectangle */
  k?: string
}

export interface ShaderRuntime {
  /** the shader's phase (0–1) `t` ms into its loop */
  phase(plan: ShaderPlan, t: number): number
  /**
   * A canvas over `el` drawing the shader for the step's clock, `local` ms into it: the
   * clock is a Web Animation on the canvas (the player pauses, seeks and cancels it); `u`
   * takes the canvas away. Nothing when WebGL is missing or the shader does not compile.
   */
  mount(
    el: HTMLElement,
    plan: ShaderPlan,
    local: number,
    paused: boolean,
  ): { a: Animation[]; u: () => void }
  /** the frame `t` ms into the loop (default: the still) as a JPEG data URL, or null */
  still(plan: ShaderPlan, w: number, h: number, t?: number): string | null
}

/**
 * The shader runtime.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function artboardShader(): ShaderRuntime {
  type GL = WebGLRenderingContext
  type Prog = {
    p: WebGLProgram
    b: WebGLBuffer | null
    a: number
    u: Record<string, WebGLUniformLocation | null>
  }
  const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}'
  const NAMES = ['uRes', 'uPhase', 'uSeed', 'uC0', 'uC1', 'uC2', 'uC3', 'uInt', 'uSpeed', 'uFrames']
  const progs = new WeakMap<GL, Map<string, Prog | null>>()
  const stills = new Map<string, string | null>()
  let shared: { c: HTMLCanvasElement; gl: GL } | null = null

  const phase = (plan: ShaderPlan, t: number) => ((((plan.st + t) / plan.d) % 1) + 1) % 1
  let system: MediaQueryList | null | undefined
  /** the page shows dark: the visitor's `data-theme`, else the system's, as the page's CSS */
  const dark = () => {
    const t = document.documentElement.getAttribute('data-theme')
    if (t) return t === 'dark'
    if (system === undefined)
      system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
    return !!system && system.matches
  }
  /** the colours of the scheme the page shows */
  const colours = (plan: ShaderPlan) =>
    plan.o && typeof document !== 'undefined' && dark() === !!plan.od ? plan.o : plan.c
  /** a context let go at once: browsers keep few and lose the oldest live one */
  const lose = (gl: GL) => {
    const x = gl.getExtension && gl.getExtension('WEBGL_lose_context')
    if (x) x.loseContext()
  }

  function context(canvas: HTMLCanvasElement): GL | null {
    try {
      return canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
      }) as GL | null
    } catch {
      return null
    }
  }

  /** the preset's program on this context, compiled once */
  function program(gl: GL, frag: string): Prog | null {
    let cache = progs.get(gl)
    if (!cache) progs.set(gl, (cache = new Map()))
    if (cache.has(frag)) return cache.get(frag) as Prog | null
    let out: Prog | null = null
    try {
      const shader = (type: number, src: string) => {
        const s = gl.createShader(type)
        if (!s) return null
        gl.shaderSource(s, src)
        gl.compileShader(s)
        if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s
        gl.deleteShader(s)
        return null
      }
      const v = shader(gl.VERTEX_SHADER, VERT)
      const f = shader(gl.FRAGMENT_SHADER, frag)
      const p = v && f ? gl.createProgram() : null
      if (p && v && f) {
        gl.attachShader(p, v)
        gl.attachShader(p, f)
        gl.linkProgram(p)
        if (gl.getProgramParameter(p, gl.LINK_STATUS)) {
          // one triangle over the whole canvas
          const b = gl.createBuffer()
          gl.bindBuffer(gl.ARRAY_BUFFER, b)
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
          const u: Prog['u'] = {}
          for (const n of NAMES) u[n] = gl.getUniformLocation(p, n)
          out = { p, b, a: gl.getAttribLocation(p, 'a'), u }
        }
      }
    } catch {
      out = null
    }
    cache.set(frag, out)
    return out
  }

  function draw(gl: GL, g: Prog, plan: ShaderPlan, w: number, h: number, ph: number) {
    gl.viewport(0, 0, w, h)
    gl.useProgram(g.p)
    gl.bindBuffer(gl.ARRAY_BUFFER, g.b)
    gl.enableVertexAttribArray(g.a)
    gl.vertexAttribPointer(g.a, 2, gl.FLOAT, false, 0, 0)
    const u = g.u
    gl.uniform2f(u.uRes!, w, h)
    gl.uniform1f(u.uPhase!, ph)
    gl.uniform2f(u.uSeed!, plan.sd[0], plan.sd[1])
    const c = colours(plan)
    for (let i = 0; i < 4; i++) gl.uniform3fv(u['uC' + i]!, c.slice(i * 3, i * 3 + 3))
    gl.uniform1f(u.uInt!, plan.i)
    gl.uniform1f(u.uSpeed!, plan.s)
    // film grain's frames: 12 a second, a whole number a period
    gl.uniform1f(u.uFrames!, Math.max(1, Math.round((plan.d / 1000) * 12)))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  return {
    phase,

    mount(el, plan, local, paused) {
      const none = { a: [] as Animation[], u: () => undefined }
      if (typeof document === 'undefined') return none
      const canvas = document.createElement('canvas')
      const gl = context(canvas)
      const g = gl && program(gl, plan.f)
      if (!gl || !g || typeof canvas.animate !== 'function') {
        if (gl) lose(gl)
        return none
      }
      canvas.setAttribute('aria-hidden', 'true')
      canvas.setAttribute('data-motion-shader', plan.p)
      canvas.style.cssText =
        'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none' +
        (plan.k ? ';clip-path:path("' + plan.k + '")' : '')
      el.appendChild(canvas)
      // the clock: an animation that changes nothing, timed as the step
      const clock = canvas.animate([{ opacity: 1 }, { opacity: 1 }], {
        duration: plan.d,
        iterations: plan.r || Infinity,
        delay: -local,
      })
      if (paused) clock.pause()
      let W = 1
      let H = 1
      /** the backing store: the box on screen at the pixel ratio, capped at 2 and 2048 px */
      const size = () => {
        const r = el.getBoundingClientRect()
        const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1)
        const k = Math.min(1, 2048 / Math.max(r.width * dpr, r.height * dpr, 1))
        W = canvas.width = Math.max(1, Math.round(r.width * dpr * k))
        H = canvas.height = Math.max(1, Math.round(r.height * dpr * k))
      }
      size()
      let seen = true
      let last = NaN
      let drawn = colours(plan)
      let at = -Infinity
      let raf = 0
      let dead = false
      const io =
        typeof IntersectionObserver === 'function'
          ? new IntersectionObserver((e) => {
              seen = e[e.length - 1]!.isIntersecting
            })
          : null
      if (io) io.observe(canvas)
      const resized = () => {
        size()
        last = NaN
      }
      if (typeof addEventListener === 'function') addEventListener('resize', resized)
      const stop = () => {
        dead = true
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
        raf = 0
        if (io) io.disconnect()
        if (typeof removeEventListener === 'function') removeEventListener('resize', resized)
      }
      const frame = (now: number) => {
        raf = 0
        if (dead) return
        const t = clock.currentTime
        if (t === null || clock.playState === 'idle' || clock.playState === 'finished') return stop()
        const n = local + Number(t)
        // at most 30 frames a second, none off screen or in a hidden tab
        const hidden = typeof document !== 'undefined' && document.hidden
        // a new time, or the visitor switched the scheme
        if (seen && !hidden && (n !== last || colours(plan) !== drawn) && now - at >= 33) {
          if (gl.isContextLost()) return stop()
          draw(gl, g, plan, W, H, phase(plan, n))
          last = n
          drawn = colours(plan)
          at = now
        }
        raf = requestAnimationFrame(frame)
      }
      // a lost context: the canvas goes, the shape's still frame or gradient shows
      canvas.addEventListener('webglcontextlost', () => {
        stop()
        canvas.remove()
      })
      draw(gl, g, plan, W, H, phase(plan, local))
      last = local
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame)
      return {
        a: [clock],
        u: () => {
          stop()
          canvas.remove()
          lose(gl)
        },
      }
    },

    still(plan, w, h, t = 0) {
      // at most 2048 px on the long side, in steps of 128 px
      const k = Math.min(1, 2048 / Math.max(w, h, 1))
      const q = (n: number) => Math.max(128, Math.ceil((n * k) / 128 - 1e-6) * 128)
      const W = q(w)
      const H = q(h)
      const key = [
        plan.p,
        colours(plan).join(),
        plan.i,
        plan.s,
        plan.st,
        plan.d,
        plan.sd.join(),
        W,
        H,
        t,
      ].join('|')
      if (stills.has(key)) return stills.get(key) as string | null
      let url: string | null = null
      try {
        if (shared && shared.gl.isContextLost()) shared = null
        if (!shared && typeof document !== 'undefined') {
          const c = document.createElement('canvas')
          const gl = context(c)
          if (gl) shared = { c, gl }
        }
        const g = shared && program(shared.gl, plan.f)
        if (shared && g) {
          shared.c.width = W
          shared.c.height = H
          draw(shared.gl, g, plan, W, H, phase(plan, t))
          url = shared.c.toDataURL('image/jpeg', 0.92) || null
        }
      } catch {
        url = null
      }
      if (stills.size >= 24) stills.delete(stills.keys().next().value as string)
      stills.set(key, url)
      return url
    },
  }
}

/** the runtime's source, embedded in exported HTML when a page has a shader background */
export const SHADER_SOURCE = artboardShader.toString()
