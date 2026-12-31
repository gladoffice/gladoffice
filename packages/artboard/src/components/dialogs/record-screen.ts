// SPDX-License-Identifier: Apache-2.0
// A screen recorded as a scene of a video, with the voice and the camera
// (docs/spec/video.md, 15): what the dialog's Record does after it closed.
import { blobOf } from '@gladoffice/platform/base64'
import { electron } from '@gladoffice/platform/desktop-window'
import { releaseMicrophone as release } from '@gladoffice/platform/microphone'
import { nextOrder, effectsOf, setEffects } from '../../animation/effects'
import { t } from '../../i18n'
import { recordScreen } from '../../media/screenRecording'
import { editor, findElement } from '../../store/editorStore.svelte'
import { CAMERA_BITS } from '../../talk/camera'
import { Takes } from '../../talk/takes'
import type { TalkClip } from '../../types-show'
import { zoomStops, type ActionMark } from '../../video/action-zooms'
import { SCENE_MAX, videoFull } from '../../video/model'
import { addScreenScene } from '../../video/screen-scene'
import { zoomSteps } from '../../video/zoom-path'
import { toastWithUndo } from '../actions'
import type { EditorConfig } from '../config'
import { importMedia } from '../import-media'
import { offerRecording } from '../offer-recording'
import { toast } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { VOICE_TYPES } from '../video/audio/record'

/** small letters stay sharp when zoomed in on; ten minutes still fit in a data URL */
const SCREEN_BITS = 4_000_000

export interface ScreenDevices {
  screen: MediaStream
  voice?: MediaStream | undefined
  camera?: MediaStream | null
}

/** Records until it is stopped, puts the scene into the video and then its zooms. */
export async function recordScene(
  { screen, voice, camera }: ScreenDevices,
  zoom: boolean,
  { onBusy, saveExport }: Pick<EditorConfig, 'onBusy' | 'saveExport'>,
): Promise<void> {
  const page = editor.page.id
  let since = 0
  const clock = () => Math.round(performance.now() - since)
  const lost = (message: string) => () => void toast(message)
  let voices: Takes | undefined
  let pictures: Takes | undefined
  const pointer = zoom ? electron() : undefined
  let watched: Promise<unknown> | undefined

  const devices = [voice, camera].filter((stream) => !!stream)
  let recording: ReturnType<typeof recordScreen>
  try {
    recording = recordScreen(screen, {
      limit: SCENE_MAX,
      videoBitsPerSecond: SCREEN_BITS,
      onstart() {
        since = performance.now()
        voices =
          voice &&
          new Takes(
            voice,
            { types: VOICE_TYPES },
            clock,
            lost(t('The microphone stopped. What was recorded is kept.')),
          )
        pictures = camera
          ? new Takes(
              camera,
              {
                types: ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'],
                videoBitsPerSecond: CAMERA_BITS,
              },
              clock,
              lost(t('The camera picture stopped. What was recorded is kept.')),
            )
          : undefined
        voices?.next()
        pictures?.next()
        watched = pointer?.invoke('screen_pointer_start').catch(() => false)
      },
    })
  } catch {
    devices.forEach(release)
    return void toast(t('This browser could not record the screen.'))
  }
  ui.recording = recording
  const ended = onBusy?.(t('Recording'))
  let file: File | null
  let length = 0
  let marks: ActionMark[] | undefined
  let landed: { page: string; id: string } | undefined
  try {
    file = await recording.done
    length = Math.min(clock(), SCENE_MAX)
    voices?.stop()
    pictures?.stop()
    devices.forEach(release)
    const seen = await watched
      ?.then((on) => (on ? pointer!.invoke('screen_pointer_stop') : undefined))
      .catch(() => undefined)
    marks = (seen as [number, number, number][] | undefined)?.map(([at, x, y]) => ({
      at,
      box: [x, y, x, y],
    }))
    // the editor closed meanwhile (ui.reset): the recording is dropped
    if (ui.recording !== recording) return
    ui.recording = null
    if (!file) return
    // the screen's recording is kept whatever becomes of the voice and the camera
    const clips = (takes: Takes | undefined, message: string) =>
      takes?.clips(length).catch(() => (toast(message), [])) ?? []
    const sound = await clips(voices, t('The microphone could not be used.'))
    const picture = await clips(pictures, t('The camera could not be used.'))
    const media = videoFull(editor.doc) ? null : await importMedia(file, editor.doc.width)
    if (!media) return await offerAll(saveExport, file, sound, picture)
    let scene = ''
    const take = { screen: media, duration: length, voice: sound, camera: picture }
    editor.mapApart((doc) => void (scene = addScreenScene(doc, page, take)))
    if (editor.page.id === page) {
      editor.setPageIndex(editor.doc.pages.findIndex(({ id }) => id === scene))
      editor.select([media.id])
    }
    landed = { page: scene, id: media.id }
  } finally {
    ended?.()
  }
  if (zoom) await addZooms(landed, marks?.length ? marks : await watch(file), length)
}

/** a recording that cannot be decoded has no marks */
const watch = async (file: Blob) =>
  (await import('../../video/watch-clip')).watchClip(file).catch(() => [])

/** what the video cannot take, as files */
async function offerAll(
  save: EditorConfig['saveExport'],
  screen: File,
  voice: readonly TalkClip[],
  camera: readonly TalkClip[],
) {
  await offerRecording(save, screen, screen.name)
  for (const [clips, name] of [
    [voice, 'Voice Recording'],
    [camera, 'Camera Picture'],
  ] as const)
    for (const { src } of clips) {
      const blob = await blobOf(src)
      await offerRecording(save, blob, `${name}.${blob.type.endsWith('mp4') ? 'mp4' : 'webm'}`)
    }
}

/** the zooms of the recording `id`, unless it was changed or deleted while they were looked for */
function addZooms({ page, id }: { page: string; id: string }, marks: ActionMark[], length: number) {
  const untouched = (pages = editor.doc.pages) => {
    const scene = pages.find((p) => p.id === page)
    const el = scene && findElement(scene, id)
    return el?.type === 'media' && !el.time && !el.clip ? { scene: scene!, el } : null
  }
  if (!untouched()) return
  const stops = zoomStops(marks, length)
  if (!stops.length) return void toast(t('Nothing to zoom in on was found in the recording.'))
  editor.mapApart((doc) => {
    const { scene, el } = untouched(doc.pages)!
    setEffects(el, [...effectsOf(el), ...zoomSteps(stops, el, length, nextOrder(scene.elements))])
  })
  toastWithUndo(t('Zooms were added where things happen in the recording.'))
}
