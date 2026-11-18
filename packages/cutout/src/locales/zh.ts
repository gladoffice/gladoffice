// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '去背景（抠图）',
  method: '方式',
  oneClick: '一键抠图',
  byColor: '按颜色',
  original: '原图',
  result: '效果',
  firstUse: '仅需下载一次，约{size}',
  downloading: '正在下载…{percent}%',
  finding: '正在识别主体…',
  failed: '此设备无法使用“一键抠图”。请改用“按颜色”。',
  cannotChange: '无法在此处更改此图片。',
  colorToRemove: '要删除的颜色',
  clickColor: '单击要删除的颜色',
  tolerance: '容差',
  fromEdges: '仅限接触边缘的部分',
  apply: '应用',
  cancel: '取消',
  close: '关闭',
} satisfies Record<keyof typeof en, string>
