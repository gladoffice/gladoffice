// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  deleteAnchors,
  drawnPath,
  insertAnchor,
  moveAnchors,
  moveHandle,
  nearestPointOnPath,
  normalizePathData,
  parseEditablePath,
  pathStructureSignature,
  segmentCount,
  serializeEditablePath,
  setAnchorKind,
  setSubpathClosed,
  type EditablePath,
} from './path-edit'

function parsed(d: string): EditablePath {
  const path = parseEditablePath(d)
  if (!path) throw new Error(`expected “${d}” to parse`)
  return path
}

describe('parseEditablePath', () => {
  it('rejects data it cannot read', () => {
    expect(parseEditablePath('')).toBeNull()
    expect(parseEditablePath('   ')).toBeNull()
    expect(parseEditablePath('L10 10')).toBeNull()
    expect(parseEditablePath('M0 0 X5')).toBeNull()
  })

  it('makes commands absolute and rewrites H and V as lines', () => {
    expect(normalizePathData('m10 10 h20 v20 z')).toBe('M10 10 L30 10 L30 30 Z')
  })

  it('expands S into the reflected cubic control point', () => {
    expect(normalizePathData('M0 0 C0 10 10 10 10 0 S20 -10 20 0')).toBe(
      'M0 0 C0 10 10 10 10 0 C10 -10 20 -10 20 0',
    )
  })

  it('elevates Q and T to cubics', () => {
    expect(normalizePathData('M0 0 Q10 10 20 0')).toBe('M0 0 C6.6667 6.6667 13.3333 6.6667 20 0')
    expect(normalizePathData('M0 0 Q10 10 20 0 T40 0')?.split(' C')).toHaveLength(3)
  })

  it('approximates arcs with cubic pieces of at most 90 degrees', () => {
    const path = parsed('M0 0 A10 10 0 1 0 20 0')
    expect(path.subpaths).toHaveLength(1)
    expect(path.subpaths[0].anchors).toHaveLength(3)
    const last = path.subpaths[0].anchors.at(-1)!
    expect(last.point.x).toBeCloseTo(20, 6)
    expect(last.point.y).toBeCloseTo(0, 6)
    for (const anchor of path.subpaths[0].anchors) {
      expect(Math.hypot(anchor.point.x - 10, anchor.point.y)).toBeCloseTo(10, 6)
    }
  })

  it('closes a subpath and drops an anchor that duplicates the start', () => {
    const path = parsed('M0 0 L10 0 L10 10 L0.0000005 0.0000005 Z')
    expect(path.subpaths[0].closed).toBe(true)
    expect(path.subpaths[0].anchors).toHaveLength(3)
    expect(normalizePathData('M0 0 L10 0 L10 10 Z')).toBe('M0 0 L10 0 L10 10 Z')
  })

  it('reads several subpaths', () => {
    const path = parsed('M0 0 L10 0 M20 20 L30 20 L30 30 Z')
    expect(path.subpaths).toHaveLength(2)
    expect(path.subpaths[0].closed).toBe(false)
    expect(path.subpaths[1].closed).toBe(true)
  })

  it('infers anchor kinds from the handle geometry', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0')
    const [start, middle, end] = path.subpaths[0].anchors
    expect(start.kind).toBe('corner')
    expect(start.handleIn).toBeNull()
    expect(middle.kind).toBe('symmetric')
    expect(end.kind).toBe('corner')

    const smooth = parsed('M0 0 C0 10 0 10 10 10 C30 10 40 10 40 0')
    expect(smooth.subpaths[0].anchors[1].kind).toBe('smooth')

    const corner = parsed('M0 0 C0 10 0 10 10 10 C10 20 20 20 20 20')
    expect(corner.subpaths[0].anchors[1].kind).toBe('corner')
  })
})

describe('serializeEditablePath', () => {
  it('emits L for straight segments and C when a handle is present', () => {
    expect(normalizePathData('M0 0 L10 0 C10 5 20 5 20 0')).toBe('M0 0 L10 0 C10 5 20 5 20 0')
  })

  it('writes a missing handle as its own anchor point', () => {
    expect(normalizePathData('M0 0 C0 0 10 5 10 10')).toBe('M0 0 C0 0 10 5 10 10')
  })

  it('is idempotent for every command type', () => {
    const samples = [
      'm10 10 h20 v20 z',
      'M0 0 C0 10 10 10 10 0 S20 -10 20 0',
      'M0 0 Q10 10 20 0 T40 0',
      'M0 0 A10 10 0 1 0 20 0',
      'M0 0 L10 0 L10 10 Z M20 20 L30 20',
      'M1.234567 9.87654321 L10.5 0.00001',
    ]
    for (const sample of samples) {
      const once = normalizePathData(sample)
      expect(once).not.toBeNull()
      expect(normalizePathData(once!)).toBe(once)
    }
  })
})

