// SPDX-License-Identifier: Apache-2.0
/**
 * The space's environment and built-in bodies in WebGL (docs/spec/fly-through.md, 9.4 and
 * 9.5): a sky dome, a seeded star sphere and cloud volumes that ride with or stand around the
 * camera, three's linear fog, and the bodies: the Sun, the planets (Saturn and Uranus with
 * rings) and the Moon. Every picture is procedural except the bodies' maps, which the host
 * gives as addresses on our own origin (`BodyMaps`). three.js: loaded with `./webgl` only.
 */
import {
  AdditiveBlending,
  BackSide,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  Fog,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  RGBAFormat,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type Camera,
  type Object3D,
  type Scene,
  type Texture,
} from 'three'
import { mulberry32 } from '../../animation/random'
import type { SpaceEnvironment, SpaceFlyThrough, Vec3 } from '../../types-fly-through'
import { paintBody } from './bodies/procedural'

/** a body's maps by name (`earth`, `earth-light`, `earth-night`, `moon`), our own addresses */
export type BodyMaps = Readonly<Record<string, string>>

/** the sky dome and the stars stand this far from the camera (within its far plane) */
const SKY = 1_500_000
const STARS = 1_200_000

const SKIES: Record<string, { top: string; horizon: string; sun?: string }> = {
  day: { top: '#2f6fc4', horizon: '#cfe3f5', sun: '#fff6dc' },
  dusk: { top: '#1a2452', horizon: '#f2925a', sun: '#ffd2a0' },
  night: { top: '#01030b', horizon: '#0c1834' },
  space: { top: '#000000', horizon: '#000000' },
}

/** a soft round blob, for cloud puffs, particles and the Sun's glow */
function blob(doc: Document, inner: string, outer: string, noisy: boolean, seed: number): Texture {
  const size = 128
  const canvas = doc.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const random = mulberry32(seed)
  // a few overlapping soft discs make a cloud's lumpy edge; one makes a glow
  for (let i = 0; i < (noisy ? 7 : 1); i++) {
    const r = noisy ? size * (0.22 + random() * 0.2) : size / 2
    const x = noisy ? size / 2 + (random() - 0.5) * size * 0.35 : size / 2
    const y = noisy ? size / 2 + (random() - 0.5) * size * 0.25 : size / 2
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, inner)
    g.addColorStop(1, outer)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

function skyDome(preset: { top: string; horizon: string; sun?: string }, sun: Vec3): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new Color(preset.top) },
      horizon: { value: new Color(preset.horizon) },
      sunColor: { value: new Color(preset.sun ?? preset.horizon) },
      sunDir: { value: sun.slice() },
      sunOn: { value: preset.sun ? 1 : 0 },
    },
    vertexShader:
      'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform vec3 top; uniform vec3 horizon; uniform vec3 sunColor; uniform vec3 sunDir; uniform float sunOn; varying vec3 vDir;' +
      'void main(){ float h = clamp(vDir.y * 1.6, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.7));' +
      ' float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);' +
      ' c += sunOn * sunColor * (pow(s, 900.0) * 1.5 + pow(s, 12.0) * 0.25);' +
      ' gl_FragColor = vec4(c, 1.0); }',
  })
  const mesh = new Mesh(new SphereGeometry(SKY, 32, 16), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  return mesh
}

function starSphere(count: number, seed: number): Points {
  const random = mulberry32(seed ^ 0x51a75)
  const positions: number[] = []
  for (let i = 0; i < count; i++) {
    const z = random() * 2 - 1
    const a = random() * Math.PI * 2
    const r = Math.sqrt(1 - z * z)
    positions.push(r * Math.cos(a) * STARS, z * STARS, r * Math.sin(a) * STARS)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  const points = new Points(
    geometry,
    new PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false }),
  )
  points.frustumCulled = false
  points.renderOrder = -1
  return points
}

interface CloudPuff {
  sprite: Sprite
  material: SpriteMaterial
  alpha: number
}

