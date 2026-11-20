// SPDX-License-Identifier: Apache-2.0
import type { en } from './en';

export default {
  scGroupFile: 'ファイル',
  scGroupView: '表示',
  scGroupMove: '文書内の移動',
  scGroupEdit: '編集',
  scGroupTools: 'ツール',
  scGroupText: 'テキストの編集',
  scOpen: '開く',
  scSave: '保存',
  scSaveAs: '名前を付けて保存',
  scFind: '検索',
  scPage: '前または次のページへ移動',
  scScreen: '1画面下または上へ移動',
  scEdge: '文書の先頭または末尾へ移動',
  scUndo: '元に戻す',
  scRedo: 'やり直し',
  scCopy: '選択したテキストまたは画像をコピー',
  scDelete: '選択したコメントまたはフォームフィールドを削除',
  scEscape: '検索を閉じる、選択を解除する、または手のひらツールに戻る',
  scDuplicate: '選択したテキストを複製',
  scSelectAll: 'すべてのテキストを選択',
  scMerge: '選択したテキストボックスを結合',
  scDeleteText: '選択したテキストまたは画像を削除',
  scLeave: '選択を解除するか、テキストの編集を終了',
  scSearchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>;
