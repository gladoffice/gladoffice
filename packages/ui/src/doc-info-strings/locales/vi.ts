// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Tác giả',
  authorName: 'Tên',
  authorRole: 'Vai trò',
  addAuthor: 'Thêm tác giả',
  removeAuthor: 'Xóa',
  description: 'Mô tả',
  language: 'Ngôn ngữ',
  languageError: 'Nhập các thẻ ngôn ngữ như en hoặc zh-Hans, cách nhau bằng dấu phẩy.',
  limitError: 'Dùng tối đa 100 mục, mỗi mục không quá 4.096 ký tự.',
  license: 'Giấy phép',
  licenseError: 'Dùng biểu thức giấy phép SPDX như CC-BY-4.0 hoặc MIT OR Apache-2.0.',
  licenseText: 'Nội dung giấy phép',
  source: 'Nguồn',
  roleAuthor: 'Tác giả',
  roleComposer: 'Người soạn nhạc',
  roleLyricist: 'Người viết lời',
  roleArranger: 'Người chuyển soạn',
  roleArtist: 'Nghệ sĩ',
  roleEditor: 'Biên tập viên',
  roleTranslator: 'Dịch giả',
  roleIllustrator: 'Họa sĩ minh họa',
} satisfies Record<keyof typeof en, string>