/** a cloud volume: puffs (big layered sprites, each fading near the camera) or particles */
function cloudVolume(
  doc: Document,
  spec: NonNullable<SpaceEnvironment['clouds']>[number],
  seed: number,
  light: boolean,
): { group: Group; puffs: CloudPuff[] } {
  const random = mulberry32(seed)
  const particles = spec.kind === 'particles'
  const at = spec.at ?? [0, 0, -3000]
  const spread = spec.spread ?? [8000, 1500, 8000]
  const wanted = spec.count ?? (particles ? 800 : 60)
  const count = Math.max(1, Math.round(light ? wanted / 3 : wanted))
  const color = spec.color ?? '#ffffff'
  const texture = blob(doc, color, 'rgba(255,255,255,0)', !particles, seed)
  const group = new Group()
  const place = (): Vec3 => [0, 1, 2].map((k) => at[k]! + (random() - 0.5) * spread[k]!) as Vec3
  if (particles) {
    const positions = Array.from({ length: count }, place).flat()
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    group.add(
      new Points(
        geometry,
        new PointsMaterial({
          map: texture,
          size: 60,
          transparent: true,
          depthWrite: false,
          opacity: 0.8,
        }),
      ),
    )
    return { group, puffs: [] }
  }
  const puffs: CloudPuff[] = []
  for (let i = 0; i < count; i++) {
    const material = new SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
    const sprite = new Sprite(material)
    sprite.position.set(...place())
    const size = 900 + random() * 1700
    sprite.scale.set(size, size * 0.6, 1)
    material.rotation = random() * Math.PI * 2
    const alpha = 0.45 + random() * 0.4
    group.add(sprite)
    puffs.push({ sprite, material, alpha })
  }
  return { group, puffs }
}

/** a puff fades out as the camera comes within this many units, so it never meets an edge */
const PUFF_NEAR = 400
const PUFF_CLEAR = 1800

export interface Scenery {
  /** follow the camera (sky, stars) and fade the puffs near it */
  update(camera: Camera): void
  dispose(): void
}

/** the environment's parts in `scene` */
export function addScenery(
  scene: Scene,
  flyThrough: SpaceFlyThrough,
  opts: { light: boolean; doc: Document },
): Scenery {
  const env = flyThrough.environment ?? {}
  const seed = flyThrough.seed ?? 1
  const added: Object3D[] = []
  const follow: Object3D[] = []
  const puffs: CloudPuff[] = []
  const sunDir: Vec3 = env.light?.sun ? (env.light.sun.map((v) => -v) as Vec3) : [-0.4, 0.35, -1]
  const preset = env.sky ? SKIES[env.sky] : undefined
  if (preset) follow.push(skyDome(preset, sunDir))
  const stars = env.stars ?? (env.sky === 'night' || env.sky === 'space' ? 0.25 : 0)
  if (stars > 0) follow.push(starSphere(Math.round(stars * (opts.light ? 2000 : 6000)), seed))
  for (const [i, c] of (env.clouds ?? []).entries()) {
    const volume = cloudVolume(opts.doc, c, seed + i * 7919, opts.light)
    added.push(volume.group)
    puffs.push(...volume.puffs)
  }
  if (env.fog) scene.fog = new Fog(env.fog.color ?? '#cfd8e3', env.fog.near, env.fog.far)
  scene.add(...follow, ...added)
  return {
    update(camera) {
      for (const o of follow) o.position.copy(camera.position)
      for (const p of puffs) {
        const d = p.sprite.position.distanceTo(camera.position)
        p.material.opacity =
          p.alpha * Math.min(1, Math.max(0, (d - PUFF_NEAR) / (PUFF_CLEAR - PUFF_NEAR)))
      }
    },
    dispose() {
      for (const o of [...follow, ...added]) {
        scene.remove(o)
        o.traverse((n) => {
          const m = n as Mesh
          m.geometry?.dispose()
          const mat = m.material as { dispose?: () => void; map?: Texture } | undefined
          mat?.map?.dispose()
          mat?.dispose?.()
        })
      }
      scene.fog = null
    },
  }
}

/** the Sun's place in the world, for the shaders that light or shadow by it (9.5) */
export type SunUniform = { value: Vector3 }

