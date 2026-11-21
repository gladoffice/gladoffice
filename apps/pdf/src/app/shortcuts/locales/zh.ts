// SPDX-License-Identifier: Apache-2.0
import type { en } from './en';

export default {
  scGroupFile: '文件',
  scGroupView: '视图',
  scGroupMove: '在文档中移动',
  scGroupEdit: '编辑',
  scGroupTools: '工具',
  scGroupText: '编辑文字',
  scOpen: '打开',
  scSave: '保存',
  scSaveAs: '另存为',
  scFind: '查找',
  scPage: '上一页或下一页',
  scScreen: '向下或向上翻一屏',
  scEdge: '跳到文档开头或末尾',
  scUndo: '撤销',
  scRedo: '重做',
  scCopy: '复制所选文字或图片',
  scDelete: '删除所选批注或表单字段',
  scEscape: '关闭查找、取消选择或切回抓手工具',
  scDuplicate: '创建所选文字的副本',
  scSelectAll: '选择全部文字',
  scMerge: '合并所选文本框',
  scDeleteText: '删除所选文字或图片',
  scLeave: '取消选择或退出文字编辑',
  scSearchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>;
