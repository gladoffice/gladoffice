// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Trang này mở các tệp mà trang web khác gửi tới GladOffice. Hiện không có trang web nào đang gửi tệp.',
  openHome: 'Đến GladOffice',
  openWaiting: 'Đang chờ tệp từ {site}…',
  openAsk: '{site} muốn mở {name} trong GladOffice',
  openAskMore:
    'Tệp được mở trên thiết bị này. Khi bạn lưu trong GladOffice, tệp đã chỉnh sửa sẽ được gửi lại cho {site}.',
  openOpen: 'Mở',
  openCancel: 'Hủy',
  openDone: 'Xong. Bạn có thể đóng tab này.',
  openKeep: 'Giữ tab này mở trong khi bạn chỉnh sửa',
  openKeepMore:
    '{name} đã mở trong tab mới. Khi bạn lưu ở đó, tệp được gửi lại cho {site} qua tab này.',
  openAgain: 'Mở lại',
  openDownloadAsk: 'Tải {name} từ {site} và mở trong GladOffice?',
  openDownloadMore:
    '{site} biết rằng bạn tải tệp này. Các chỉnh sửa của bạn không được gửi lại cho trang đó.',
  openDownload: 'Tải xuống',
  openLoading: 'Đang tải {name} từ {site}…',
  openReady: 'Đã tải xong {name}',
  openKeepHere: '{name} đã mở trong tab mới. Bạn có thể đóng tab này.',
  openFailed:
    'Không tải được {name}. Tệp có thể không còn, hoặc {site} không cho trang web khác đọc tệp.',
  openTryAgain: 'Thử lại',
  sentGone: 'Tệp không còn ở đó. Hãy mở lại tệp từ trang web.',
  sentSavesBack: 'Lưu {name} sẽ gửi tệp trở lại {site}.',
  send_closed:
    'Tab liên kết tệp này với {site} đã đóng nên không thể gửi tệp trở lại. Thay đổi của bạn được giữ trên thiết bị này.',
  send_refused: '{site} không nhận tệp. Thay đổi của bạn được giữ trên thiết bị này.',
  send_silent:
    '{site} không xác nhận đã nhận được tệp. Thay đổi của bạn được giữ trên thiết bị này.',
} satisfies Record<keyof typeof en, string>