/** the world-space varyings the body shaders share: the fragment, the body's centre, radius and axis */
const WORLD_VARYINGS = 'varying vec3 vWP; varying vec3 vC; varying float vR; varying vec3 vAxis;'
const WORLD_VERTEX =
  'vWP = (modelMatrix * vec4(position, 1.0)).xyz; vC = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;' +
  ' vR = length(modelMatrix[0].xyz); vAxis = normalize(modelMatrix[1].xyz);'

/** a planet's thin atmosphere: a rim of light on a slightly larger sphere, on its day side */
function atmosphere(color: string, strength: number, sun: SunUniform): Mesh {
  return new Mesh(
    new SphereGeometry(1.08, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uSun: sun, tint: { value: new Color(color).multiplyScalar(strength) } },
      vertexShader:
        WORLD_VARYINGS +
        ' varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); ' +
        WORLD_VERTEX +
        ' gl_Position = projectionMatrix * p; }',
      fragmentShader:
        // brightest at the planet's limb, fading out to the shell's own edge, dark at night
        'uniform vec3 uSun; uniform vec3 tint; ' +
        WORLD_VARYINGS +
        ' varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.5);' +
        ' float day = smoothstep(-0.3, 0.4, dot(normalize(vWP - vC), normalize(uSun - vWP)));' +
        ' gl_FragColor = vec4(tint * f * day, 1.0); }',
    }),
  )
}

/**
 * The rings' radial profile in body radii: their opacity (x) and brightness (y). Saturn's C,
 * B and A rings with the Cassini division and the Encke gap; Uranus's narrow dark rings.
 */
const RING_PROFILE = `
float bump(float r, float at, float w) { float d = (r - at) / w; return exp(-d * d); }
vec2 ringProfile(float r, float uranus) {
  if (uranus > 0.5) {
    float a = 0.18 * (bump(r, 1.637, 0.004) + bump(r, 1.652, 0.004) + bump(r, 1.666, 0.004))
      + 0.22 * (bump(r, 1.750, 0.005) + bump(r, 1.786, 0.005)) + 0.15 * bump(r, 1.834, 0.004)
      + 0.2 * (bump(r, 1.863, 0.004) + bump(r, 1.900, 0.005)) + 0.5 * bump(r, 2.003, 0.009);
    return vec2(min(a, 0.6), 0.5);
  }
  float a = 0.0;
  float b = 0.0;
  if (r < 1.53) { a = 0.08 + 0.1 * smoothstep(1.24, 1.53, r); b = 0.45; }
  else if (r < 1.95) { a = 0.78 + 0.17 * sin((r - 1.53) * 15.0); b = 1.0; }
  else if (r < 2.03) { a = 0.07; b = 0.5; }
  else { a = 0.52 - 0.6 * bump(r, 2.214, 0.004); b = 0.82; }
  a *= (0.86 + 0.14 * sin(r * 431.0) * sin(r * 97.0)) * smoothstep(1.23, 1.26, r) * (1.0 - smoothstep(2.25, 2.27, r));
  return vec2(clamp(a, 0.0, 1.0), b);
}`

/** a ring system in the body's equator (local y = 0), lit by the Sun and shadowed by the body */
function rings(kind: 'saturn' | 'uranus', sun: SunUniform): Mesh {
  const uranus = kind === 'uranus'
  const geometry = new RingGeometry(uranus ? 1.6 : 1.22, uranus ? 2.05 : 2.28, 192, 1)
  geometry.rotateX(-Math.PI / 2)
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSun: sun,
        uranus: { value: uranus ? 1 : 0 },
        tint: { value: new Color(uranus ? '#9aa3a8' : '#eedcb8') },
        shade: { value: new Color(uranus ? '#5a5e62' : '#8d8478') },
      },
      vertexShader:
        WORLD_VARYINGS +
        ' varying float vLocalR; void main(){ vLocalR = length(position.xz); ' +
        WORLD_VERTEX +
        ' gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform vec3 uSun; uniform float uranus; uniform vec3 tint; uniform vec3 shade; ' +
        WORLD_VARYINGS +
        ' varying float vLocalR;' +
        RING_PROFILE +
        ' void main(){ vec2 p = ringProfile(vLocalR, uranus); if (p.x < 0.004) discard;' +
        ' vec3 L = normalize(uSun - vWP); vec3 V = normalize(cameraPosition - vWP);' +
        ' float ln = dot(vAxis, L); float vn = dot(vAxis, V);' +
        // the unlit face lets less light through; a low Sun lights the rings less
        ' float lit = (ln * vn > 0.0 ? 1.0 : 0.35) * (0.35 + 0.65 * sqrt(abs(ln)));' +
        // the body's shadow: the ray to the Sun passes within its radius
        ' vec3 toC = vC - vWP; float tc = dot(toC, L); float d = length(toC - L * tc);' +
        ' float lightness = tc > 0.0 ? smoothstep(vR * 0.97, vR * 1.03, d) : 1.0;' +
        ' vec3 c = mix(shade, tint, p.y) * (0.02 + 0.9 * lit * lightness);' +
        ' gl_FragColor = vec4(c, p.x);' +
        '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    }),
  )
  mesh.name = 'rings'
  return mesh
}

