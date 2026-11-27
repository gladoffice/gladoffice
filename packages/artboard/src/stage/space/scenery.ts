// SPDX-License-Identifier: Apache-2.0
/**
 * The space's environment and built-in bodies in WebGL (docs/spec/slides-stage.md, 9.4 and
 * 9.5): a sky dome, a seeded star sphere and cloud volumes that ride with or stand around the
 * camera, three's linear fog, and the Earth, Moon and Sun. Every picture is procedural except
 * the bodies' maps, which the host gives as addresses on our own origin (`BodyMaps`). three.js:
 * loaded with `./webgl` only.
 */
import {
  AdditiveBlending,
  BackSide,
  CanvasTexture,
  Color,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  type Camera,
  type Object3D,
  type Scene,
  type Texture,
} from 'three'
import { mulberry32 } from '../../animation/random'
import type { SpaceEnvironment, SpaceStage, Vec3 } from '../../types-stage'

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
  stage: SpaceStage,
  opts: { light: boolean; doc: Document },
): Scenery {
  const env = stage.environment ?? {}
  const seed = stage.seed ?? 1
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

/** an Earth's thin atmosphere: a rim of light on a slightly larger sphere */
function atmosphere(): Mesh {
  return new Mesh(
    new SphereGeometry(1.08, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader:
        'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader:
        // brightest at the planet's limb, fading out to the shell's own edge
        'varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(0.35, 0.6, 1.0, 1.0) * f * 1.6; }',
    }),
  )
}

/**
 * A built-in body as a unit sphere (radius 1, its north pole +y, longitude 0 at +x and 90° E
 * at −z, as three's sphere maps an equirectangular picture), or null for an unknown one
 */
export async function bodyObject(
  body: string,
  maps: BodyMaps,
  opts: { light: boolean; doc: Document },
): Promise<Object3D | null> {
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
    group.add(
      new Mesh(
        sphere,
        new MeshStandardMaterial({
          map: map(opts.light ? 'earth-light' : 'earth'),
          roughness: 0.85,
          metalness: 0,
          ...(night
            ? { emissiveMap: night, emissive: new Color('#ffcf8a'), emissiveIntensity: 0.35 }
            : {}),
        }),
      ),
      atmosphere(),
    )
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
    group.add(new Mesh(sphere, new MeshBasicMaterial({ color: '#fff1c2', fog: false })))
    const glow = new Sprite(
      new SpriteMaterial({
        map: blob(opts.doc, 'rgba(255,214,140,0.9)', 'rgba(255,170,60,0)', false, 1),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
    )
    glow.scale.set(5, 5, 1)
    group.add(glow)
    group.userData.sun = true
    return group
  }
  return null
}
