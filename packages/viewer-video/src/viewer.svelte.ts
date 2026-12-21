// SPDX-License-Identifier: Apache-2.0
/** The video viewer (docs/spec/viewers.md, Video): the file in the browser's own <video>. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { BrowserLimitError } from '@gladoffice/platform/browser-limit'
import { playbackReporter } from '@gladoffice/platform/playback'
import { baseName, type Converter, type Viewer } from '@gladoffice/viewer-kit'
import { rangeOf, type Cut } from './cut'
import { browserEnv, videoFormats } from './formats'
import { GIF_START, type GifSettings } from './gif-settings'
import { finiteDuration } from './hidden-video'
import { stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import VideoView from './VideoView.svelte'

/** what the view and Save As share */
export interface VideoUi {
  strings: Strings
  lang: ReturnType<typeof uiLang>
  /** the marked part; null is the whole video */
  cut: Cut | null
  /** the stage's note: a picture this browser cannot decode */
  note: Key | null
  /** why the last frame was not grabbed or saved */
  failure: string
}

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

/** the video's metadata loaded, with a duration (a recorded WebM may first say Infinity) */
async function loaded(video: HTMLVideoElement): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => reject(new Error('unsupported'))
  })
  await finiteDuration(video)
}

export async function openVideo(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  const ui: VideoUi = $state({
    strings: await stringsFor(lang),
    lang,
    cut: null,
    note: null,
    failure: '',
  })
  const ext = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ''
  const blob = new Blob([file.bytes.slice()], { type: TYPES[ext] ?? file.mimeType })
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.preload = 'auto'
  video.playsInline = true
  video.src = url
  try {
    await loaded(video)
  } catch (error) {
    URL.revokeObjectURL(url)
    // the container says why: damaged, or a known limit of this browser
    const { openFailure, readTracks } = await import('./failure')
    if (openFailure(await readTracks(blob)) === 'damaged')
      throw new Error(text(ui.strings, ui.lang, 'damaged'), { cause: error })
    throw new BrowserLimitError(text(ui.strings, ui.lang, 'cannotPlay'), { cause: error })
  }
  // no width: a picture this browser cannot decode, or no picture at all (sound in an MP4)
  if (!video.videoWidth)
    void import('./failure').then(async ({ pictureNote, readTracks }) => {
      ui.note = pictureNote(await readTracks(blob))
    })

  // the tab's speaker and its playback control (docs/spec/shell.md, Playback control on the
  // tab): paused once it was heard, until it ends or the tab stops it
  let heard = false
  const sound = playbackReporter(context.onPlaying, () => {
    const playing = !video.paused && !video.ended && !video.muted && video.volume > 0
    if (playing) heard = true
    else if (video.ended) heard = false
    return {
      playing,
      paused: heard && video.paused,
      position: video.currentTime,
      length: video.duration,
      seekable: true,
    }
  })
  const playing = () => sound.update()
  const EVENTS = ['play', 'pause', 'ended', 'volumechange', 'seeked']
  for (const e of EVENTS) video.addEventListener(e, playing)

  // closing the viewer cancels a Save As still converting (and the AAC encoder's Worker)
  const closing = new AbortController()
  const formats = await videoFormats(browserEnv(video.videoWidth, video.videoHeight))
  // the GIF's width and rate chosen last in this tab; an AI's save takes them unasked
  let gifChoice: GifSettings = { ...GIF_START }
  const converters: Converter[] = formats.map(({ route, ...format }) => ({
    ...format,
    async convert({ onProgress, ask }) {
      if (route.kind === 'gif' && ask && root) {
        const { askGif } = await import('./ask-gif')
        const t = (key: Key, params?: Record<string, string>) =>
          text(ui.strings, ui.lang, key, params)
        const chosen = await askGif(
          root,
          gifChoice,
          t,
          onProgress && (() => onProgress(0, 0)),
          closing.signal,
        )
        if (!chosen) throw new DOMException('Save canceled', 'AbortError')
        gifChoice = chosen
      }
      try {
        const { encodeRange } = await import('./encode')
        const { bytes, notices } = await encodeRange(
          blob,
          url,
          format.id,
          route.kind === 'gif' ? { ...route, ...gifChoice } : route,
          rangeOf(ui.cut, video.duration),
          onProgress,
          closing.signal,
        )
        // no sound, scaled down: the shell shows these once the file is written
        return { bytes, notices: notices.map((n) => text(ui.strings, ui.lang, n.key, n.params)) }
      } catch (error) {
        throw new Error(text(ui.strings, ui.lang, 'saveFailed'), { cause: error })
      }
    },
  }))

  /** the frame on screen as a PNG, saved through the shell or opened in an Image tab */
  async function grab(to: 'save' | 'edit') {
    const { grabFrame } = await import('./encode')
    const stamp = video.currentTime.toFixed(2).replace('.', '_')
    const frame: OfficeFile = {
      id: crypto.randomUUID(),
      name: `${baseName(file.name)}-${stamp}s.png`,
      bytes: await grabFrame(video),
      mimeType: 'image/png',
      lastModified: Date.now(),
    }
    if (to === 'edit' && context.openNew) context.openNew(frame)
    else await context.exportFile(frame)
  }
  const onFrame = (to: 'save' | 'edit') => {
    ui.failure = ''
    grab(to).catch((error: unknown) => {
      ui.failure = error instanceof Error ? error.message : String(error)
    })
  }

  let root: HTMLElement | null = null
  return {
    converters,
    mount(target) {
      root = target
      const app = mount(VideoView, {
        target,
        props: { video, ui, canEdit: Boolean(context.openNew), onFrame },
      })
      return () => {
        closing.abort()
        video.pause()
        for (const e of EVENTS) video.removeEventListener(e, playing)
        sound.dispose()
        void unmount(app)
        video.removeAttribute('src')
        video.load()
        URL.revokeObjectURL(url)
      }
    },
    async setLang(code) {
      const next = uiLang(code)
      const strings = await stringsFor(next)
      ui.strings = strings
      ui.lang = next
    },
    focus: () => root?.querySelector<HTMLElement>('[data-vv-play]')?.focus(),
    playback(command) {
      if (command.action === 'play') void video.play().catch(() => sound.update())
      else if (command.action === 'pause') video.pause()
      else if (command.action === 'seek')
        video.currentTime = Math.max(0, Math.min(command.position, video.duration))
      else {
        heard = false
        video.pause()
        video.currentTime = 0
        sound.update()
      }
    },
    reader: () =>
      import('./reader').then((m) =>
        m.videoReader(
          {
            name: file.name,
            size: file.bytes.byteLength,
            duration: video.duration,
            width: video.videoWidth,
            height: video.videoHeight,
          },
          () => m.probeTracks(blob),
        ),
      ),
  }
}