describe('moveAnchors', () => {
  it('moves the selected anchors together with their handles', () => {
    const path = parsed('M0 0 C0 10 5 10 10 10 L20 10')
    const moved = moveAnchors(path, [{ subpath: 0, index: 1 }], { x: 5, y: -5 })
    const anchor = moved.subpaths[0].anchors[1]

    expect(anchor.point).toEqual({ x: 15, y: 5 })
    expect(anchor.handleIn).toEqual({ x: 10, y: 5 })
    expect(moved.subpaths[0].anchors[0].point).toEqual({ x: 0, y: 0 })
    expect(path.subpaths[0].anchors[1].point).toEqual({ x: 10, y: 10 })
  })

  it('applies the delta once for a repeated reference', () => {
    const path = parsed('M0 0 L10 0')
    const moved = moveAnchors(
      path,
      [
        { subpath: 0, index: 1 },
        { subpath: 0, index: 1 },
      ],
      { x: 5, y: 0 },
    )

    expect(moved.subpaths[0].anchors[1].point).toEqual({ x: 15, y: 0 })
  })
})

describe('moveHandle', () => {
  it('mirrors the opposite handle of a symmetric anchor', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0')
    const moved = moveHandle(path, { subpath: 0, index: 1 }, 'out', { x: 10, y: 20 }, 'linked')
    const anchor = moved.subpaths[0].anchors[1]

    expect(anchor.handleOut).toEqual({ x: 10, y: 20 })
    expect(anchor.handleIn).toEqual({ x: 10, y: 0 })
    expect(anchor.kind).toBe('symmetric')
  })

  it('keeps the length of the opposite handle of a smooth anchor', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C30 10 40 10 40 0')
    const moved = moveHandle(path, { subpath: 0, index: 1 }, 'out', { x: 10, y: 15 }, 'linked')
    const anchor = moved.subpaths[0].anchors[1]

    expect(anchor.handleOut).toEqual({ x: 10, y: 15 })
    expect(anchor.handleIn!.x).toBeCloseTo(10, 6)
    expect(anchor.handleIn!.y).toBeCloseTo(0, 6)
    expect(anchor.kind).toBe('smooth')
  })

  it('leaves the opposite handle of a corner anchor alone', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C10 20 20 20 20 20')
    const moved = moveHandle(path, { subpath: 0, index: 1 }, 'in', { x: 4, y: 8 }, 'linked')
    const anchor = moved.subpaths[0].anchors[1]

    expect(anchor.handleIn).toEqual({ x: 4, y: 8 })
    expect(anchor.handleOut).toEqual({ x: 10, y: 20 })
    expect(anchor.kind).toBe('corner')
  })

  it('demotes the anchor to a corner in free mode', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0')
    const moved = moveHandle(path, { subpath: 0, index: 1 }, 'out', { x: 12, y: 18 }, 'free')
    const anchor = moved.subpaths[0].anchors[1]

    expect(anchor.handleOut).toEqual({ x: 12, y: 18 })
    expect(anchor.handleIn).toEqual({ x: 0, y: 10 })
    expect(anchor.kind).toBe('corner')
  })
})

