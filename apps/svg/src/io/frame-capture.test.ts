import { describe, expect, it, vi } from 'vitest'
import { createBlankProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { createIntroSample } from '../samples/intro'
import {
  captureFrames,
  FrameCaptureAbortError,
  frameSize,
  frameSvg,
  frameTimes,
  withBackground,
} from './frame-capture'

interface RasterCall { svg: string; width: number; height: number }

function stubRasterizer(calls: RasterCall[]) {
  return async (svg: string, width: number, height: number): Promise<Uint8Array> => {
    calls.push({ svg, width, height })
    return new Uint8Array([calls.length])
  }
}

function movingProject(overrides: Partial<Project> = {}): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 200,
    height: 100,
    fps: 10,
    duration: 1000,
    nodes: { [rect.id]: rect },
    rootIds: [rect.id],
    tracks: [{
      id: 'track',
      nodeId: rect.id,
      property: 'x',
      keyframes: [
        { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
        { id: 'b', time: 1000, value: 100, easing: { kind: 'linear' } },
      ],
    }],
    ...overrides,
  }
}

describe('frameTimes', () => {
  it('captures frame 0 and stops before the closing boundary', () => {
    const times = frameTimes({ fps: 10, duration: 1000 })
    expect(times).toHaveLength(10)
    expect(times[0]).toBe(0)
    expect(times.at(-1)).toBe(900)
  })

  it('matches the bundled 3 s sample at 30 fps', () => {
    const sample = createIntroSample()
    const times = frameTimes(sample)
    expect(times).toHaveLength(90)
    expect(times.at(-1)).toBeCloseTo(2966.667, 3)
    expect(times.every((time) => time < sample.duration)).toBe(true)
  })

  it('rounds a duration that is not a whole number of frames', () => {
    expect(frameTimes({ fps: 24, duration: 1000 })).toHaveLength(24)
    expect(frameTimes({ fps: 30, duration: 1250 })).toHaveLength(38)
  })

  it('always yields one frame for a degenerate timeline', () => {
    expect(frameTimes({ fps: 30, duration: 0 })).toEqual([0])
    expect(frameTimes({ fps: 0, duration: 1000 })).toHaveLength(1)
  })
})

describe('frameSize', () => {
  it('multiplies the project size by the scale factor', () => {
    expect(frameSize({ width: 800, height: 600 }, 1)).toEqual({ width: 800, height: 600 })
    expect(frameSize({ width: 800, height: 600 }, 3)).toEqual({ width: 2400, height: 1800 })
  })

  it('rounds to whole pixels and never collapses to zero', () => {
    expect(frameSize({ width: 101, height: 51 }, 1.5)).toEqual({ width: 152, height: 77 })
    expect(frameSize({ width: 0.2, height: 0.2 }, 1)).toEqual({ width: 1, height: 1 })
  })
})

describe('withBackground', () => {
  it('inserts a full-bleed rectangle as the first child of the root', () => {
    const painted = withBackground('<svg width="10" height="5"><g/></svg>', { width: 10, height: 5 }, '#0b1020')
    expect(painted).toBe('<svg width="10" height="5"><rect x="0" y="0" width="10" height="5" fill="#0b1020"/><g/></svg>')
  })
})

describe('frameSvg', () => {
  it('samples the animation at the requested time', () => {
    const project = movingProject()
    expect(frameSvg(project, 0, null)).toContain('translate(0 0)')
    expect(frameSvg(project, 500, null)).toContain('translate(50 0)')
  })

  it('keeps frames transparent when no background is requested', () => {
    expect(frameSvg(movingProject(), 0, null)).not.toContain('<rect x="0" y="0" width="200"')
  })

  it('paints the requested background behind the scene', () => {
    const svg = frameSvg(movingProject(), 0, '#112233')
    expect(svg).toContain('<rect x="0" y="0" width="200" height="100" fill="#112233"/>')
    expect(svg.indexOf('#112233')).toBeLessThan(svg.indexOf('translate(0 0)'))
  })
})

describe('captureFrames', () => {
  it('rasterizes one PNG per frame at the scaled size', async () => {
    const calls: RasterCall[] = []
    const frames = await captureFrames(movingProject(), {
      scale: 2,
      background: '#ffffff',
      rasterize: stubRasterizer(calls),
    })
    expect(frames).toHaveLength(10)
    expect(calls).toHaveLength(10)
    expect(calls.every((call) => call.width === 400 && call.height === 200)).toBe(true)
    expect(calls[0].svg).toContain('translate(0 0)')
    expect(calls[5].svg).toContain('translate(50 0)')
  })

  it('reports progress from 0 to the frame total', async () => {
    const onProgress = vi.fn()
    await captureFrames(movingProject({ fps: 4, duration: 1000 }), {
      scale: 1,
      background: null,
      rasterize: stubRasterizer([]),
    }, onProgress)
    expect(onProgress.mock.calls).toEqual([[0, 4], [1, 4], [2, 4], [3, 4], [4, 4]])
  })

  it('stops between frames when its signal is aborted', async () => {
    const controller = new AbortController()
    const calls: RasterCall[] = []
    const rasterize = stubRasterizer(calls)
    await expect(captureFrames(movingProject(), {
      scale: 1,
      background: null,
      signal: controller.signal,
      rasterize: async (svg, width, height) => {
        if (calls.length === 2) controller.abort()
        return rasterize(svg, width, height)
      },
    })).rejects.toBeInstanceOf(FrameCaptureAbortError)
    expect(calls).toHaveLength(3)
  })
})
