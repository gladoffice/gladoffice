// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Driveが別ウィンドウで開きます。',
  cloudGoOn: '続行',
  cloudWaiting:
    'Googleのウィンドウで操作を続けてください。操作が完了すると、そのウィンドウは自動で閉じます。',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'ウィンドウを開き直す',
  cloudWindowDone: '完了しました。このウィンドウを閉じてかまいません。',
  cloudSaveWhere: 'Google Driveのどこに保存しますか？',
  cloudMyDrive: 'マイドライブ',
  cloudChooseFolder: 'フォルダーを選択…',
  cloudChanged:
    'ここで開いた後、Google Drive上の{name}が変更されました。編集した内容で上書きしますか、それともコピーとして保存しますか？',
  cloudSaveCopy: 'コピーとして保存',
  cloudKept: '変更内容はこのデバイスに保持されています。',
  cloudError_offline: 'Google Driveに接続できません。ネットワーク接続を確認してください。',
  'cloudError_signed-out': 'Google Driveへのログインが拒否されました。',
  cloudError_gone: 'ファイルがGoogle Driveにないか、このGoogleアカウントでは開けません。',
  cloudError_denied:
    'このファイルまたはフォルダーに対する操作は、Google Driveで許可されていません。',
  cloudError_busy: 'Google Driveが混み合っています。数分後にもう一度お試しください。',
  cloudError_full: 'このGoogle Driveに空き容量がありません。',
  'cloudError_google-format':
    'Google形式のドキュメントです。Google DriveからOffice形式でダウンロードし、そのファイルを開いてください。',
  'cloudError_too-large':
    'このブラウザーでは、5 MBを超えるファイルをGoogle Driveに保存できません。',
  cloudError_unconfirmed: 'Google Driveへのファイル転送が完了したことを確認できませんでした。',
  cloudError_failed: 'Google Driveからエラーが返されました。',
} satisfies Record<keyof typeof en, string>
