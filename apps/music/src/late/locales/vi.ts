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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Trường độ nốt',
  noteValuesDouble: 'Gấp đôi',
  noteValuesHalve: 'Giảm một nửa',
  noteValuesTooShort:
    'Một số nốt đã có trường độ ngắn nhất có thể ghi (nốt móc tư, 1/64 nốt tròn), nên không thể giảm trường độ còn một nửa.',
  noteValuesTuplet:
    'Một nhóm chia nốt bất quy tắc sẽ vượt qua vạch nhịp. Hãy chỉnh nhóm nốt đó trước.',
  noteValuesRefused: 'Không thể thay đổi trường độ nốt tại đây.',
} satisfies Record<keyof typeof en, string>