describe('insertAnchor', () => {
  it('splits a straight segment into a corner anchor without handles', () => {
    const path = parsed('M0 0 L10 0')
    const split = insertAnchor(path, 0, 0, 0.5)
    const anchors = split.subpaths[0].anchors

    expect(anchors).toHaveLength(3)
    expect(anchors[1]).toEqual({
      point: { x: 5, y: 0 },
      handleIn: null,
      handleOut: null,
      kind: 'corner',
    })
    expect(serializeEditablePath(split)).toBe('M0 0 L5 0 L10 0')
  })

  it('splits a curved segment with de Casteljau', () => {
    const path = parsed('M0 0 C0 10 10 10 10 0')
    const split = insertAnchor(path, 0, 0, 0.5)
    const [first, middle, last] = split.subpaths[0].anchors

    expect(middle.point.x).toBeCloseTo(5, 9)
    expect(middle.point.y).toBeCloseTo(7.5, 9)
    expect(middle.kind).toBe('smooth')
    expect(first.handleOut).toEqual({ x: 0, y: 5 })
    expect(middle.handleIn).toEqual({ x: 2.5, y: 7.5 })
    expect(middle.handleOut).toEqual({ x: 7.5, y: 7.5 })
    expect(last.handleIn).toEqual({ x: 10, y: 5 })
  })

  it('clamps the parameter to the segment', () => {
    const path = parsed('M0 0 L10 0')

    expect(insertAnchor(path, 0, 0, 1.5).subpaths[0].anchors[1].point).toEqual({ x: 10, y: 0 })
    expect(insertAnchor(path, 0, 0, -0.5).subpaths[0].anchors[1].point).toEqual({ x: 0, y: 0 })
  })

  it('splits the closing segment of a closed subpath', () => {
    const path = parsed('M0 0 L10 0 L10 10 Z')
    const split = insertAnchor(path, 0, 2, 0.5)

    expect(split.subpaths[0].anchors).toHaveLength(4)
    expect(split.subpaths[0].anchors[3].point).toEqual({ x: 5, y: 5 })
    expect(split.subpaths[0].closed).toBe(true)
  })
})

describe('deleteAnchors', () => {
  it('joins the neighbours and keeps their outer handles', () => {
    const path = parsed('M0 0 C0 10 10 10 10 10 C20 10 30 10 30 0')
    const remaining = deleteAnchors(path, [{ subpath: 0, index: 1 }])
    const anchors = remaining.subpaths[0].anchors

    expect(anchors).toHaveLength(2)
    expect(anchors[0].handleOut).toEqual({ x: 0, y: 10 })
    expect(anchors[1].handleIn).toEqual({ x: 30, y: 10 })
    expect(serializeEditablePath(remaining)).toBe('M0 0 C0 10 30 10 30 0')
  })

  it('clears the handles left dangling on the new open ends', () => {
    const start = deleteAnchors(parsed('M0 0 C0 10 5 10 10 10 L20 10'), [{ subpath: 0, index: 0 }])
    const end = deleteAnchors(parsed('M0 0 L10 10 C15 10 20 5 20 0'), [{ subpath: 0, index: 2 }])

    expect(start.subpaths[0].anchors[0].handleIn).toBeNull()
    expect(start.subpaths[0].anchors[0].kind).toBe('corner')
    expect(serializeEditablePath(start)).toBe('M10 10 L20 10')
    expect(end.subpaths[0].anchors.at(-1)!.handleOut).toBeNull()
    expect(serializeEditablePath(end)).toBe('M0 0 L10 10')
  })

  it('ignores a repeated reference to the same anchor', () => {
    const path = parsed('M0 0 L10 0 L20 0')
    const remaining = deleteAnchors(path, [
      { subpath: 0, index: 1 },
      { subpath: 0, index: 1 },
    ])

    expect(serializeEditablePath(remaining)).toBe('M0 0 L20 0')
  })

  it('drops a subpath once its last anchor is gone', () => {
    const path = parsed('M0 0 L10 0 M20 20 L30 20')
    const remaining = deleteAnchors(path, [
      { subpath: 1, index: 0 },
      { subpath: 1, index: 1 },
    ])

    expect(remaining.subpaths).toHaveLength(1)
    expect(serializeEditablePath(remaining)).toBe('M0 0 L10 0')
  })
})

