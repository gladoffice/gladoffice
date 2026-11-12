// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: '视频',
  play: '播放',
  pause: '暂停',
  frameBack: '上一帧',
  frameForward: '下一帧',
  position: '位置',
  speed: '速度',
  volume: '音量',
  mute: '静音',
  unmute: '取消静音',
  fullScreen: '全屏',
  exitFullScreen: '退出全屏',
  markStart: '设为起点',
  markEnd: '设为终点',
  clearPart: '清除片段',
  part: '片段{start} – {end}',
  saveFrame: '将当前帧保存为PNG',
  editFrame: '在图片中编辑当前帧',
  cannotPlay: '此浏览器无法播放这个视频',
  saveFailed: '无法将此视频保存为该格式',
  noSound: '此浏览器无法对{format}的音频进行编码：保存的视频没有声音',
  scaledDown: '此浏览器无法以此视频尺寸编码{format}：已保存为{width} × {height}',
} satisfies Record<keyof typeof en, string>