/** the rings' shadow on the body: its lit colour darkened where the ray to the Sun crosses them */
function shadowedByRings(
  material: MeshStandardMaterial,
  kind: 'saturn' | 'uranus',
  sun: SunUniform,
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSun = sun
    shader.uniforms.uranus = { value: kind === 'uranus' ? 1 : 0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD_VERTEX}`)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform vec3 uSun; uniform float uranus;\n${WORLD_VARYINGS}\n${RING_PROFILE}`,
      )
      .replace(
        '#include <opaque_fragment>',
        'vec3 sL = normalize(uSun - vWP); float sd = dot(sL, vAxis);' +
          ' if (abs(sd) > 1e-4) { float st = dot(vC - vWP, vAxis) / sd;' +
          ' if (st > 0.0) outgoingLight *= 1.0 - 0.85 * ringProfile(length(vWP + sL * st - vC) / vR, uranus).x; }\n' +
          '#include <opaque_fragment>',
      )
  }
  material.customProgramCacheKey = () => `rings-${kind}`
}

/** the planets: a colour without a map, an atmosphere rim and rings */
const PLANETS: Record<
  string,
  { color: string; tint?: string; rim?: [string, number]; rings?: 'saturn' | 'uranus' }
> = {
  mercury: { color: '#8f8a84', tint: '#f4eee6' },
  venus: { color: '#e6d3a4', rim: ['#ffe9b8', 0.9] },
  mars: { color: '#b5623d', rim: ['#ffb08a', 0.35] },
  jupiter: { color: '#c9a77e', rim: ['#ffe8c8', 0.25] },
  saturn: { color: '#d8c08c', rim: ['#ffeccc', 0.2], rings: 'saturn' },
  uranus: { color: '#a3d6de', rim: ['#c4f3ff', 0.8], rings: 'uranus' },
  neptune: { color: '#4a72d4', rim: ['#86acff', 0.9] },
}

