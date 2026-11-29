// SPDX-License-Identifier: Apache-2.0
// Reading a space fly-through (docs/spec/fly-through.md, 9.1).
import type {
  SpaceClouds,
  SpaceEnvironment,
  SpaceObject,
  SpacePose,
  SpaceFlyThrough,
  SpaceStopFields,
  Vec3,
} from '../../types-fly-through'
import { sanitizeField } from '../../lightfield/params'
import { isCatalogName } from '@gladoffice/platform/catalog-name'
import {
  clamp,
  cleanModelBounds,
  cleanName,
  defined,
  isFlyThroughGlb,
  isVec3,
  num,
  obj,
  ranged,
  str,
} from '../sanitize'

const WORLD_LIMIT = 10_000_000
const TURN_LIMIT = 3600
const MAX_GLB_CHARS = 30 * 1024 * 1024

function vec3(v: unknown, limit = WORLD_LIMIT): Vec3 | undefined {
  if (!isVec3(v)) return undefined
  return [clamp(v[0], -limit, limit), clamp(v[1], -limit, limit), clamp(v[2], -limit, limit)]
}

function cleanPose(v: unknown): SpacePose | undefined {
  if (!obj(v)) return undefined
  const at = vec3(v.at)
  if (!at) return undefined
  return defined({ at, turn: vec3(v.turn, TURN_LIMIT), scale: ranged(v.scale, 0.01, 100) })
}

const cleanColor = (v: unknown) => (typeof v === 'string' && v.length <= 64 ? v : undefined)

export function cleanSpaceStop(v: Record<string, unknown>): SpaceStopFields {
  const view = obj(v.view) ? v.view : {}
  const eye = vec3(view.eye)
  const target = vec3(view.target)
  const globe = obj(v.globe) ? v.globe : {}
  const lat = ranged(globe.lat, -90, 90)
  const lon = globe.lon
  return defined({
    board: cleanPose(v.board),
    view:
      eye && target
        ? defined({
            eye,
            target,
            fov: ranged(view.fov, 10, 100),
            roll: ranged(view.roll, -3600, 3600),
          })
        : undefined,
    globe:
      lat !== undefined && num(lon)
        ? defined({
            lat,
            lon: lon < -180 || lon > 180 ? (((lon % 360) + 540) % 360) - 180 : lon,
            alt: ranged(globe.alt, 0, WORLD_LIMIT),
            name: cleanName(globe.name),
          })
        : undefined,
    shape: isCatalogName(v.shape) ? v.shape : undefined,
  })
}

export function sanitizeSpace(
  raw: Record<string, unknown>,
  base: Omit<SpaceFlyThrough, 'kind' | 'objects' | 'environment' | 'show' | 'follow'>,
  ids?: ReadonlySet<string>,
): SpaceFlyThrough {
  const objects: SpaceObject[] = []
  const objectIds = new Set<string>()
  let glbChars = 0
  for (const v of Array.isArray(raw.objects) ? raw.objects : []) {
    if (!obj(v) || typeof v.id !== 'string' || objectIds.has(v.id)) continue
    const pose = cleanPose(v.pose)
    if (!pose) continue

    const body = str(v.body) ? v.body : undefined
    let src: string | undefined
    if (v.src !== undefined) {
      if (body || !isFlyThroughGlb(v.src, MAX_GLB_CHARS - glbChars)) continue
      src = v.src
      glbChars += src.length
    } else if (!body) continue

    const poses = obj(v.poses)
      ? Object.fromEntries(
          Object.entries(v.poses).flatMap(([id, entry]) => {
            if ((ids && !ids.has(id)) || !obj(entry)) return []
            const atStop = cleanPose(entry)
            if (!atStop) return []
            const motion = typeof entry.motion === 'string' ? entry.motion : undefined
            return [[id, defined({ ...atStop, motion })] as const]
          }),
        )
      : undefined
    objects.push(
      defined({
        id: v.id,
        src,
        body,
        bounds: src ? cleanModelBounds(v.bounds) : undefined,
        name: cleanName(v.name),
        pose,
        poses: poses && Object.keys(poses).length ? poses : undefined,
        spin: ranged(v.spin, -TURN_LIMIT, TURN_LIMIT),
        orbit: v.orbit === true || undefined,
      }),
    )
    objectIds.add(v.id)
    if (objects.length === 24) break
  }

  const env = obj(raw.environment) ? raw.environment : {}
  const fog = obj(env.fog) ? env.fog : {}
  const near = ranged(fog.near, 0, WORLD_LIMIT)
  const far = ranged(fog.far, 0, WORLD_LIMIT)
  const clouds: SpaceClouds[] = []
  for (const v of Array.isArray(env.clouds) ? env.clouds : []) {
    if (!obj(v) || typeof v.kind !== 'string') continue
    clouds.push(
      defined({
        kind: v.kind,
        count: ranged(v.count, 1, 5000),
        spread: vec3(v.spread),
        at: vec3(v.at),
        color: cleanColor(v.color),
      }),
    )
    if (clouds.length === 8) break
  }
  const light = obj(env.light)
    ? defined({ sun: vec3(env.light.sun), intensity: ranged(env.light.intensity, 0, 10) })
    : undefined
  const environment: SpaceEnvironment = defined({
    field: sanitizeField(env.field) ?? undefined,
    theme: typeof env.theme === 'string' ? env.theme : undefined,
    sky: typeof env.sky === 'string' ? env.sky : undefined,
    fog:
      env.fog === null
        ? null
        : near !== undefined && far !== undefined && far > near
          ? defined({ near, far, color: cleanColor(fog.color) })
          : undefined,
    stars: ranged(env.stars, 0, 1),
    clouds: clouds.length ? clouds : undefined,
    light: light && Object.keys(light).length ? light : undefined,
  })
  return defined({
    kind: 'space',
    ...base,
    objects: objects.length ? objects : undefined,
    environment: Object.keys(environment).length ? environment : undefined,
    show: typeof raw.show === 'string' ? raw.show : undefined,
    follow: ranged(raw.follow, 0, 30),
  })
}
