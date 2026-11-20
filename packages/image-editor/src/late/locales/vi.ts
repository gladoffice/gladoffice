// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Xoay theo góc chỉ định',
  rotateAngleField: 'Góc',
  rotateAngleHint:
    'Giá trị dương xoay theo chiều kim đồng hồ, giá trị âm xoay ngược chiều kim đồng hồ.',
  transform: 'Biến đổi',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Kéo một góc để làm méo, Shift+kéo để đổi tỷ lệ, kéo bên trong để di chuyển',
  textHint: 'Nhập văn bản, rồi nhấn Ctrl+Enter hoặc nhấp ra ngoài',
  copyPressKeys: 'Không thể ghi vào bảng nhớ tạm tại đây. Hãy nhấn {keys} thay thế.',
  removingBackground: 'Đang xóa nền…',
  magneticHint: 'Nhấp để bắt đầu, di theo cạnh, nhấp đúp hoặc nhấn Enter để đóng',
  penHint: 'Nhấp để thêm điểm, kéo để tạo điểm mượt; nhấp vào điểm đầu tiên để đóng',
  warpHint: 'Kéo một điểm để uốn cong ảnh; Enter để áp dụng, Esc để hủy',
  sampleAllLayers: 'Lấy mẫu mọi lớp',
  swapSides: 'Hoán đổi chiều rộng và chiều cao',
  foregroundToTransparent: 'Từ nền trước sang trong suốt',
  batchFailed: 'Không thể xuất ảnh: {error}',
  batchProgress: '{current}/{total}',
} satisfies Record<keyof typeof en, string>
