// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: '数式を読み取れません。LaTeXを確認してください。',
  unknownCommand: '{n}文字目に不明なコマンド「{name}」があります。',
  unknownEnvironment: '{n}文字目に不明な環境「{name}」があります。',
  missingClose: '{n}文字目の「{name}」が閉じられていません。',
  unmatchedClose: '{n}文字目の「{name}」に対応する開き記号がありません。',
  missingArgument: '{n}文字目の「{name}」に引数がありません。',
  missingEnd: '{n}文字目の環境「{name}」が終了していません。',
  badDelimiter: '{n}文字目の「{name}」は括弧として使えません。',
  unexpected: '{n}文字目に予期しない「{name}」があります。',
} satisfies Record<keyof typeof en, string>
