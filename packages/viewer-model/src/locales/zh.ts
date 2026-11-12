// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D模型',
  editIn3d: 'Edit in 3D editor',
  resetView: '重置视图',
  wireframe: '线框',
  grid: '网格',
  axes: '坐标轴',
  size: '尺寸{x} × {y} × {z}',
  triangles: '三角形：{count}',
  vertices: '顶点：{count}',
  missing: '未加载，位于此文件之外：{names}',
  errorOutside: '此模型需要不包含在其中的文件：{names}',
  errorDecoder: '此模型需要未随附的解码器：{names}',
  errorUnreadable: '无法读取此模型',
  errorWebgl: '此浏览器无法显示3D模型(WebGL不可用)',
  saveFailed: '无法将此模型保存为该格式',
} satisfies Record<keyof typeof en, string>
