// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Công cụ',
  failed: 'Không mở được công cụ: {error}',
  copy: 'Sao chép',
  copied: 'Đã sao chép',
  notCopied: 'Trình duyệt không cho phép sao chép.',
  files: 'Tệp',
  everyday: 'Dùng hằng ngày',
  'short_merge-pdf': 'Gộp PDF',
  'short_compress-pictures': 'Nén hình ảnh',
  'short_remove-background': 'Xóa nền',
  'short_picture-text': 'Lấy văn bản từ hình ảnh',
  'short_recording-text': 'Lấy văn bản từ bản ghi âm',
  tool_calculator: 'Máy tính',
  tool_qr: 'Mã QR',
  tool_zones: 'Múi giờ',
  tool_timer: 'Hẹn giờ',
  tool_dates: 'Ngày tháng',
  tool_units: 'Đơn vị',
  tool_text: 'Văn bản',
  about_calculator: 'Phép tính, phần trăm và khoản vay',
  about_qr: 'Tạo hoặc đọc mã QR',
  about_zones: 'Cùng một thời điểm ở nhiều thành phố',
  about_timer: 'Đếm ngược và bấm giờ',
  about_dates: 'Lịch, ngày nghỉ lễ và khoảng cách giữa hai ngày',
  about_units: 'Độ dài, cân nặng, nhiệt độ và nhiều đơn vị khác',
  about_text: 'Đếm, sắp xếp, dọn và so sánh văn bản',
  words_convert:
    'đổi định dạng tệp, chuyển đổi file, đổi đuôi file, chuyển nhiều tệp cùng lúc, chuyển định dạng hàng loạt',
  words_calculator: 'phần trăm, giảm giá, chiết khấu, khoản vay, lãi suất, trả góp, tính tổng',
  words_qr:
    'mã vạch, quét mã, đọc mã, quét bằng camera, quét mã từ ảnh, mã wi-fi, mã danh thiếp, vcard',
  words_zones:
    'đồng hồ thế giới, giờ thế giới, chênh lệch giờ, chênh lệch múi giờ, so giờ, giờ hiện tại, utc, gmt',
  words_timer: 'bấm giờ, đồng hồ bấm giờ, đếm ngược, báo thức, hẹn giờ nấu ăn, tính giờ từng vòng',
  words_dates:
    'ngày lễ, ngày nghỉ lễ, lịch nghỉ lễ, lịch, tuổi, tính tuổi, sinh nhật, ngày sinh, số ngày giữa hai ngày, còn bao nhiêu ngày, ngày làm việc, cộng ngày',
  words_units:
    'đổi đơn vị, độ dài, cân nặng, nhiệt độ, diện tích, thể tích, tốc độ, dữ liệu, mét, centimet, kilôgam, độ c, mét vuông, lít, km/h, megabyte',
  words_text:
    'đếm từ, đếm ký tự, đếm chữ, so sánh văn bản, tìm chỗ khác nhau, sắp xếp dòng, xóa dòng trùng, chữ hoa, chữ thường',
  'words_merge-pdf':
    'ghép pdf, nối pdf, hợp nhất pdf, gộp tệp pdf, ghép trang pdf, gộp nhiều pdf thành một tệp',
  'words_compress-pictures':
    'giảm dung lượng ảnh, thu nhỏ ảnh, nén ảnh, giảm kích thước ảnh, đổi kích thước ảnh, làm nhẹ ảnh',
  'words_remove-background':
    'tách nền, xóa phông nền, tách chủ thể, cắt người khỏi nền, nền trong suốt',
  'words_picture-text':
    'ocr, quét chữ, nhận dạng ký tự, trích xuất chữ, chuyển ảnh thành chữ, lấy chữ từ ảnh chụp, đọc chữ từ bản scan',
  'words_recording-text':
    'gỡ băng, chép lời từ bản ghi, chuyển file ghi âm thành văn bản, chuyển tệp âm thanh thành chữ, chép lời phỏng vấn',
} satisfies Record<keyof typeof en, string>