describe('setAnchorKind', () => {
  it('creates the missing handles at a third of the adjacent segments', () => {
    const path = parsed('M0 0 L30 0 L30 30')
    const smoothed = setAnchorKind(path, [{ subpath: 0, index: 1 }], 'smooth')
    const anchor = smoothed.subpaths[0].anchors[1]
    const inLength = Math.hypot(
      anchor.point.x - anchor.handleIn!.x,
      anchor.point.y - anchor.handleIn!.y,
    )
    const outLength = Math.hypot(
      anchor.handleOut!.x - anchor.point.x,
      anchor.handleOut!.y - anchor.point.y,
    )

    expect(anchor.kind).toBe('smooth')
    expect(inLength).toBeCloseTo(10, 9)
    expect(outLength).toBeCloseTo(10, 9)
    expect(anchor.handleIn!.x).toBeCloseTo(22.9289, 4)
    expect(anchor.handleOut!.x).toBeCloseTo(37.0711, 4)
  })

  it('aligns both handles with the anchor tangent', () => {
    const path = parsed('M0 0 L30 0 L90 0')
    const smooth = setAnchorKind(path, [{ subpath: 0, index: 1 }], 'smooth').subpaths[0].anchors[1]
    const symmetric = setAnchorKind(path, [{ subpath: 0, index: 1 }], 'symmetric').subpaths[0]
      .anchors[1]

    expect(smooth.handleIn).toEqual({ x: 20, y: 0 })
    expect(smooth.handleOut).toEqual({ x: 50, y: 0 })
    expect(symmetric.handleIn).toEqual({ x: 15, y: 0 })
    expect(symmetric.handleOut).toEqual({ x: 45, y: 0 })
  })

  it('wraps around the neighbours of a closed subpath', () => {
    const path = parsed('M0 0 L30 0 L30 30 Z')
    const smoothed = setAnchorKind(path, [{ subpath: 0, index: 0 }], 'symmetric')
    const anchor = smoothed.subpaths[0].anchors[0]

    expect(anchor.kind).toBe('symmetric')
    expect(anchor.handleIn!.x).toBeCloseTo(0, 9)
    expect(anchor.handleIn!.y).toBeCloseTo(12.0711, 4)
    expect(anchor.handleOut!.x).toBeCloseTo(0, 9)
    expect(anchor.handleOut!.y).toBeCloseTo(-12.0711, 4)
  })

  it('produces geometry that is read back as the requested kind', () => {
    const cases: Array<{ d: string; index: number }> = [
      { d: 'M0 0 L30 0 L90 0', index: 1 },
      { d: 'M0 0 L30 0 L30 30 Z', index: 0 },
      { d: 'M0 0 C10 20 20 -20 30 0 L60 40', index: 1 },
    ]
    for (const { d, index } of cases) {
      for (const kind of ['smooth', 'symmetric'] as const) {
        const changed = setAnchorKind(parsed(d), [{ subpath: 0, index }], kind)
        const anchor = changed.subpaths[0].anchors[index]
        const incoming = {
          x: anchor.point.x - anchor.handleIn!.x,
          y: anchor.point.y - anchor.handleIn!.y,
        }
        const outgoing = {
          x: anchor.handleOut!.x - anchor.point.x,
          y: anchor.handleOut!.y - anchor.point.y,
        }

        expect(incoming.x * outgoing.y - incoming.y * outgoing.x).toBeCloseTo(0, 6)
        expect(incoming.x * outgoing.x + incoming.y * outgoing.y).toBeGreaterThan(0)
        if (kind === 'symmetric') {
          expect(Math.hypot(incoming.x, incoming.y)).toBeCloseTo(
            Math.hypot(outgoing.x, outgoing.y),
            6,
          )
        }
        expect(parsed(serializeEditablePath(changed)).subpaths[0].anchors[index].kind).toBe(kind)
      }
    }
  })

  it('keeps the single handle of an open end unchanged', () => {
    const path = parsed('M0 0 C10 20 20 -20 30 0')
    const smoothed = setAnchorKind(path, [{ subpath: 0, index: 0 }], 'symmetric')
    const anchor = smoothed.subpaths[0].anchors[0]

    expect(anchor.handleIn).toBeNull()
    expect(anchor.handleOut).toEqual({ x: 10, y: 20 })
  })

  it('keeps the existing handles when an anchor becomes a corner', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0')
    const cornered = setAnchorKind(path, [{ subpath: 0, index: 1 }], 'corner')
    const anchor = cornered.subpaths[0].anchors[1]

    expect(anchor.kind).toBe('corner')
    expect(anchor.handleIn).toEqual({ x: 0, y: 10 })
    expect(anchor.handleOut).toEqual({ x: 20, y: 10 })
  })

  it('leaves the open ends of a subpath without a neighbour untouched', () => {
    const path = parsed('M0 0 L30 0')
    const smoothed = setAnchorKind(path, [{ subpath: 0, index: 0 }], 'smooth')
    const anchor = smoothed.subpaths[0].anchors[0]

    expect(anchor.handleIn).toBeNull()
    expect(anchor.handleOut).toEqual({ x: 10, y: 0 })
  })
})

