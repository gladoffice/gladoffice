// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive opens in a window of its own.',
  cloudGoOn: 'Go on',
  cloudWaiting: 'Go on in the Google window. When you are done there, it closes by itself.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Open the window again',
  cloudWindowDone: 'Done. You can close this window.',
  cloudSaveWhere: 'Where in Google Drive should it be saved?',
  cloudMyDrive: 'My Drive',
  cloudChooseFolder: 'Choose a folder…',
  cloudChanged:
    '{name} was changed in Google Drive since it was opened here. Replace it with your version, or save yours as a copy?',
  cloudSaveCopy: 'Save as a copy',
  cloudKept: 'Your changes are kept on this device.',
  cloudError_offline: 'Google Drive cannot be reached. Check the connection.',
  'cloudError_signed-out': 'Google Drive did not accept the sign-in.',
  cloudError_gone: 'The file is no longer in Google Drive, or this Google account cannot open it.',
  cloudError_denied: 'Google Drive does not allow this for the file or folder.',
  cloudError_busy: 'Google Drive is busy. Try again in a few minutes.',
  cloudError_full: 'There is no room left in this Google Drive.',
  'cloudError_google-format':
    'This is a Google document. In Google Drive, download it as an Office file, then open that.',
  'cloudError_too-large': 'Files over 5 MB cannot be saved to Google Drive in this browser.',
  cloudError_unconfirmed: 'Google Drive did not confirm that the whole file arrived.',
  cloudError_failed: 'Google Drive answered with an error.',
} satisfies Record<keyof typeof en, string>
