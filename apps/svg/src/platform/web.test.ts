import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetWebFileHandles, webPlatform } from './web'
import type { FileFilter } from './types'

const PROJECT_FILTERS: FileFilter[] = [{ name: 'SVG Editor project', extensions: ['svg-editor.json'] }]
const SVG_FILTERS: FileFilter[] = [{ name: 'SVG image', extensions: ['svg'] }]

interface Recorded { anchors: HTMLAnchorElement[]; blobs: Blob[] }

const recorded: Recorded = { anchors: [], blobs: [] }

function stubObjectUrls(): void {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((blob: Blob) => {
      recorded.blobs.push(blob)
      return 'blob:svg-editor'
    }),
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
}

describe('web platform', () => {
  beforeEach(() => {
    recorded.anchors = []
    recorded.blobs = []
    resetWebFileHandles()
    stubObjectUrls()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      recorded.anchors.push(this)
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('without the File System Access API', () => {
    it('saves through a download anchor and reports no reusable path', async () => {
      const handle = await webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: '{"version":1}',
      })

      expect(handle).toEqual({ path: null, name: 'demo.svg-editor.json' })
      expect(recorded.anchors).toHaveLength(1)
      expect(recorded.anchors[0].download).toBe('demo.svg-editor.json')
      expect(recorded.anchors[0].isConnected).toBe(false)
      expect(recorded.blobs[0].type).toBe('application/json')
      expect(recorded.blobs[0].size).toBe('{"version":1}'.length)
    })

    it('refuses to overwrite in place, so callers fall back to Save As', async () => {
      await expect(webPlatform.saveFile({ path: null, name: 'demo.svg-editor.json' }, 'x')).resolves.toBe(false)
      await expect(webPlatform.saveFile({ path: 'fsa:99:gone.json', name: 'gone.json' }, 'x')).resolves.toBe(false)
    })

    it('has no destination path to offer, which keeps video export desktop-only', async () => {
      await expect(webPlatform.chooseSavePath({ suggestedName: 'demo.mp4', filters: SVG_FILTERS })).resolves.toBeNull()
    })
  })

  describe('with the File System Access API', () => {
    let writes: string[]
    let closed: number
    let picker: ReturnType<typeof vi.fn>

    beforeEach(() => {
      writes = []
      closed = 0
      picker = vi.fn(async () => ({
        name: 'chosen.svg-editor.json',
        createWritable: async () => ({
          write: async (contents: string) => {
            writes.push(contents)
          },
          close: async () => {
            closed += 1
          },
        }),
      }))
      vi.stubGlobal('showSaveFilePicker', picker)
    })

    it('writes through the picked handle instead of downloading', async () => {
      const handle = await webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: 'first',
      })

      expect(picker).toHaveBeenCalledWith({
        suggestedName: 'demo.svg-editor.json',
        types: [{ description: 'SVG Editor project', accept: { 'application/json': ['.svg-editor.json'] } }],
      })
      expect(handle?.name).toBe('chosen.svg-editor.json')
      expect(handle?.path).toMatch(/^fsa:\d+:chosen\.svg-editor\.json$/)
      expect(writes).toEqual(['first'])
      expect(closed).toBe(1)
      expect(recorded.anchors).toHaveLength(0)
    })

    it('overwrites the same file on a later saveFile', async () => {
      const handle = await webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: 'first',
      })

      await expect(webPlatform.saveFile(handle!, 'second')).resolves.toBe(true)
      expect(writes).toEqual(['first', 'second'])
      expect(picker).toHaveBeenCalledTimes(1)
    })

    it('returns null when the picker is dismissed', async () => {
      const abort = new Error('The user aborted a request.')
      abort.name = 'AbortError'
      picker.mockRejectedValueOnce(abort)

      await expect(webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: 'first',
      })).resolves.toBeNull()
      expect(recorded.anchors).toHaveLength(0)
    })

    it('falls back to a download when the picker fails for another reason', async () => {
      picker.mockRejectedValueOnce(new Error('boom'))

      const handle = await webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: 'first',
      })

      expect(handle).toEqual({ path: null, name: 'demo.svg-editor.json' })
      expect(recorded.anchors).toHaveLength(1)
    })

    it('reports a failed in-place write so the caller can ask for a new file', async () => {
      let attempts = 0
      picker.mockResolvedValueOnce({
        name: 'flaky.svg-editor.json',
        createWritable: async () => {
          attempts += 1
          if (attempts > 1) {
            const denied = new Error('permission revoked')
            denied.name = 'NotAllowedError'
            throw denied
          }
          return { write: async () => undefined, close: async () => undefined }
        },
      })

      const handle = await webPlatform.saveFileAs({
        suggestedName: 'demo.svg-editor.json',
        filters: PROJECT_FILTERS,
        text: 'first',
      })

      await expect(webPlatform.saveFile(handle!, 'second')).resolves.toBe(false)
    })
  })

  describe('opening files', () => {
    it('reads the file the user picked through the input element', async () => {
      // jsdom's File has no `text()`, so the browser method is supplied here.
      const file = Object.assign(new File(['<svg/>'], 'art.svg', { type: 'image/svg+xml' }), {
        text: async () => '<svg/>',
      })
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
        Object.defineProperty(this, 'files', { configurable: true, value: [file] })
        expect(this.accept).toBe('.svg')
        this.dispatchEvent(new Event('change'))
      })

      const picked = await webPlatform.openFile({ filters: SVG_FILTERS })

      expect(picked?.handle).toEqual({ path: null, name: 'art.svg' })
      expect(picked?.text).toBe('<svg/>')
    })

    it('resolves to null when the picker is cancelled', async () => {
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
        this.dispatchEvent(new Event('cancel'))
      })

      await expect(webPlatform.openFile({ filters: SVG_FILTERS })).resolves.toBeNull()
    })
  })

  describe('window integration', () => {
    it('names the browser tab', () => {
      webPlatform.setWindowTitle('● Demo — SVG Editor')
      expect(document.title).toBe('● Demo — SVG Editor')
    })

    it('asks the browser to confirm an unload until it is disposed', () => {
      const dispose = webPlatform.onCloseRequested(async () => true)

      const guarded = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(guarded)
      expect(guarded.defaultPrevented).toBe(true)

      dispose()
      const unguarded = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(unguarded)
      expect(unguarded.defaultPrevented).toBe(false)
    })
  })
})