describe('setSubpathClosed', () => {
  it('keeps every anchor and removes the closing segment when opening', () => {
    const path = parsed('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0 Z')
    const opened = setSubpathClosed(path, 0, false)
    const anchors = opened.subpaths[0].anchors

    expect(opened.subpaths[0].closed).toBe(false)
    expect(anchors).toHaveLength(3)
    expect(anchors[0].handleIn).toBeNull()
    expect(anchors.at(-1)!.handleOut).toBeNull()
    expect(serializeEditablePath(opened)).toBe('M0 0 C0 10 0 10 10 10 C20 10 30 10 30 0')
  })

  it('closes an open subpath with a straight closing segment', () => {
    const path = parsed('M0 0 L10 0 L10 10')
    const closed = setSubpathClosed(path, 0, true)

    expect(closed.subpaths[0].closed).toBe(true)
    expect(closed.subpaths[0].anchors).toHaveLength(3)
    expect(serializeEditablePath(closed)).toBe('M0 0 L10 0 L10 10 Z')
  })
})

describe('nearestPointOnPath', () => {
  it('finds the closest point on a straight segment', () => {
    const result = nearestPointOnPath(parsed('M0 0 L10 0'), { x: 5, y: 3 })

    expect(result).not.toBeNull()
    expect(result!.subpath).toBe(0)
    expect(result!.segment).toBe(0)
    expect(result!.t).toBeCloseTo(0.5, 6)
    expect(result!.point.x).toBeCloseTo(5, 6)
    expect(result!.point.y).toBeCloseTo(0, 6)
    expect(result!.distance).toBeCloseTo(3, 6)
  })

  it('picks the closest of several subpaths and segments', () => {
    const result = nearestPointOnPath(parsed('M0 0 L10 0 M0 40 L10 40'), { x: 9, y: 38 })

    expect(result!.subpath).toBe(1)
    expect(result!.segment).toBe(0)
    expect(result!.point.x).toBeCloseTo(9, 4)
    expect(result!.distance).toBeCloseTo(2, 4)
  })

  it('refines the parameter on a curve', () => {
    const path = parsed('M0 0 C0 10 10 10 10 0')
    const result = nearestPointOnPath(path, { x: 5, y: 20 })

    expect(result!.t).toBeCloseTo(0.5, 3)
    expect(result!.point.y).toBeCloseTo(7.5, 3)
  })

  it('returns null when there is no segment', () => {
    expect(nearestPointOnPath(parsed('M5 5'), { x: 0, y: 0 })).toBeNull()
  })
})

describe('segmentCount and pathStructureSignature', () => {
  it('counts the closing segment only for closed subpaths', () => {
    const open = parsed('M0 0 L10 0 L10 10')
    const closed = parsed('M0 0 L10 0 L10 10 Z')

    expect(segmentCount(open.subpaths[0])).toBe(2)
    expect(segmentCount(closed.subpaths[0])).toBe(3)
  })

  it('describes the structure of every subpath', () => {
    expect(pathStructureSignature(parsed('M0 0 L10 0 L10 10 Z'))).toBe('MLLLZ')
    expect(pathStructureSignature(parsed('M0 0 C0 10 10 10 10 0 L20 0'))).toBe('MCL')
    expect(pathStructureSignature(parsed('M0 0 L10 0 M20 20 C20 30 30 30 30 20 Z'))).toBe('ML|MCLZ')
  })

  it('skips subpaths without anchors', () => {
    const path: EditablePath = {
      subpaths: [{ anchors: [], closed: false }, ...parsed('M0 0 L10 0 Z').subpaths],
    }

    expect(pathStructureSignature(path)).toBe('MLLZ')
  })

  it('matches for paths with the same structure and different geometry', () => {
    const first = pathStructureSignature(parsed('M0 0 C0 10 10 10 10 0 Z'))
    const second = pathStructureSignature(parsed('M5 5 C5 25 25 25 25 5 Z'))
    const third = pathStructureSignature(parsed('M0 0 L10 0 Z'))

    expect(first).toBe(second)
    expect(first).not.toBe(third)
  })
})

describe('drawnPath', () => {
  it('moves the points to the origin and keeps every command, relative ones and arcs too', () => {
    const d = 'm1 2h3v4H5V6a5 5 0 01-5 5A5 5 0 0 1 9 9zM0 0C0 0 4 4 4 4z'
    expect(drawnPath({ origin: { x: 10, y: 20 } }, d)).toBe(
      'm11 22 h3 v4 H15 V26 a5 5 0 0 1 -5 5 A5 5 0 0 1 19 29 z M10 20 C10 20 14 24 14 24 z',
    )
    expect(drawnPath({}, d)).toBe(d)
    expect(drawnPath({ origin: { x: 1, y: 1 } }, 'no path')).toBe('no path')
  })
})
