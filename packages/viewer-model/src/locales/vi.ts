// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Mô hình 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Đặt lại chế độ xem',
  wireframe: 'Khung dây',
  grid: 'Lưới',
  axes: 'Trục',
  size: 'Kích thước {x} × {y} × {z}',
  triangles: 'Tam giác: {count}',
  vertices: 'Đỉnh: {count}',
  missing: 'Chưa tải, nằm ngoài tệp này: {names}',
  errorOutside: 'Mô hình này cần các tệp không nằm trong nó: {names}',
  errorDecoder: 'Mô hình này cần một bộ giải mã chưa được đi kèm: {names}',
  errorUnreadable: 'Không thể đọc mô hình này',
  errorWebgl: 'Trình duyệt này không thể hiển thị mô hình 3D (không có WebGL)',
  saveFailed: 'Không thể lưu mô hình này ở định dạng này',
} satisfies Record<keyof typeof en, string>
