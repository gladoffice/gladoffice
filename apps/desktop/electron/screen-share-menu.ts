// SPDX-License-Identifier: Apache-2.0
// Electron's side of sharing the screen (screen-share.ts): what there is to share, the menu to
// choose from, and the answer to `getDisplayMedia`.
import {
  Menu,
  desktopCapturer,
  screen,
  type BrowserWindow,
  type DesktopCapturerSource,
  type Session,
} from 'electron'
import { ScreenShare } from './screen-share'

/** some systems report the menu closed before the click on its item */
const CLICK_MS = 200

const choose = (window: BrowserWindow, sources: DesktopCapturerSource[]) =>
  new Promise<DesktopCapturerSource | null>((resolve) => {
    const items = sources.map((source) => ({
      // a menu reads & as the mark of a key
      label: source.name.replaceAll('&', '&&'),
      icon: source.thumbnail,
      click: () => resolve(source),
    }))
    const screens = sources.filter(({ id }) => id.startsWith('screen:')).length
    Menu.buildFromTemplate([
      ...items.slice(0, screens),
      { type: 'separator' },
      ...items.slice(screens),
    ]).popup({ window, callback: () => setTimeout(() => resolve(null), CLICK_MS) })
  })

export function shareScreen(session: Session, window: () => BrowserWindow) {
  const share = new ScreenShare<DesktopCapturerSource>({
    sources: async () => {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 96, height: 54 },
      })
      return sources.sort((a, b) => a.id.localeCompare(b.id, 'en'))
    },
    choose: (sources) => choose(window(), sources),
    bounds: (display) => screen.getAllDisplays().find(({ id }) => String(id) === display)?.bounds,
    pointer: () => screen.getCursorScreenPoint(),
    // the display's name alone is also set where the app itself runs on X11
    wayland:
      process.platform === 'linux' &&
      !!process.env.WAYLAND_DISPLAY &&
      process.env.XDG_SESSION_TYPE === 'wayland',
  })
  session.setDisplayMediaRequestHandler(
    (request, callback) =>
      void share
        .pick()
        .then((video) =>
          callback(
            video && {
              video,
              // Chromium records the computer's sound on Windows only, and all of it: not with a
              // window, whose sound alone is meant
              ...(request.audioRequested &&
              process.platform === 'win32' &&
              video.id.startsWith('screen:')
                ? { audio: 'loopback' as const }
                : {}),
            },
          ),
        )
        .catch((error: unknown) => {
          console.warn('The screen could not be shared', error)
          callback(null)
        }),
    { useSystemPicker: true },
  )
  return share
}
