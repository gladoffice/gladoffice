// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Vừa với chiều rộng (tối đa 100%)',
  regions: 'Chuyển giữa thanh trên cùng và trình chỉnh sửa',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Thu giai điệu',
  humCountIn: 'Hát sau khi đếm lấy nhịp: {beats}',
  humRecording: 'Đang thu. Hãy hát hoặc ngân nga một bè giai điệu.',
  humLevel: 'Mức tín hiệu đầu vào',
  humStop: 'Dừng',
  humAnalysing: 'Đang nghe giai điệu…',
  humSummary: '{notes} nốt trong {bars} ô nhịp, hát ở giọng {key}',
  humPreview: 'Các nốt thu được theo từng ô nhịp',
  humGrid: 'Lưới',
  humEighths: 'Nốt móc đơn',
  humSixteenths: 'Nốt móc kép',
  humOctave: 'Quãng tám',
  humOctaveDown: 'Hạ một quãng tám',
  humOctaveUp: 'Nâng một quãng tám',
  humAsSung: 'Như đã hát',
  humAsSungTooltip: 'Ghi các nốt đúng như đã hát, không chỉnh về thang âm của giọng đang dùng',
  humToKey: 'Chuyển về giọng của bản nhạc ({key})',
  humInsert: 'Chèn',
  humAgain: 'Thu lại',
  humDenied:
    'Quyền dùng micrô đã bị từ chối. Hãy cho phép trang này dùng micrô trong phần cài đặt trang web của trình duyệt rồi thử lại.',
  humNoMicrophone: 'Không tìm thấy micrô. Hãy kết nối micrô rồi thử lại.',
  humUnsupported: 'Trình duyệt này không thu được âm thanh từ micrô.',
  humNothing: 'Không nghe thấy giai điệu. Hãy hát hoặc ngân nga to hơn một chút, từng nốt một.',
  humFailed: 'Không thu được giai điệu: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
