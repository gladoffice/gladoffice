// SPDX-License-Identifier: Apache-2.0
// Living Photo's runtime (docs/spec/living-photo.md, 3): one shared WebGL1 context draws
// every living picture of a frame, handed to each picture's own canvas. A runtime piece of
// its own, loaded only when a picture is living.
import { components } from './components'
import { nearField } from './near-field'
import type { LivingPlan, LivingRuntime } from './types'

/**
 * The Living Photo runtime.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML (phase
 * 1b), so it must not reference anything outside its own body; `nearField` and `components`
 * are handed in. `K` is reference.ts LIVING_K (a test keeps them equal).
 */
function runtime(nearness: typeof nearField, parts: typeof components): LivingRuntime {
  const K = {
    wave: {
      w: [1.25, 1.7, 2.4, 3.1],
      a: [2.1, 3.3, 5.7, 9.1],
      b: [0.9, -1.4, 2.2, -3.1],
      c: [0, 1.3, 4, 2.2],
      ay: [0.0055, 0.0035, 0.0018, 0.0009],
      ax: [0.003, 0.0022, 0, 0.0012],
      ex: [0.4, 0, 0, 0],
      z0: 0.035,
    },
    ripple: {
      w: [1.9, 2.6, 3.4, 4.3],
      a: [61, 47, 89, 133],
      b: [23, -31, 11, -57],
      c: [0, 1.7, 4.1, 2.9],
      ay: [0.0016, 0.0011, 0.0006, 0.0003],
      ax: [0.0009, 0.001, 0.0006, 0.0002],
      near: 0.35,
    },
    cloud: {
      w: [0.35, 0.55, 0.3, 0.5],
      a: [5, 11, 6, 2],
      b: [2.3, -3.1, 4, 9],
      c: [0, 1, 2, 0],
      m: [0.0045, 0.0025, 0.003, 0.0015],
      drift: 0.03,
    },
    flow: { v: 0.02, w: 0.6, rip: 0.35 },
    water: 0.6,
    edge: [0.1, 0.9],
    horizon: [0.001, 0.02],
    skyFloor: 0.35,
    depthFloor: 0.04,
    push: [0.15, 0.25],
    depth: { shift: 0.03, far: 0.15, fall: 0.06 },
  }
  /** at most this many pictures play live at once (types.ts MAX_LIVE) */
  const MAX_LIVE = 6
  const TAU = Math.PI * 2

  type GL = WebGLRenderingContext
  type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
  type Target = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number }
  type Surface = HTMLCanvasElement | OffscreenCanvas
  type Ctx = {
    c: Surface
    gl: GL
    off: boolean
    lost: boolean
    buf: WebGLBuffer
    pr: Record<'up' | 'blur' | 'sharp' | 'bright' | 'rays' | 'spark' | 'fin', Prog>
    pt: number
    fbs: Map<string, { br: Target; rays: Target; spark: Target }>
    black: WebGLTexture
  }
  type Photo = {
    w: number
    h: number
    tex: WebGLTexture
    up?: { t: WebGLTexture; w: number; h: number } | null
    mask: WebGLTexture
    has: [number, number, number]
    fog: [number, number, number]
    /** a ≤ 512 px copy of the photo and the masks, for the sparkles' weights */
    gw: number
    gh: number
    rgba: Uint8ClampedArray
    /** some of it is see-through */
    alpha: boolean
    m: Uint8ClampedArray | null
    /** the masks as loaded: their alpha is the near/far hint, read only for depth */
    img: ImageBitmap | HTMLImageElement | null
    near?: { t: WebGLTexture; v: Uint8Array }
    sparks: Map<string, { b: WebGLBuffer; n: number }>
  }

  let ctx: Ctx | null = null
  let broken = false
  const photos = new Map<string, Promise<Photo | null>>()
  const stills = new Map<string, Promise<string | null>>()
  const live = new Set<() => void>()

  // ---- small helpers ----------------------------------------------------------------------
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
  /** the loop's phase: whole milliseconds wrap exactly at the period */
  const phase = (plan: LivingPlan, t: number) =>
    ((((plan.st + t) % plan.d) + plan.d) % plan.d) / plan.d
  /** a base angular speed (rad/s) as a whole harmonic of the period */
  const harmonic = (w: number, speed: number, d: number) =>
    Math.max(1, Math.round((w * speed * d) / 1000 / TAU))
  const mulberry32 = (seed: number) => {
    let a = seed | 0
    return () => {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const hash = (s: string) => {
    let h = 0x811c9dc5
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
    return (h >>> 0).toString(36) + s.length
  }
  /** a GLSL float literal */
  const f = (n: number) => (Number.isInteger(n) ? n + '.0' : String(n))
  const surface = (w: number, h: number): Surface => {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  const ctx2d = (c: Surface) =>
    c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null

  // ---- shaders --------------------------------------------------------------------------
  /** Σ over four terms */
  const sum4 = (fn: (i: number) => string) => [0, 1, 2, 3].map(fn).join('+')
  const W = K.wave
  const R = K.ripple
  const C = K.cloud
  const comp = ['x', 'y', 'z', 'w']
  // the motion: uniforms and the displacement fields (no textures: the sparkles' vertex
  // shader uses it too)
  const MOTION = `precision highp float;
const float TAU=${f(TAU)};
uniform vec4 uCr;uniform vec2 uC;uniform float uZ;uniform float uHz;uniform float uPh;
uniform vec3 uHas;uniform vec4 uWk;uniform vec4 uCk;uniform vec4 uWat;uniform float uSw;
float ease(float x){x=clamp(x,0.,1.);return x*x*(3.-2.*x);}
float sm(float a,float b,float x){return ease((x-a)/(b-a));}
vec2 photo(vec2 o){return uCr.xy+(uC+(o-0.5)/uZ)*uCr.zw;}
vec2 outp(vec2 s){return ((s-uCr.xy)/uCr.zw-uC)*uZ+0.5;}
float depth(vec2 s){float d=clamp((s.y-uHz)/max(1.-uHz,1e-3),0.,1.);return uHas.x>0.5?max(d,${f(K.depthFloor)}):d;}
vec2 waterD(vec2 s,out float p0,out float p2,out float d){
d=depth(s);float sc=uWat.z;vec4 p;float g;float dx;float dy;
if(uWat.x<1.5){float Z=1./(d+${f(W.z0)});float X=(s.x-0.5)*Z;
${[0, 1, 2, 3].map((i) => `p.${comp[i]}=(${f(W.a[i]!)}*Z+${f(W.b[i]!)}*X)/sc-TAU*uWk.${comp[i]}*uPh+${f(W.c[i]!)};`).join('')}
dy=${sum4((i) => `${f(W.ay[i]!)}*sin(p.${comp[i]})`)};
dx=${sum4((i) => `${f(W.ax[i]!)}*cos(p.${comp[i]}+${f(W.ex[i]!)})`)};g=d;}
else{${[0, 1, 2, 3].map((i) => `p.${comp[i]}=(${f(R.a[i]!)}*s.y+${f(R.b[i]!)}*s.x)/sc-TAU*uWk.${comp[i]}*uPh+${f(R.c[i]!)};`).join('')}
dy=${sum4((i) => `${f(R.ay[i]!)}*sin(p.${comp[i]})`)};
dx=${sum4((i) => `${f(R.ax[i]!)}*cos(p.${comp[i]})`)};
g=${f(R.near)}+${f(1 - R.near)}*d;if(uWat.x>2.5)g*=${f(K.flow.rip)};}
p0=p.x;p2=p.z;return vec2(dx,dy)*g*uWat.y;}
vec2 cloudD(vec2 s){
${[0, 1, 2, 3].map((i) => `float c${i}=${f(C.m[i]!)}*sin(${f(C.a[i]!)}*s.y+${f(C.b[i]!)}*s.x-TAU*uCk.${comp[i]}*uPh+${f(C.c[i]!)});`).join('')}
return vec2(c0+c1,c2+c3);}
`
  const COLOUR = `${MOTION}
uniform sampler2D uBig;uniform sampler2D uMask;uniform vec2 uRes;uniform vec2 uSun;
uniform vec3 uCl;uniform vec3 uFl;uniform vec2 uFv;uniform float uGlow;uniform float uCrest;
uniform float uFog;uniform vec3 uFogC;uniform sampler2D uNear;
vec2 sway(vec2 s){if(uSw==0.)return s;vec2 a=s;for(int i=0;i<3;i++)a.x=s.x-uSw*texture2D(uNear,a).r;
a.x=1.-abs(1.-abs(a.x));return a;}
vec3 weights(vec2 s){vec3 m=texture2D(uMask,s).rgb;float alt=pow(clamp((uHz-s.y)/max(uHz,1e-3),0.,1.),0.8);
return vec3(uHas.x>0.5?sm(${f(K.edge[0]!)},${f(K.edge[1]!)},m.r):sm(uHz+${f(K.horizon[0]!)},uHz+${f(K.horizon[1]!)},s.y),
uHas.y>0.5?sm(${f(K.edge[0]!)},${f(K.edge[1]!)},m.g)*(${f(K.skyFloor)}+${f(1 - K.skyFloor)}*alt):alt,
uHas.z>0.5?sm(${f(K.edge[0]!)},${f(K.edge[1]!)},m.b):0.);}
vec2 sunOut(){return outp(uSun);}
vec3 pix(vec2 m,vec2 s){vec4 c=texture2D(uBig,m);if(c.a<0.01)c=texture2D(uBig,s);return c.rgb/max(c.a,0.01);}
vec3 baseColor(vec2 o){
vec2 s=sway(photo(o));vec3 w=weights(s);float wm=w.x;float sk=w.y;float k=1.-w.z;
float p0=0.;float p2=0.;float d=0.;
vec2 wd=uWat.x>0.5?waterD(s,p0,p2,d):vec2(0.);
vec2 cd=uCl.x>0.?cloudD(s)*uCl.x:vec2(0.);
vec2 m=s+(wd*wm+cd*sk*(1.-wm))*k;
if(uHas.z>0.5)m=mix(m,s,sm(${f(K.edge[0]!)},${f(K.edge[1]!)},texture2D(uMask,m).b));
vec3 col;
if(uFl.x>0.5){vec2 v=(uFv*wm+vec2(uCl.y,0.)*sk*(1.-wm))*k;float a=fract(uFl.y*uPh);float b=fract(a+0.5);
col=mix(pix(m-v*(a-0.5),s),pix(m-v*(b-0.5),s),abs(2.*a-1.));}
else col=pix(m,s);
float crest=pow(clamp(sin(p0)*0.6+sin(p2)*0.4,0.,1.),3.)*wm*d*uCrest*k;
col+=crest*clamp((col.r-col.b)*2.,0.,1.)*vec3(0.10,0.05,0.0);
if(uGlow>0.){float u=max(uRes.x,uRes.y)/1920.;vec2 q=(o-sunOut())*uRes/u;float r2=dot(q,q);
float gl=(exp(-r2/(2.*38.*38.))*0.55+exp(-r2/(2.*160.*160.))*0.22+exp(-r2/(2.*520.*520.))*0.08)*uGlow;
float st=exp(-(q.y*q.y)/(2.*3.5*3.5))*exp(-abs(q.x)/520.)*0.35*uGlow;
gl*=0.45+0.55*sm(-0.02,0.,outp(vec2(0.,uHz)).y-o.y+0.004);
col+=gl*vec3(1.,0.62,0.28)+st*vec3(1.,0.75,0.45);}
if(uFog>0.){float b=exp(-abs(s.y-uHz)/0.07)*(s.y>uHz?1.:0.6);
col=mix(col,uFogC,clamp(uFog*0.55*b*k*(0.85+0.15*sin(TAU*uPh+s.x*6.)),0.,1.));}
return col;}
`
  const VS_QUAD = 'attribute vec2 aP;void main(){gl_Position=vec4(aP,0.,1.);}'
  // one-time: ×2 Catmull-Rom, then an unsharp mask (σ 2, 0.35)
  const FS_UP = `precision highp float;uniform sampler2D uSrc;uniform vec2 uSrcRes;uniform vec2 uOutRes;
vec4 cr(float t){float t2=t*t;float t3=t2*t;return vec4(-0.5*t3+t2-0.5*t,1.5*t3-2.5*t2+1.,-1.5*t3+2.*t2+0.5*t,0.5*t3-0.5*t2);}
void main(){vec2 p=gl_FragCoord.xy/uOutRes*uSrcRes-0.5;vec2 fr=fract(p);vec2 i=floor(p);
vec4 wx=cr(fr.x);vec4 wy=cr(fr.y);vec4 acc=vec4(0.);
for(int y=0;y<4;y++){for(int x=0;x<4;x++){vec2 c=clamp(i+vec2(float(x)-1.,float(y)-1.),vec2(0.),uSrcRes-1.);
acc+=texture2D(uSrc,(c+0.5)/uSrcRes)*wx[x]*wy[y];}}
gl_FragColor=clamp(acc,0.,1.);}`
  const FS_BLUR = `precision highp float;uniform sampler2D uSrc;uniform vec2 uRes;uniform vec2 uDir;
void main(){vec2 uv=gl_FragCoord.xy/uRes;vec4 a=vec4(0.);float ws=0.;
for(int i=-6;i<=6;i++){float w=exp(-float(i*i)/8.);a+=texture2D(uSrc,uv+uDir*float(i)/uRes)*w;ws+=w;}
gl_FragColor=a/ws;}`
  const FS_SHARP = `precision highp float;uniform sampler2D uA;uniform sampler2D uB;uniform vec2 uRes;
void main(){vec2 uv=gl_FragCoord.xy/uRes;vec4 a=texture2D(uA,uv);vec4 b=texture2D(uB,uv);
gl_FragColor=clamp(a+0.35*(a-b),0.,1.);}`
  // per frame: the bright pass and the god rays at ¼, the sparkles, the composite
  const FS_BRIGHT = `${COLOUR}uniform vec2 uLo;
void main(){vec2 o0=gl_FragCoord.xy/uLo;vec2 h=0.25/uLo;
vec3 c=(baseColor(o0+vec2(-h.x,-h.y))+baseColor(o0+vec2(h.x,-h.y))+baseColor(o0+vec2(-h.x,h.y))+baseColor(o0+h))*0.25;
float br=clamp(((c.r+c.g+c.b)/3.-0.62)*2.2,0.,1.)*step(o0.y,sunOut().y+0.01);
gl_FragColor=vec4(br,0.,0.,1.);}`
  const FS_RAYS = `precision highp float;uniform sampler2D uBr;uniform vec2 uLo;uniform vec2 uSunO;
void main(){vec2 x=gl_FragCoord.xy;vec2 c=uSunO*uLo;float acc=0.;
for(int j=0;j<24;j++){float fj=float(j)/24.;vec2 p=(c+(x-c)/(1.-0.55*fj))/uLo;
acc+=texture2D(uBr,p).r*step(0.,p.x)*step(p.x,1.)*step(0.,p.y)*step(p.y,1.)*(1.-fj);}
gl_FragColor=vec4(acc/24.,0.,0.,1.);}`
  const VS_SPARK = `${MOTION}
attribute vec2 aPos;attribute vec4 aPWA;uniform vec2 uRes;uniform float uSize;uniform float uRide;varying float vTw;
void main(){float tw=pow(max(0.,sin(TAU*aPWA.y*uPh+aPWA.x)),10.)*aPWA.z;
vec2 s=aPos;if(uRide>0.5){float p0;float p2;float d;s-=waterD(s,p0,p2,d);}s.x+=uSw*aPWA.w;
vec2 px=floor(outp(s)*uRes)+0.5;vTw=tw;
gl_Position=tw<0.03?vec4(2.,2.,2.,1.):vec4(px/uRes*2.-1.,0.,1.);gl_PointSize=uSize;}`
  const FS_SPARK = `precision highp float;varying float vTw;uniform float uSize;uniform float uK;
void main(){vec2 q=(gl_PointCoord-0.5)*uSize/uK;
float lx=max(0.,1.-abs(q.y)*uK);float ly=max(0.,1.-abs(q.x)*uK);
float star=max(exp(-abs(q.x)/2.5)*lx,exp(-abs(q.y)/2.5)*ly);float g=exp(-dot(q,q)/(2.*1.2*1.2));
gl_FragColor=vec4(vec3(max(star*0.6,g)*vTw),1.);}`
  // a see-through photo keeps its outline: its alpha where it lies, whatever moves inside,
  // since the photo itself shows under the canvas
  const FS_FINAL = `${COLOUR}uniform sampler2D uRays;uniform sampler2D uSpark;uniform vec2 uSh;uniform float uRayI;
uniform float uSpk;uniform vec3 uGrade;uniform float uFrame;
vec2 h22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
float gn(vec2 c){vec2 a=h22(c+uFrame*17.31);vec2 b=h22(c+uFrame*17.31+91.7);return (a.x+a.y+b.x+b.y-2.)*1.732;}
float grain(vec2 px){vec2 g=px/2.-0.5;vec2 i=floor(g);vec2 fr=fract(g);
return mix(mix(gn(i),gn(i+vec2(1,0)),fr.x),mix(gn(i+vec2(0,1)),gn(i+vec2(1,1)),fr.x),fr.y);}
void main(){vec2 o=vec2(gl_FragCoord.x/uRes.x,1.-gl_FragCoord.y/uRes.y);vec3 col=baseColor(o);
if(uRayI>0.){vec2 q=o*uRes-sunOut()*uRes;float ang=atan(q.y,q.x);
col+=texture2D(uRays,o).r*(0.75+0.25*sin(ang*23.+uSh.x)*sin(ang*9.-uSh.y))*uRayI*vec3(1.,0.55,0.25);}
if(uSpk>0.)col+=texture2D(uSpark,o).rgb*vec3(1.,0.9,0.7)*uSpk;
if(uGrade.x>0.){col=max(col,0.);col=col/(1.+col*0.18)*1.12;col+=((col.r+col.g+col.b)/3.-0.5)*0.06;
vec2 v=o-0.5;col*=1.-uGrade.y*pow(clamp((v.x*v.x*1.2+v.y*v.y*1.6)*2.2,0.,1.),1.4);
col+=grain(o*uRes*(1920./max(uRes.x,uRes.y)))*uGrade.z;}
float al=texture2D(uBig,uCr.xy+o*uCr.zw).a;gl_FragColor=vec4(clamp(col,0.,1.)*al,al);}`

  // ---- the context ------------------------------------------------------------------------
  function link(gl: GL, vs: string, fs: string): Prog | null {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)
      if (!s) return null
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null
    }
    const v = sh(gl.VERTEX_SHADER, vs)
    const fr = sh(gl.FRAGMENT_SHADER, fs)
    const p = v && fr && gl.createProgram()
    if (!p || !v || !fr) return null
    gl.attachShader(p, v)
    gl.attachShader(p, fr)
    gl.bindAttribLocation(p, 0, 'aP')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null
    const u: Prog['u'] = {}
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i)
      if (a) u[a.name] = gl.getUniformLocation(p, a.name)
    }
    return { p, u }
  }

  function texture(gl: GL, w: number, h: number, data?: TexImageSource | null): WebGLTexture {
    const t = gl.createTexture() as WebGLTexture
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    return t
  }
  function target(gl: GL, w: number, h: number): Target {
    const t = texture(gl, w, h)
    const fb = gl.createFramebuffer() as WebGLFramebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    return { t, f: fb, w, h }
  }
  function drop(gl: GL, x: Target) {
    gl.deleteTexture(x.t)
    gl.deleteFramebuffer(x.f)
  }

  /** the shared context, made once; null without WebGL or when a shader does not compile */
  function context(): Ctx | null {
    if (ctx && !ctx.lost) return ctx
    if (broken) return null
    ctx = null
    try {
      const c = surface(1, 1)
      const off = typeof OffscreenCanvas === 'function' && c instanceof OffscreenCanvas
      const gl = c.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
      }) as GL | null
      if (!gl) {
        broken = true
        return null
      }
      const pr = {
        up: link(gl, VS_QUAD, FS_UP),
        blur: link(gl, VS_QUAD, FS_BLUR),
        sharp: link(gl, VS_QUAD, FS_SHARP),
        bright: link(gl, VS_QUAD, FS_BRIGHT),
        rays: link(gl, VS_QUAD, FS_RAYS),
        spark: link(gl, VS_SPARK, FS_SPARK),
        fin: link(gl, VS_QUAD, FS_FINAL),
      }
      if (Object.values(pr).some((p) => !p)) {
        broken = true
        return null
      }
      const buf = gl.createBuffer() as WebGLBuffer
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null
      const black = texture(gl, 1, 1)
      const made: Ctx = {
        c,
        gl,
        off,
        lost: false,
        buf,
        pr: pr as Ctx['pr'],
        pt: range ? range[1]! : 1,
        fbs: new Map(),
        black,
      }
      ;(c as EventTarget).addEventListener('webglcontextlost', () => {
        made.lost = true
        photos.clear()
        stills.clear()
      })
      return (ctx = made)
    } catch {
      broken = true
      return null
    }
  }

  function quad(
    c: Ctx,
    prog: Prog,
    to: Target | null,
    w: number,
    h: number,
    set: (u: Prog['u']) => void,
  ) {
    const gl = c.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null)
    gl.viewport(0, 0, w, h)
    gl.useProgram(prog.p)
    gl.bindBuffer(gl.ARRAY_BUFFER, c.buf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    set(prog.u)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  function bind(
    gl: GL,
    unit: number,
    t: WebGLTexture,
    at: WebGLUniformLocation | null | undefined,
  ) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    if (at) gl.uniform1i(at, unit)
  }

  // ---- photos -----------------------------------------------------------------------------
  async function image(src: string): Promise<ImageBitmap | HTMLImageElement> {
    if (typeof Image === 'function' && typeof document !== 'undefined') {
      const img = new Image()
      img.src = src
      await img.decode()
      return img
    }
    // a bitmap ignores UNPACK_PREMULTIPLY_ALPHA_WEBGL
    return createImageBitmap(await (await fetch(src)).blob(), { premultiplyAlpha: 'premultiply' })
  }
  /** `img` drawn at w × h on a 2D surface */
  function scaled(img: CanvasImageSource, w: number, h: number, smooth = true) {
    const s = surface(w, h)
    const x = ctx2d(s)
    if (!x) throw new Error('2d')
    x.imageSmoothingEnabled = smooth
    x.drawImage(img, 0, 0, w, h)
    return { s, x }
  }
  const sizeOf = (img: ImageBitmap | HTMLImageElement) =>
    'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height]

  async function loadPhoto(plan: LivingPlan): Promise<Photo | null> {
    const c = context()
    if (!c) return null
    const img = await image(plan.src)
    const mimg = plan.m ? await image(plan.m).catch(() => null) : null
    if (c.lost) return null
    const gl = c.gl
    const [iw, ih] = sizeOf(img) as [number, number]
    const k = Math.min(1, 2048 / Math.max(iw, ih, 1))
    const w = Math.max(1, Math.round(iw * k))
    const h = Math.max(1, Math.round(ih * k))
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    const tex = texture(gl, w, h, k === 1 ? img : (scaled(img, w, h).s as TexImageSource))
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    // the weights' grid
    const g = Math.min(1, 512 / Math.max(w, h))
    const gw = Math.max(1, Math.round(w * g))
    const gh = Math.max(1, Math.round(h * g))
    const rgba = scaled(img, gw, gh).x.getImageData(0, 0, gw, gh).data
    let alpha = false
    for (let i = 3; i < rgba.length && !alpha; i += 4) alpha = rgba[i]! < 255
    let m: Uint8ClampedArray | null = null
    const has: [number, number, number] = [0, 0, 0]
    let mask = c.black
    if (mimg) {
      m = scaled(mimg, gw, gh).x.getImageData(0, 0, gw, gh).data
      for (let i = 0; i < m.length; i += 4)
        for (let j = 0; j < 3; j++) if (m[i + j]! > 24) has[j] = 1
      mask = texture(gl, 1, 1, mimg)
    }
    // the fog's colour: the band about the horizon, lightened
    const fog: [number, number, number] = [0, 0, 0]
    let n = 0
    const y0 = Math.floor(clamp(plan.hz - 0.03, 0, 1) * (gh - 1))
    const y1 = Math.ceil(clamp(plan.hz + 0.03, 0, 1) * (gh - 1))
    for (let y = y0; y <= y1; y++)
      for (let x = 0; x < gw; x++, n++)
        for (let j = 0; j < 3; j++) fog[j]! += rgba[(y * gw + x) * 4 + j]! / 255
    for (let j = 0; j < 3; j++) fog[j] = (fog[j]! / Math.max(1, n)) * 0.65 + 0.35
    return { w, h, tex, mask, has, fog, gw, gh, rgba, alpha, m, img: mimg, sparks: new Map() }
  }

  /** the ×2 Catmull-Rom copy with its unsharp mask, made the first time the output is larger */
  function upsampled(c: Ctx, p: Photo) {
    if (p.up !== undefined) return p.up
    const gl = c.gl
    const max = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
    const s = Math.min(2, max / Math.max(p.w, p.h))
    if (s <= 1) return (p.up = null)
    const w = Math.round(p.w * s)
    const h = Math.round(p.h * s)
    const a = target(gl, w, h)
    const b = target(gl, w, h)
    const d = target(gl, w, h)
    quad(c, c.pr.up, a, w, h, (u) => {
      bind(gl, 0, p.tex, u.uSrc)
      gl.uniform2f(u.uSrcRes!, p.w, p.h)
      gl.uniform2f(u.uOutRes!, w, h)
    })
    for (const [from, to, dir] of [
      [a, b, [1, 0]],
      [b, d, [0, 1]],
    ] as const)
      quad(c, c.pr.blur, to, w, h, (u) => {
        bind(gl, 0, from.t, u.uSrc)
        gl.uniform2f(u.uRes!, w, h)
        gl.uniform2f(u.uDir!, dir[0], dir[1])
      })
    quad(c, c.pr.sharp, b, w, h, (u) => {
      bind(gl, 0, a.t, u.uA)
      bind(gl, 1, d.t, u.uB)
      gl.uniform2f(u.uRes!, w, h)
    })
    gl.deleteFramebuffer(b.f)
    drop(gl, a)
    drop(gl, d)
    return (p.up = { t: b.t, w, h })
  }

  /** the photo's nearness, made the first time a plan has depth */
  function near(c: Ctx, p: Photo, plan: LivingPlan) {
    if (p.near) return p.near
    const gl = c.gl
    const { gw, gh, m, has } = p
    // not interpolated: a hint is an exact value
    const hint = p.img && scaled(p.img, gw, gh, false).x.getImageData(0, 0, gw, gh).data
    p.img = null
    const v = nearness(parts, gw, gh, plan.hz, m, has, hint, p.alpha ? p.rgba : null, K.depth)
    const t = texture(gl, 1, 1)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, p.gw, p.gh, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, v)
    return (p.near = { t, v })
  }

  /**
   * The sparkles of a plan: weighted by brightness × warmth in the water (or, without a
   * water layer, by brightness in the sky: stars), never in the freeze mask; placed by
   * mulberry32(seed). Six floats each: x, y, phase offset, harmonic, strength, nearness.
   */
  function sparkles(c: Ctx, p: Photo, plan: LivingPlan) {
    const n = plan.l.sparkle ? plan.l.sparkle.count : 0
    const water = !!plan.l.water
    const nr = plan.l.depth ? near(c, p, plan).v : null
    const key = [plan.sd, n, plan.d, water, plan.hz, !!nr].join()
    const hit = p.sparks.get(key)
    if (hit) return hit
    const { gw, gh, rgba, m } = p
    const wt = new Float32Array(gw * gh)
    const sm = (x: number) => clamp((x / 255 - 0.1) / 0.8, 0, 1)
    let gold = 0
    for (let i = 0, y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++, i++) {
        const r = rgba[i * 4]! / 255
        const gg = rgba[i * 4 + 1]! / 255
        const b = rgba[i * 4 + 2]! / 255
        const lum = (r + gg + b) / 3
        const fz = m && p.has[2] ? sm(m[i * 4 + 2]!) : 0
        if (water) {
          const wm = m && p.has[0] ? sm(m[i * 4]!) : y / gh > plan.hz + 0.006 ? 1 : 0
          const g = clamp((r - b) * 1.6, 0, 1) * clamp((lum - 0.25) * 2.5, 0, 1) * wm * (1 - fz)
          wt[i] = g * g
          gold += wt[i]!
        } else {
          const sk = m && p.has[1] ? sm(m[i * 4 + 1]!) : y / gh < plan.hz ? 1 : 0
          wt[i] = sk * (1 - fz) * (Math.max(0, lum - 0.35) ** 2 + 0.002)
        }
      }
    // a cool picture: the bright water instead
    if (water && gold < 1e-6)
      for (let i = 0, y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++, i++) {
          const wm = m && p.has[0] ? sm(m[i * 4]!) : y / gh > plan.hz + 0.006 ? 1 : 0
          const lum = (rgba[i * 4]! + rgba[i * 4 + 1]! + rgba[i * 4 + 2]!) / 765
          wt[i] = wm * (m && p.has[2] ? 1 - sm(m[i * 4 + 2]!) : 1) * lum ** 4
        }
    // the same draw as reference.ts sparklePoints
    const cum = new Float64Array(wt.length)
    let tot = 0
    for (let i = 0; i < wt.length; i++) cum[i] = tot += wt[i]!
    const rnd = mulberry32(plan.sd)
    const arr = new Float32Array(tot > 0 ? n * 6 : 0)
    for (let j = 0; j < arr.length; j += 6) {
      const r = rnd() * tot
      let lo = 0
      let hi = cum.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cum[mid]! < r) lo = mid + 1
        else hi = mid
      }
      arr.set(
        [
          ((lo % gw) + rnd()) / gw,
          (Math.floor(lo / gw) + rnd()) / gh,
          rnd() * TAU,
          (1.5 + 2.5 * rnd()) * 2.2,
          0.4 + 0.6 * rnd(),
          nr ? nr[lo]! / 255 : 0,
        ],
        j,
      )
      arr[j + 3] = harmonic(arr[j + 3]!, 1, plan.d)
    }
    const b = c.gl.createBuffer() as WebGLBuffer
    c.gl.bindBuffer(c.gl.ARRAY_BUFFER, b)
    c.gl.bufferData(c.gl.ARRAY_BUFFER, arr, c.gl.STATIC_DRAW)
    const out = { b, n: arr.length / 6 }
    p.sparks.set(key, out)
    return out
  }

  // ---- one frame --------------------------------------------------------------------------
  function render(c: Ctx, p: Photo, plan: LivingPlan, w: number, h: number, ph: number) {
    const gl = c.gl
    const L = plan.l
    if (c.c.width !== w) c.c.width = w
    if (c.c.height !== h) c.c.height = h
    const key = w + 'x' + h
    let fb = c.fbs.get(key)
    if (!fb) {
      const lw = Math.max(1, Math.round(w / 4))
      const lh = Math.max(1, Math.round(h / 4))
      fb = { br: target(gl, lw, lh), rays: target(gl, lw, lh), spark: target(gl, w, h) }
      c.fbs.set(key, fb)
      if (c.fbs.size > 3) {
        const [oldKey, old] = c.fbs.entries().next().value as [string, typeof fb]
        c.fbs.delete(oldKey)
        drop(gl, old.br)
        drop(gl, old.rays)
        drop(gl, old.spark)
      }
    } else {
      c.fbs.delete(key)
      c.fbs.set(key, fb)
    }
    const cr = plan.cr
    const sun = plan.sun
    const d = plan.d
    // push: in and back, toward the sun
    const e = L.push ? 0.5 - 0.5 * Math.cos(TAU * ph) : 0
    const zMax = 1 + K.push[0]! * (L.push ? L.push.amount : 0)
    const z = 1 + (zMax - 1) * e
    const lim = 0.5 / zMax
    const pull = (v: number, a: number, s: number) =>
      clamp(0.5 + K.push[1]! * ((v - a) / s - 0.5), lim, 1 - lim)
    const cx = 0.5 + e * ((sun ? pull(sun[0], cr[0], cr[2]) : 0.5) - 0.5)
    const cy = 0.5 + e * ((sun ? pull(sun[1], cr[1], cr[3]) : 0.5) - 0.5)
    const sunO = sun
      ? [((sun[0] - cr[0]) / cr[2] - cx) * z + 0.5, ((sun[1] - cr[1]) / cr[3] - cy) * z + 0.5]
      : [0, 0]
    const wat = L.water
    const wset = wat && wat.mode === 'waves' ? K.wave.w : K.ripple.w
    const wk = wset.map((x) => harmonic(x, wat ? wat.speed : 1, d))
    const cl = L.clouds
    const ck = K.cloud.w.map((x) => harmonic(x, cl ? cl.speed : 1, d))
    const flow = wat && wat.mode === 'flow'
    const drift = cl && cl.drift > 0
    const fk = flow
      ? harmonic(K.flow.w, wat.speed, d)
      : drift
        ? Math.max(1, Math.round(cl.speed))
        : 1
    let fv = [0, 0]
    if (flow) {
      const r = ((wat.angle ?? 0) * Math.PI) / 180
      const v = (K.flow.v * wat.amount * wat.scale) / K.water
      fv = [Math.cos(r) * v, Math.sin(r) * v * (p.w / p.h)]
    }
    const pulse = 1 + 0.12 * Math.sin(TAU * 2 * ph) + 0.05 * Math.sin(TAU * ph + 1)
    const big = (w > cr[2] * p.w * 1.001 || h > cr[3] * p.h * 1.001) && upsampled(c, p)
    // before the passes: making it binds a texture
    const nearT = L.depth ? near(c, p, plan).t : c.black
    const sway = L.depth ? L.depth.amount * K.depth.shift * cr[2] * Math.sin(TAU * ph) : 0
    const motion = (u: Prog['u']) => {
      gl.uniform1f(u.uSw!, sway)
      gl.uniform4f(u.uCr!, cr[0], cr[1], cr[2], cr[3])
      gl.uniform2f(u.uC!, cx, cy)
      gl.uniform1f(u.uZ!, z)
      gl.uniform1f(u.uHz!, plan.hz)
      gl.uniform1f(u.uPh!, ph)
      gl.uniform3f(u.uHas!, p.has[0], p.has[1], p.has[2])
      gl.uniform4f(u.uWk!, wk[0]!, wk[1]!, wk[2]!, wk[3]!)
      gl.uniform4f(u.uCk!, ck[0]!, ck[1]!, ck[2]!, ck[3]!)
      gl.uniform4f(
        u.uWat!,
        wat ? ['', 'waves', 'ripples', 'flow'].indexOf(wat.mode) : 0,
        wat ? (wat.amount / K.water) * Math.sqrt(wat.scale) : 0,
        wat ? wat.scale : 1,
        0,
      )
    }
    const colour = (u: Prog['u']) => {
      motion(u)
      bind(gl, 0, big ? big.t : p.tex, u.uBig)
      bind(gl, 1, p.mask, u.uMask)
      bind(gl, 4, nearT, u.uNear)
      gl.uniform2f(u.uRes!, w, h)
      gl.uniform2f(u.uSun!, sun ? sun[0] : 0.5, sun ? sun[1] : 0.5)
      gl.uniform3f(u.uCl!, cl ? cl.amount : 0, drift ? cl.drift * K.cloud.drift : 0, 0)
      gl.uniform3f(u.uFl!, flow || drift ? 1 : 0, fk, 0)
      gl.uniform2f(u.uFv!, fv[0]!, fv[1]!)
      gl.uniform1f(u.uGlow!, L.glow && sun ? (L.glow.amount / 0.5) * pulse : 0)
      gl.uniform1f(u.uCrest!, wat && wat.mode === 'waves' ? 1 : 0)
      gl.uniform1f(u.uFog!, L.fog ? L.fog.amount : 0)
      gl.uniform3f(u.uFogC!, p.fog[0], p.fog[1], p.fog[2])
    }
    gl.disable(gl.BLEND)
    const rays = !!(L.rays && sun)
    if (rays) {
      quad(c, c.pr.bright, fb.br, fb.br.w, fb.br.h, (u) => {
        colour(u)
        gl.uniform2f(u.uLo!, fb.br.w, fb.br.h)
      })
      quad(c, c.pr.rays, fb.rays, fb.rays.w, fb.rays.h, (u) => {
        bind(gl, 0, fb.br.t, u.uBr)
        gl.uniform2f(u.uLo!, fb.br.w, fb.br.h)
        gl.uniform2f(u.uSunO!, sunO[0]!, sunO[1]!)
      })
    }
    const sp = L.sparkle ? sparkles(c, p, plan) : null
    if (sp && sp.n) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb.spark.f)
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      const pr = c.pr.spark
      gl.useProgram(pr.p)
      motion(pr.u)
      const k = Math.max(w, h) / 1920
      gl.uniform2f(pr.u.uRes!, w, h)
      gl.uniform1f(pr.u.uSize!, Math.min(c.pt, Math.max(5, Math.round(21 * k) | 1)))
      gl.uniform1f(pr.u.uK!, k)
      gl.uniform1f(pr.u.uRide!, wat && wat.mode !== 'flow' ? 1 : 0)
      const aPos = gl.getAttribLocation(pr.p, 'aPos')
      const aPWA = gl.getAttribLocation(pr.p, 'aPWA')
      gl.bindBuffer(gl.ARRAY_BUFFER, sp.b)
      gl.disableVertexAttribArray(0)
      gl.enableVertexAttribArray(aPos)
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 24, 0)
      gl.enableVertexAttribArray(aPWA)
      gl.vertexAttribPointer(aPWA, 4, gl.FLOAT, false, 24, 8)
      gl.drawArrays(gl.POINTS, 0, sp.n)
      gl.disableVertexAttribArray(aPos)
      gl.disableVertexAttribArray(aPWA)
      gl.disable(gl.BLEND)
    }
    quad(c, c.pr.fin, null, w, h, (u) => {
      colour(u)
      bind(gl, 2, fb.rays.t, u.uRays)
      bind(gl, 3, fb.spark.t, u.uSpark)
      gl.uniform2f(u.uSh!, TAU * harmonic(0.6, 1, d) * ph, TAU * harmonic(0.4, 1, d) * ph)
      gl.uniform1f(
        u.uRayI!,
        rays ? (0.55 + 0.1 * Math.sin(TAU * harmonic(0.8, 1, d) * ph)) * (L.rays!.amount / 0.4) : 0,
      )
      gl.uniform1f(u.uSpk!, sp && sp.n ? 0.9 * (L.sparkle!.amount / 0.5) : 0)
      const g = L.grade
      gl.uniform3f(
        u.uGrade!,
        g ? 1 : 0,
        g ? (0.38 * g.vignette) / 0.3 : 0,
        g ? (0.018 * g.grain) / 0.15 : 0,
      )
      // the grain bank: twelve frames, a whole function of the phase
      gl.uniform1f(u.uFrame!, Math.floor(ph * Math.round((d / 1000) * 30)) % 12)
    })
  }

  /** the plan's photo, loaded once per source */
  function photo(plan: LivingPlan): Promise<Photo | null> {
    const key =
      plan.src.length + ':' + hash(plan.src) + '|' + (plan.m ? hash(plan.m) : '') + '|' + plan.hz
    let p = photos.get(key)
    if (!p) {
      p = loadPhoto(plan).catch(() => null)
      photos.set(key, p)
    }
    return p
  }

  /** the output size capped at 2048 px on the long side */
  const cap = (w: number, h: number) => {
    const k = Math.min(1, 2048 / Math.max(w, h, 1))
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] as const
  }

  /** draw a frame and take it as a bitmap (the shared surface is cleared by this) */
  async function grab(
    plan: LivingPlan,
    w: number,
    h: number,
    ph: number,
  ): Promise<ImageBitmap | null> {
    const p = await photo(plan)
    const c = context()
    if (!p || !c || c.lost) return null
    render(c, p, plan, w, h, ph)
    return c.off ? (c.c as OffscreenCanvas).transferToImageBitmap() : createImageBitmap(c.c)
  }

  return {
    async prepare(plan) {
      return !!(await photo(plan)) && !!ctx && !ctx.lost
    },

    mount(box, plan, local, paused) {
      const none = { a: [] as Animation[], u: () => undefined }
      if (typeof document === 'undefined' || live.size >= MAX_LIVE || !context()) return none
      const c = ctx as Ctx
      const canvas = document.createElement('canvas')
      if (typeof canvas.animate !== 'function') return none
      const br = c.off
        ? (canvas.getContext('bitmaprenderer') as ImageBitmapRenderingContext | null)
        : null
      const x2 = br ? null : canvas.getContext('2d')
      if (!br && !x2) return none
      canvas.setAttribute('aria-hidden', 'true')
      canvas.setAttribute('data-living-photo', '')
      canvas.style.cssText =
        'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none'
      box.appendChild(canvas)
      // the clock: an animation that changes nothing, timed as the step
      const clock = canvas.animate([{ opacity: 1 }, { opacity: 1 }], {
        duration: plan.d,
        iterations: plan.r || Infinity,
        delay: -local,
      })
      if (paused) clock.pause()
      let w = 1
      let h = 1
      const size = () => {
        const r = box.getBoundingClientRect()
        const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1)
        ;[w, h] = cap(r.width * dpr, r.height * dpr)
        canvas.width = w
        canvas.height = h
      }
      size()
      let ready: Photo | null = null
      let seen = true
      let last = Number.NaN
      let at = -Infinity
      let raf = 0
      let dead = false
      const io =
        typeof IntersectionObserver === 'function'
          ? new IntersectionObserver((en) => {
              seen = en[en.length - 1]!.isIntersecting
            })
          : null
      if (io) io.observe(canvas)
      const resized = () => {
        size()
        last = Number.NaN
      }
      if (typeof addEventListener === 'function') addEventListener('resize', resized)
      const stop = () => {
        dead = true
        live.delete(kill)
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
        raf = 0
        if (io) io.disconnect()
        if (typeof removeEventListener === 'function') removeEventListener('resize', resized)
      }
      const kill = () => {
        stop()
        canvas.remove()
      }
      live.add(kill)
      const draw = (n: number) => {
        if (!ready || c.lost) return
        render(c, ready, plan, w, h, phase(plan, n))
        if (br) br.transferFromImageBitmap((c.c as OffscreenCanvas).transferToImageBitmap())
        else if (x2) {
          x2.clearRect(0, 0, w, h)
          x2.drawImage(c.c as HTMLCanvasElement, 0, 0)
        }
      }
      const tick = (now: number) => {
        raf = 0
        if (dead) return
        // a lost context: the canvas goes, the photo under it shows
        if (c.lost) return kill()
        const t = clock.currentTime
        if (t === null || clock.playState === 'idle' || clock.playState === 'finished')
          return stop()
        const n = local + Number(t)
        const hidden = typeof document !== 'undefined' && document.hidden
        // at most 30 frames a second, none off screen or in a hidden tab
        if (ready && seen && !hidden && n !== last && now - at >= 33) {
          draw(n)
          last = n
          at = now
        }
        raf = requestAnimationFrame(tick)
      }
      photo(plan).then((p) => {
        if (dead || !p) return
        ready = p
        draw(local)
        last = local
      })
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)
      return { a: [clock], u: kill }
    },

    async frame(plan, w, h, t) {
      const [W, H] = cap(w, h)
      return grab(plan, W, H, phase(plan, t))
    },

    still(plan, w, h) {
      const [W, H] = cap(w, h)
      const key =
        hash(JSON.stringify({ ...plan, src: hash(plan.src), m: plan.m && hash(plan.m) })) +
        W +
        'x' +
        H
      let hit = stills.get(key)
      if (hit) return hit
      hit = (async () => {
        const p = await photo(plan)
        const c = context()
        if (!p || !c || c.lost) return null
        render(c, p, plan, W, H, phase(plan, 0))
        // a browser that writes no WebP gives a PNG, which keeps the alpha too
        const type = p.alpha ? 'image/webp' : 'image/jpeg'
        if (!c.off) return (c.c as HTMLCanvasElement).toDataURL(type, 0.92)
        const s = new OffscreenCanvas(W, H)
        const x = s.getContext('2d')
        if (!x) return null
        x.drawImage((c.c as OffscreenCanvas).transferToImageBitmap(), 0, 0)
        const blob = await s.convertToBlob({ type, quality: 0.92 })
        return await new Promise<string | null>((done) => {
          const r = new FileReader()
          r.onload = () => done(typeof r.result === 'string' ? r.result : null)
          r.onerror = () => done(null)
          r.readAsDataURL(blob)
        })
      })().catch(() => null)
      if (stills.size >= 24) stills.delete(stills.keys().next().value as string)
      stills.set(key, hit)
      return hit
    },

    dispose() {
      for (const kill of [...live]) kill()
      const c = ctx
      ctx = null
      photos.clear()
      stills.clear()
      if (c && !c.lost) {
        const x = c.gl.getExtension('WEBGL_lose_context')
        if (x) x.loseContext()
      }
    },
  }
}

export const livingRuntime = (): LivingRuntime => runtime(nearField, components)

/** the runtime's source, embedded in exported HTML when a page has a living picture (1b) */
export const LIVING_SOURCE = `()=>(${runtime})(${nearField},${components})`
