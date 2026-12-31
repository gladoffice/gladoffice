// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'This page opens files that other websites send to GladOffice. No website is sending one now.',
  openHome: 'Go to GladOffice',
  openWaiting: 'Waiting for the file from {site}…',
  openAsk: '{site} wants to open {name} in GladOffice',
  openAskMore:
    'The file opens on this device. When you save it in GladOffice, the edited file goes back to {site}.',
  openOpen: 'Open',
  openCancel: 'Cancel',
  openDone: 'Done. You can close this tab.',
  openKeep: 'Keep this tab open while you edit',
  openKeepMore:
    '{name} opened in a new tab. When you save it there, it goes back to {site} through this tab.',
  openAgain: 'Open again',
  openDownloadAsk: 'Download {name} from {site} and open it in GladOffice?',
  openDownloadMore: '{site} sees that you download the file. Your edits do not go back to it.',
  openDownload: 'Download',
  openLoading: 'Downloading {name} from {site}…',
  openReady: '{name} is downloaded',
  openKeepHere: '{name} opened in a new tab. You can close this one.',
  openFailed:
    '{name} could not be downloaded. It may be gone, or {site} does not let other websites read it.',
  openTryAgain: 'Try again',
  sentGone: 'The file is no longer there. Open it from the website again.',
  sentSavesBack: 'Saving {name} sends it back to {site}.',
  send_closed:
    'The tab that links this file to {site} is closed, so it cannot be sent back. Your changes are kept on this device.',
  send_refused: '{site} did not take the file. Your changes are kept on this device.',
  send_silent: '{site} did not confirm that it has the file. Your changes are kept on this device.',
} satisfies Record<keyof typeof en, string>
