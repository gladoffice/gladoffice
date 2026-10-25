// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Ngắt dòng tự động',
  preview: 'Xem trước',
  find: 'Tìm',
  syntax: 'Cú pháp',
  plainText: 'Văn bản thuần',
  position: 'Dòng {line}, Cột {col}',
  print: 'In…',
  exportWord: 'Xuất sang Word…',
  checkSpelling: 'Kiểm tra chính tả',
  outline: 'Dàn bài',
  noHeadings: 'Chưa có tiêu đề',
  diagram: 'Sơ đồ',
  previewOf: 'Xem trước {name}',
  remoteNotLoaded: 'Nội dung từ các trang web khác không được tải trong bản xem trước này.',
  editorLabel: 'Văn bản của {name}',
  notText: '“{name}” không phải là tệp văn bản UTF-8 hoặc UTF-16 nên không thể chỉnh sửa tại đây.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