/** a procedural planet's picture (`./bodies/procedural`), as a texture with mipmaps */
function paintedMap(body: string, light: boolean, seed: number): Texture | null {
  const w = light ? 512 : 1024
  const data = paintBody(body, w, w / 2, seed)
  if (!data) return null
  const texture = new DataTexture(data, w, w / 2, RGBAFormat)
  // row 0 is the north pole, which three's sphere puts at the top of the picture
  texture.flipY = true
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

/** the Sun's face: a warm disc, darker and redder towards the limb, a faint granulation */
function sunSurface(): ShaderMaterial {
  return new ShaderMaterial({
    fog: false,
    vertexShader:
      'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader:
      'varying vec3 vN; varying vec3 vV; varying vec3 vP;' +
      ' float h(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }' +
      ' float n(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);' +
      ' return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),' +
      ' mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }' +
      ' void main(){ float mu = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);' +
      ' float limb = 0.3 + 0.7 * pow(mu, 0.6);' +
      ' float g = n(vP * 38.0) * 0.6 + n(vP * 90.0) * 0.4;' +
      ' vec3 c = mix(vec3(1.0, 0.3, 0.03), vec3(1.0, 0.82, 0.45), pow(mu, 0.5)) * limb * (0.86 + 0.28 * g) * 1.4;' +
      ' gl_FragColor = vec4(c, 1.0);' +
      '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  })
}

/**
 * The Sun's glow: a large shell lit by how near each sight line passes the Sun's centre, so the
 * glow stays round wherever the Sun is in the frame (a sprite would lean in a wide view)
 */
function corona(): Mesh {
  const mesh = new Mesh(
    new SphereGeometry(6, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
      vertexShader:
        'varying vec3 vP; varying vec3 vC; varying float vR; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz;' +
        ' vC = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vR = length(modelMatrix[0].xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader:
        'varying vec3 vP; varying vec3 vC; varying float vR; void main(){ vec3 d = normalize(vP);' +
        ' float b = length(vC - d * dot(vC, d)) / vR; float x = max(b - 1.0, 0.0);' +
        ' float g = (0.45 * exp(-x * 2.2) + 0.2 * exp(-x * 0.8)) * smoothstep(6.0, 4.2, b);' +
        ' gl_FragColor = vec4(vec3(1.0, 0.6, 0.22) * g, 1.0); }',
    }),
  )
  mesh.renderOrder = 1
  return mesh
}

/**
 * A built-in body as a unit sphere (radius 1, its north pole +y, longitude 0 at +x and 90° E
 * at −z, as three's sphere maps an equirectangular picture), or null for an unknown one.
 * `sun` is the Sun's place the atmosphere and ring shaders light by.
 */
export async function bodyObject(
  body: string,
  maps: BodyMaps,
  opts: { light: boolean; doc: Document; sun?: SunUniform; seed?: number },
): Promise<Object3D | null> {
  const sun = opts.sun ?? { value: new Vector3(-1e7, 1e7, 1e7) }
  const loader = new TextureLoader()
  // loaded before the first draw, so a still never shows a body without its map
  const load = async (name: string) => {
    const url = maps[name]
    if (!url) return null
    try {
      const texture = await loader.loadAsync(url)
      texture.colorSpace = SRGBColorSpace
      return texture
    } catch {
      return null
    }
  }
  const wanted = body === 'earth' ? ['earth', 'earth-light', 'earth-night'] : [body]
  const loaded = new Map(await Promise.all(wanted.map(async (n) => [n, await load(n)] as const)))
  const map = (name: string) => loaded.get(name) ?? null
  const segments = opts.light ? 32 : 64
  const sphere = new SphereGeometry(1, segments, segments / 2)
  if (body === 'earth') {
    const group = new Group()
    const night = opts.light ? null : map('earth-night')
    const globe = new Mesh(
      sphere,
      new MeshStandardMaterial({
        map: map(opts.light ? 'earth-light' : 'earth'),
        roughness: 0.85,
        metalness: 0,
        ...(night
          ? { emissiveMap: night, emissive: new Color('#ffcf8a'), emissiveIntensity: 0.35 }
          : {}),
      }),
    )
    globe.name = 'globe'
    group.add(globe, atmosphere('#5999ff', 1.6, sun))
    return group
  }
  const planet = PLANETS[body]
  if (planet) {
    const group = new Group()
    const texture = map(body) ?? paintedMap(body, opts.light, opts.seed ?? 1)
    const material = new MeshStandardMaterial({
      map: texture,
      color: texture ? (planet.tint ?? 0xffffff) : planet.color,
      roughness: 1,
      metalness: 0,
    })
    if (planet.rings) shadowedByRings(material, planet.rings, sun)
    const globe = new Mesh(sphere, material)
    globe.name = 'globe'
    group.add(globe)
    if (planet.rim) group.add(atmosphere(planet.rim[0], planet.rim[1], sun))
    if (planet.rings) group.add(rings(planet.rings, sun))
    return group
  }
  if (body === 'moon')
    return new Mesh(
      sphere,
      new MeshStandardMaterial({
        map: map('moon'),
        color: maps.moon ? 0xffffff : 0x9a9a9a,
        roughness: 1,
      }),
    )
  if (body === 'sun') {
    const group = new Group()
    group.add(new Mesh(sphere, sunSurface()), corona())
    group.userData.sun = true
    return group
  }
  return null
}
