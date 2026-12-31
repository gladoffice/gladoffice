// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'このページは、他のWebサイトがGladOfficeに送るファイルを開くためのものです。現在、ファイルを送信しているWebサイトはありません。',
  openHome: 'GladOfficeを開く',
  openWaiting: '{site}からのファイルを待っています…',
  openAsk: '{site}がGladOfficeで{name}を開こうとしています',
  openAskMore:
    'ファイルはこの端末で開きます。GladOfficeで保存すると、編集後のファイルは{site}に返送されます。',
  openOpen: '開く',
  openCancel: 'キャンセル',
  openDone: '完了しました。このタブは閉じてかまいません。',
  openKeep: '編集中はこのタブを開いたままにしてください',
  openKeepMore:
    '{name}を新しいタブで開きました。そのタブで保存すると、このタブを経由して{site}に返送されます。',
  openAgain: 'もう一度開く',
  openDownloadAsk: '{site}から{name}をダウンロードして、GladOfficeで開きますか？',
  openDownloadMore:
    'ファイルをダウンロードしたことは{site}に伝わります。編集内容は返送されません。',
  openDownload: 'ダウンロード',
  openLoading: '{site}から{name}をダウンロードしています…',
  openReady: '{name}をダウンロードしました',
  openKeepHere: '{name}を新しいタブで開きました。このタブは閉じてかまいません。',
  openFailed:
    '{name}をダウンロードできませんでした。削除されたか、{site}が他のWebサイトからの読み取りを許可していない可能性があります。',
  openTryAgain: '再試行',
  sentGone: 'ファイルはもう残っていません。Webサイトからもう一度開いてください。',
  sentSavesBack: '{name}を保存すると{site}に返送されます。',
  send_closed:
    'このファイルを{site}につなぐタブが閉じられたため、返送できません。変更内容はこの端末に保持されています。',
  send_refused: '{site}がファイルを受け付けませんでした。変更内容はこの端末に保持されています。',
  send_silent:
    '{site}からファイルの受け取りが確認できませんでした。変更内容はこの端末に保持されています。',
} satisfies Record<keyof typeof en, string>
