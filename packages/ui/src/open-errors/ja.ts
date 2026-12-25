// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'このファイルはパスワードで保護されています。先にOfficeでパスワードなしで保存してから、ここで開いてください。',
  converterOffline:
    'この形式にはドキュメントコンバーターが必要ですが、このデバイスにはまだありません。一度インターネットに接続してダウンロードしてから、もう一度お試しください。',
  encryptionUnsupported:
    'このファイルは、GladOfficeでは開けない暗号化方式を使っています。先にOfficeでパスワードなしで保存してください。',
  encryptedDamaged: 'このパスワードで保護されたファイルは破損しています。',
  savedWithoutPassword:
    '{format}ファイルはパスワードなしで保存されました。パスワードを保持できるのはWord、Excel、PowerPointのファイルだけです。',
  textInPdfPicture:
    '次のテキストはページ画像の一部のため、PDFでの検索やコピーの対象になりません: {texts}',
} satisfies Record<keyof typeof en, string>
