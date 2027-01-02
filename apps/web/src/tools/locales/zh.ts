// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '工具',
  failed: '无法打开工具：{error}',
  copy: '复制',
  copied: '已复制',
  notCopied: '浏览器不允许复制。',
  files: '文件',
  everyday: '日常工具',
  'short_merge-pdf': '合并PDF',
  'short_compress-pictures': '压缩图片',
  'short_remove-background': '去背景（抠图）',
  'short_picture-text': '提取图片文字',
  'short_recording-text': '录音转文字',
  tool_calculator: '计算器',
  tool_qr: '二维码',
  tool_zones: '时区',
  tool_timer: '计时器',
  tool_dates: '日期',
  tool_units: '单位换算',
  tool_text: '文本',
  about_calculator: '算式、百分比和贷款',
  about_qr: '生成或识别二维码',
  about_zones: '查看同一时刻各城市的时间',
  about_timer: '倒计时和秒表',
  about_dates: '日历、法定节假日和日期间隔',
  about_units: '长度、重量、温度等',
  about_text: '统计、排序、整理和比较',
  words_convert:
    '格式转换, 文件格式转换, 文件转换, 批量改格式, 多文件转换, 批量转格式, 转档, 批次转档',
  words_calculator:
    '算术, 四则运算, 百分比, 百分率, 折扣, 打折, 贷款, 房贷, 利息, 利率, 月供, 几折, 折扣试算, 房贷试算, 月付金, 本息摊还',
  words_qr:
    '扫码, 扫描二维码, 图片扫码, 相机扫码, 条形码, 条码, wifi二维码, wi-fi二维码, 名片二维码, 联系人二维码, vcard, 二维条码, 扫qr code',
  words_zones:
    '世界时钟, 世界时间, 时差, 时差换算, 当地时间, 跨时区会议, utc, gmt, 时区换算, 现在几点, 夏令时间',
  words_timer:
    '倒计时, 秒表, 闹钟, 厨房定时, 煮蛋计时, 分段计时, 计圈, 定时提醒, 倒数, 倒数计时, 码表, 单圈时间',
  words_dates:
    '节假日, 法定假日, 法定节假日, 放假安排, 日历, 年龄, 生日, 相隔几天, 天数计算, 工作日, 日期加减, 加几天, 行事历, 国定假日, 连假, 补假, 上班日',
  words_units:
    '单位转换, 长度换算, 重量换算, 温度换算, 面积换算, 体积换算, 速度换算, 数据单位换算, 英寸, 厘米, 公斤, 华氏度, 摄氏度, 平方米, 毫升, 字节, 公分, 公尺, 平方公尺, 公升, 英吋',
  words_text:
    '文字统计, 字数统计, 单词计数, 字符统计, 文本对比, 文本比较, 按行排序, 删除重复行, 文本去重, 大小写转换, 转大写, 转小写, 算字数, 文字比对, 移除重复行',
  'words_merge-pdf': 'pdf合并, pdf拼接, 拼接pdf, pdf合订, 多个pdf合成一个, 合并',
  'words_compress-pictures':
    '图片压缩, 缩小图片, 照片压缩, 减小图片体积, 缩小图片尺寸, jpg压缩, 图片减肥, 图档压缩, 照片缩档, 图片瘦身',
  'words_remove-background':
    '抠图, 去底, 透明背景, 去掉背景, 人像抠图, 提取前景, 抠出主体, 照片抠图, 图片抠图, 透明底',
  'words_picture-text':
    'ocr, 文字识别, 图片识字, 照片转文字, 扫描件转文字, 提取照片文字, 识别图中文字, 图片转文字, 文字辨识, 图档转文字',
  'words_recording-text':
    '音频转文字, 音频转录, 语音文件转文字, 录音识别, 会议录音转写, mp3转文字, wav转文字, 逐字稿, 听打, 语音辨识, 语音转文字, 录音档转文字',
} satisfies Record<keyof typeof en, string>
