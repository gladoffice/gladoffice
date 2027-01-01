// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: '生成图片',
  fillTitle: '生成式填充',
  prompt: '描述图片',
  fillPrompt: '描述要在选区中填充的内容',
  shape: '形状',
  fromFrame: '画框的形状',
  landscape: '横向',
  square: '方形',
  portrait: '纵向',
  model: '模型ID',
  cost: '点击“生成”会将描述发送给{provider}（你自己的AI服务商），服务商会就此图片向你收费。',
  fillCost:
    '点击“生成”会将描述和选区周围的图片部分发送给{provider}（你自己的AI服务商），服务商会就此图片向你收费。',
  generate: '生成',
  cancel: '取消',
  close: '关闭',
  started: 'Generating the picture…',
  working: '正在生成图片…{seconds}秒。即使取消，{provider}仍可能向你收费。',
  refused: '{provider}根据其内容规则拒绝了此描述。请修改后重试。',
  noPicture: '{provider}未返回图片。它可能拒绝了该描述：请修改后重试。',
  changed: 'AI设置已更改，因此未发送任何内容。请关闭此窗口后重试。',
  change: '修改现有图片',
  changePrompt: '描述要修改的内容',
  changeCost:
    '点击“生成”会将描述和现有图片（按裁剪后的样子，不含滤镜和形状）发送给{provider}（你自己的AI服务商），服务商会就此图片向你收费。',
  count: '可供选择的图片数量',
  each: '{provider}会按每张图片向你收费。',
  choose: '选择要使用的图片。其他图片不会保留，点击“取消”会全部丢弃。',
  option: '图片{number}',
  unreadable: '无法读取此图片，因此未发送任何内容。',
} satisfies PictureStrings
