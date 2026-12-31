// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Về {topic}',
  notReady: 'Đã lưu cài đặt, nhưng trợ lý AI vẫn tắt cho đến khi kiểm tra kết nối thành công.',
  byokNote:
    'GladOffice không cung cấp máy chủ AI, tài khoản hay tín dụng. Chỉ “Dùng các cài đặt này”, “Kiểm tra kết nối”, “Gửi” và các lệnh AI bạn bắt đầu mới liên hệ với nhà cung cấp đã chọn, và nhà cung cấp có thể tính phí sử dụng.',
  provider: 'Nhà cung cấp',
  customProvider: 'Tùy chỉnh, tương thích OpenAI',
  customBaseUrl: 'URL gốc của API tùy chỉnh',
  hostsLabel: 'Các máy chủ khác mà ứng dụng được phép kết nối (mỗi dòng một máy chủ)',
  hostsNote: 'Máy chủ đã thêm sẽ có hiệu lực sau khi bạn tải lại trang.',
  hostNotAllowed:
    'Trang này không được phép kết nối tới {host}. Hãy thêm nó vào “Các máy chủ khác mà ứng dụng được phép kết nối”, rồi tải lại trang.',
  modelId: 'ID mô hình',
  modelPlaceholder: 'Dùng ID mô hình của nhà cung cấp',
  apiKey: 'Khóa API',
  remember: 'Ghi nhớ khóa của tôi trong trình duyệt này',
  rememberNote:
    'Không chọn: chỉ trong bộ nhớ, bị xóa khi đóng hoặc tải lại trang. Có chọn: lưu không mã hóa trong hồ sơ trình duyệt này cho đến khi bạn xóa khóa hoặc xóa dữ liệu trang web. Tập lệnh trên nguồn gốc này và tiện ích mở rộng của trình duyệt có thể truy cập khóa. Đừng bao giờ dùng khóa dùng chung.',
  useSettings: 'Dùng các cài đặt này',
  forgetKey: 'Xóa khóa',
  askTitle: 'Hỏi AI',
  storageUnavailable:
    'Không dùng được bộ nhớ trình duyệt. Khóa vẫn có thể được dùng trong bộ nhớ tạm khi được phép.',
  savedRemembered:
    'Đã lưu trong trình duyệt này. Không có gì được gửi cho đến khi bạn nhấn Gửi hoặc Kiểm tra kết nối, hoặc bắt đầu một lệnh AI.',
  savedSession:
    'Sẵn sàng. Khóa được giữ cho đến khi trang này đóng hoặc tải lại. Không có gì được gửi cho đến khi bạn nhấn Gửi hoặc Kiểm tra kết nối, hoặc bắt đầu một lệnh AI.',
  sessionNotStored:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt và xuất hiện lại sau khi tải lại. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  saveFailed: 'Không lưu được cài đặt.',
  forgotten: 'Đã xóa khóa.',
  forgetPartial:
    'Khóa đã bị tắt cho trang này, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  forgetFailed:
    'Không xóa được bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt.',
  help_anthropic:
    'Yêu cầu được gửi thẳng đến api.anthropic.com. Khóa của bạn và văn bản bạn gửi chỉ đến đó.',
  help_openai:
    'Yêu cầu được gửi thẳng đến api.openai.com. Khóa nằm trong trình duyệt này, nơi các tập lệnh và tiện ích mở rộng khác trên trang web này có thể đọc được, vì vậy hãy dùng khóa mà bạn có thể thu hồi.',
  help_gemini:
    'Yêu cầu được gửi thẳng đến generativelanguage.googleapis.com. Khóa được truyền trong tiêu đề, không bao giờ nằm trong địa chỉ.',
  help_custom:
    'Dành cho mọi dịch vụ hoạt động như API trò chuyện của OpenAI. Hãy nhập URL gốc của dịch vụ, thường kết thúc bằng /v1. Dịch vụ phải chấp nhận yêu cầu từ trang web; Kiểm tra kết nối sẽ cho bạn biết nếu không. http:// thông thường chỉ hoạt động với localhost.',
  error_provider: 'Hãy chọn một nhà cung cấp AI được hỗ trợ.',
  error_key: 'Hãy nhập khóa API của riêng bạn.',
  error_model: 'Hãy nhập ID mô hình của nhà cung cấp.',
  error_modelSpaces: 'ID mô hình không được chứa dấu cách.',
  error_baseUrl: 'Hãy nhập đầy đủ URL gốc của dịch vụ, chẳng hạn https://api.example.com/v1.',
  error_ipv6:
    'Với điểm cuối HTTP cục bộ, hãy dùng http://localhost hoặc http://127.0.0.1. Chính sách bảo mật của trình duyệt chặn HTTP qua IPv6.',
  error_https: 'Điểm cuối tùy chỉnh phải dùng HTTPS (hoặc HTTP trên localhost).',
  error_endpointParts:
    'Điểm cuối không được chứa thông tin đăng nhập, tham số truy vấn hoặc phân đoạn.',
  instructionsTitle: 'Hướng dẫn',
  instructionsNote:
    'Hướng dẫn cố định mà AI tuân theo trong một trình chỉnh sửa, như định dạng số hoặc quy tắc thương hiệu. Chúng được lưu trong trình duyệt này và gửi kèm mọi yêu cầu từ trình chỉnh sửa đó.',
  instructionsEditor: 'Trình chỉnh sửa',
  instructionsText: 'Hướng dẫn cho trình chỉnh sửa này',
  instructionsPlaceholder: 'Ví dụ: dùng ngày theo ISO và hai chữ số thập phân.',
  saveInstructions: 'Lưu hướng dẫn',
  instructionsSaved: 'Đã lưu trong trình duyệt này.',
  instructionsFailed: 'Không thể lưu hướng dẫn.',
  editor_docs: 'Tài liệu',
  editor_sheets: 'Bảng tính',
  editor_slides: 'Bản trình bày',
  editor_pdf: 'PDF',
  editor_design: 'Thiết kế, trang web và ứng dụng',
  editor_code: 'Mã và văn bản',
  editor_music: 'Âm nhạc',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Ghi nhớ khóa của tôi trong chuỗi khóa hệ thống',
  rememberNoteDesktop:
    'Không chọn: chỉ trong bộ nhớ, bị xóa khi đóng GladOffice hoặc tải lại cửa sổ này. Có chọn: lưu trong chuỗi khóa hệ thống (Keychain trên macOS, Credential Manager trên Windows, Secret Service trên Linux) cho đến khi bạn xóa khóa. Đừng bao giờ dùng khóa dùng chung.',
  storageUnavailableDesktop:
    'Không dùng được chuỗi khóa hệ thống. Khóa vẫn có thể được dùng trong bộ nhớ tạm.',
  savedRememberedDesktop:
    'Đã lưu trong chuỗi khóa hệ thống. Không có gì được gửi cho đến khi bạn nhấn Gửi hoặc Kiểm tra kết nối, hoặc bắt đầu một lệnh AI.',
  sessionNotStoredDesktop:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trong chuỗi khóa hệ thống và xuất hiện lại sau khi khởi động lại. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn để gỡ bỏ.',
  forgetPartialDesktop:
    'Khóa đã bị tắt trong cửa sổ này, nhưng khóa đã lưu trước đó có thể vẫn còn trong chuỗi khóa hệ thống. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn để gỡ bỏ.',
  forgetFailedDesktop:
    'Không xóa được chuỗi khóa hệ thống. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn.',
  help_customDesktop:
    'Dành cho mọi dịch vụ hoạt động như API trò chuyện của OpenAI. Hãy nhập URL gốc của dịch vụ, thường kết thúc bằng /v1. http:// thông thường chỉ hoạt động với localhost.',
  instructionsNoteApp:
    'Hướng dẫn cố định mà AI tuân theo trong một trình chỉnh sửa, như định dạng số hoặc quy tắc thương hiệu. Chúng được lưu trong GladOffice trên thiết bị này và gửi kèm mọi yêu cầu từ trình chỉnh sửa đó.',
  instructionsSavedApp: 'Đã lưu trên thiết bị này.',
  rememberMobile: 'Ghi nhớ khóa của tôi trên thiết bị này',
  rememberNoteMobile:
    'Không chọn: chỉ trong bộ nhớ, bị xóa khi đóng GladOffice. Có chọn: lưu trong kho lưu trữ an toàn của thiết bị này (Android Keystore hoặc iOS Keychain) cho đến khi bạn xóa khóa. Đừng bao giờ dùng khóa dùng chung.',
  storageUnavailableMobile:
    'Không dùng được kho lưu trữ an toàn trên thiết bị này. Khóa vẫn có thể được dùng trong bộ nhớ tạm.',
  savedRememberedMobile:
    'Đã lưu trong kho lưu trữ an toàn của thiết bị này. Không có gì được gửi cho đến khi bạn nhấn Gửi hoặc Kiểm tra kết nối, hoặc bắt đầu một lệnh AI.',
  sessionNotStoredMobile:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trên thiết bị này và xuất hiện lại sau khi khởi động lại. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị để gỡ bỏ.',
  forgetPartialMobile:
    'Khóa tạm thời đã bị tắt, nhưng khóa đã lưu trước đó có thể vẫn còn trên thiết bị này. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị để gỡ bỏ.',
  forgetFailedMobile:
    'Không xóa được kho lưu trữ an toàn trên thiết bị này. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị.',
  help_customMobile:
    'Dành cho mọi dịch vụ hoạt động như API trò chuyện của OpenAI. Hãy nhập URL gốc của dịch vụ, thường kết thúc bằng /v1. http:// thông thường chỉ hoạt động với localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Yêu cầu được gửi thẳng đến api.deepseek.com. Hãy tạo khóa tại platform.deepseek.com. deepseek-flash đọc được hình ảnh nên có thể xem các trang đã hiển thị; deepseek-v4-pro chỉ đọc văn bản.',
  help_openrouter:
    'Yêu cầu được gửi thẳng đến openrouter.ai, nơi chuyển tiếp chúng đến mô hình bạn chọn. Hãy tạo khóa tại openrouter.ai; Kiểm tra kết nối sẽ liệt kê các ID mô hình của nhà cung cấp.',
  thinkingMode: 'Suy nghĩ',
  thinkingAuto: 'Tự động (theo trình chỉnh sửa)',
  thinkingOn: 'Luôn bật',
  thinkingOff: 'Luôn tắt',
  thinkingModeNote:
    'Suy nghĩ chậm hơn nhưng ít sai sót hơn. Ở chế độ Tự động, mô hình suy nghĩ trong tài liệu, bảng tính, PDF và mã, nơi độ chính xác quan trọng, và trả lời nhanh hơn trong thiết kế, trang web, ứng dụng, bản trình bày và âm nhạc.',
  pictures: 'Mô hình này đọc được hình ảnh',
  picturesNote:
    'Hãy chọn nếu mô hình nhận được hình ảnh (trang đã hiển thị, hình ảnh đính kèm, chú thích). Kiểm tra kết nối sẽ tự chọn khi nhà cung cấp cho biết.',
  modelReadsPictures: 'đọc được hình ảnh',
  modelTextOnly: 'chỉ văn bản',
  testConnection: 'Kiểm tra kết nối',
  testing: 'Đang kiểm tra kết nối…',
  testOk: 'Đã kết nối. Khóa hoạt động và mô hình “{model}” khả dụng.',
  testPictures: 'Mô hình đọc được hình ảnh nên có thể xem các trang đã hiển thị.',
  testNoPictures: 'Mô hình không đọc được hình ảnh nên không thể xem các trang đã hiển thị.',
  testModelMissing:
    'Đã kết nối và khóa hoạt động, nhưng nhà cung cấp này không liệt kê mô hình “{model}”. Hãy chọn một trong các ID mô hình của nhà cung cấp.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Nhà cung cấp đã từ chối khóa API. Hãy kiểm tra xem bạn đã sao chép toàn bộ khóa chưa và khóa còn hiệu lực không.',
  problem_rateLimit:
    'Đã đạt giới hạn tốc độ hoặc hạn mức của nhà cung cấp. Hãy đợi một lát, hoặc kiểm tra gói và số dư của bạn với nhà cung cấp.',
  problem_notFound:
    'Không tìm thấy gì ở địa chỉ này. Hãy kiểm tra URL gốc: thường kết thúc bằng /v1, không có /chat/completions.',
  problem_model:
    'Nhà cung cấp không nhận ra ID mô hình này. Hãy kiểm tra ID mô hình trong Cài đặt AI.',
  problem_tooLarge:
    'Yêu cầu quá lớn so với mô hình. Hãy bắt đầu cuộc trò chuyện mới, hoặc đính kèm ít tệp hơn hay tệp nhỏ hơn.',
  problem_badRequest:
    'Nhà cung cấp đã từ chối yêu cầu. Hãy kiểm tra ID mô hình trong Cài đặt AI; một số mô hình không nhận hình ảnh hoặc công cụ.',
  problem_server: 'Nhà cung cấp gặp sự cố ở phía họ. Hãy thử lại sau ít phút.',
  problem_unreachable:
    'Không thể kết nối đến nhà cung cấp. Hãy kiểm tra kết nối và địa chỉ. Một số dịch vụ không chấp nhận yêu cầu từ trang web.',
  problem_unreachableDesktop:
    'Không thể kết nối đến nhà cung cấp. Hãy kiểm tra kết nối và địa chỉ trong Cài đặt AI.',
  problem_connectionLost:
    'Kết nối đến nhà cung cấp bị mất trước khi câu trả lời hoàn tất. Hãy thử lại.',
  problem_invalidResponse:
    'Nhà cung cấp đã gửi một câu trả lời mà GladOffice không đọc được. Hãy thử lại; nếu vẫn xảy ra, hãy thử mô hình khác.',
  localAgent: 'Tác nhân cục bộ (ACP)',
  help_acp:
    'Chế độ này dùng tác nhân lập trình đã cài trên máy tính này. Bạn cần đăng nhập vào tài khoản của tác nhân. Chi phí sử dụng nằm trong gói đăng ký của tác nhân. GladOffice chỉ khởi chạy tác nhân khi bạn nhấn Gửi.',
  acpAgent: 'Tác nhân',
  acpCustomAgent: 'Tác nhân tùy chỉnh',
  acpCommand: 'Lệnh',
  acpTermsNote: 'Khi sử dụng tác nhân tại đây, bạn cần tuân thủ điều khoản của nhà cung cấp.',
  acpChecking: 'Đang tìm tác nhân…',
  acpFound: 'Đã tìm thấy: {path}',
  acpNotFound: 'Không tìm thấy tác nhân trên máy tính này. Hãy cài đặt:',
  acpLogin: 'Sau đó, hãy đăng nhập:',
  acpNeedsExtension: 'Cần có tiện ích mở rộng trình duyệt và trình kết nối của GladOffice.',
  acpConnectorLink: 'Tải tiện ích mở rộng và trình kết nối',
  acpSetup: 'Sau đó, hãy thiết lập trình kết nối:',
  acpNeedsConnector: 'Cần có trình kết nối của GladOffice. Hãy thiết lập như sau:',
  copyCommand: 'Sao chép',
  commandCopied: 'Đã sao chép',
  error_agent: 'Hãy chọn tác nhân cục bộ.',
  acpProblem_noHost:
    'Để dùng tác nhân cục bộ, hãy cài tiện ích mở rộng trình duyệt cùng trình kết nối của GladOffice hoặc dùng ứng dụng dành cho máy tính. Hãy xem Cài đặt AI.',
  acpProblem_notFound:
    'Không tìm thấy lệnh khởi chạy tác nhân trên máy tính này. Hãy xem Cài đặt AI.',
  acpProblem_noConnector:
    'Tác nhân không kết nối được với GladOffice vì trình kết nối chưa được thiết lập. Hãy xem Cài đặt AI.',
  acpProblem_start: 'Tác nhân không khởi chạy hoặc không phản hồi.',
  acpProblem_login:
    'Bạn cần đăng nhập vào tài khoản của tác nhân. Hãy đăng nhập trong cửa sổ dòng lệnh rồi thử lại:',
  acpProblem_exited: 'Tác nhân đã dừng đột ngột. Hãy thử lại.',
  acpProblem_refused: 'Tác nhân đã từ chối yêu cầu.',
  acpProblem_protocol: 'Tác nhân đã gửi phản hồi mà GladOffice không đọc được.',
  acpProblem_off:
    'Tính năng tác nhân cục bộ đang tắt hoặc tác nhân này chưa được chọn. Hãy bật trong phần cài đặt tiện ích mở rộng GladOffice.',
  acpProblem_offDesktop:
    'Tính năng tác nhân cục bộ đang tắt hoặc tác nhân này chưa được chọn. Hãy bật trong cài đặt AI, ở mục “Tác nhân cục bộ trên máy tính này”.',
  acpOff: 'Bật tùy chọn này trong phần cài đặt tiện ích mở rộng GladOffice.',
  acpOffDesktop: 'Bật tùy chọn này ở mục “Tác nhân cục bộ trên máy tính này” bên dưới.',
  acpNoneTicked: 'Chọn một tác nhân trong phần cài đặt tiện ích mở rộng GladOffice.',
  acpNoneTickedDesktop: 'Chọn một tác nhân bên dưới.',
  acpOpenSettings: 'Mở cài đặt tiện ích mở rộng',
  acpLocalTitle: 'Tác nhân cục bộ trên máy tính này',
  acpSwitch: 'Cho phép GladOffice dùng tác nhân AI cục bộ',
  acpNoticeLead:
    'Khi bật tùy chọn này, các trang GladOffice có thể khởi chạy trên máy tính này các tác nhân AI mà bạn chọn bên dưới. Các tác nhân đó dùng tài khoản và gói đăng ký của bạn để chỉnh sửa tài liệu của bạn.',
  acpNoticeTrust:
    'Bạn phải tin cậy gladoffice.com vì mã chạy trên trang web này có thể khởi chạy các tác nhân bạn chọn và thay bạn trả lời yêu cầu cấp quyền của chúng.',
  acpNoticeTerms:
    'Trước khi dùng một tác nhân, hãy kiểm tra xem điều khoản của nhà cung cấp có cho phép ứng dụng bên thứ ba dùng gói đăng ký của bạn theo cách này hay không. Một số nhà cung cấp không cho phép. Ví dụ, bạn không thể dùng gói đăng ký Claude của Anthropic tại đây.',
  acpNoticeResponsible:
    'Bạn chịu trách nhiệm về hậu quả nếu vi phạm điều khoản của nhà cung cấp, chẳng hạn như tài khoản bị hạn chế hoặc bị đóng.',
  acpNoticeTurnOff: 'Tắt tùy chọn này khi không cần dùng.',
  acpUnderstand: 'Tôi hiểu',
  acpAllowed: 'Tác nhân mà GladOffice được phép khởi chạy',
  acpSaveFailed: 'Không lưu được cài đặt.',
  acpSaved: 'Đã lưu.',
  acpSaveCancelled: 'Đã hủy thao tác lưu. Không có thay đổi nào.',
  copyPromptProvider: 'Sao chép lời nhắc vào công cụ AI của tôi (qua MCP)',
  help_prompt:
    'Không có gì được gửi từ đây. Mỗi thao tác AI sẽ sao chép một lời nhắc. Hãy dán lời nhắc vào công cụ AI riêng của bạn đã kết nối với máy chủ MCP của GladOffice. Công cụ đó sẽ chỉnh sửa tài liệu đang mở. Để thiết lập kết nối, hãy chạy lệnh “npx gladoffice setup”.',
  problem_offline:
    'Tùy chọn Làm việc hoàn toàn ngoại tuyến đang bật trong Cài đặt nên chưa có gì được gửi đi. Hãy tắt tùy chọn này để dùng nhà cung cấp này.',
  acpProblem_offline:
    'Tùy chọn Làm việc hoàn toàn ngoại tuyến đang bật trong Cài đặt nên các tác nhân cục bộ không khởi động. Hãy tắt tùy chọn này để dùng tác nhân cục bộ.',
  encryptKey: 'Mã hóa khóa API bằng cụm mật khẩu',
  encryptKeyNote:
    'Khóa được lưu ở dạng mã hóa. Trên mỗi trang, ứng dụng hỏi cụm mật khẩu một lần trước yêu cầu đầu tiên. Không thể khôi phục cụm mật khẩu đã quên. Hãy chọn “Xóa khóa” rồi nhập lại khóa API.',
  passphrase: 'Cụm mật khẩu',
  passphraseConfirm: 'Xác nhận cụm mật khẩu',
  passphraseKeep: 'Để trống để giữ cụm mật khẩu hiện tại',
  error_passphrase: 'Nhập cùng một cụm mật khẩu vào cả hai ô.',
  error_locked: 'Khóa vẫn đang bị khóa. Nhập cụm mật khẩu của khóa để thay đổi các cài đặt này.',
  unlockTitle: 'Mở khóa cho khóa API',
  unlockText: 'Nhập cụm mật khẩu dùng để mã hóa khóa API của bạn trong trình duyệt này.',
  unlockWrong: 'Cụm mật khẩu không đúng.',
  unlockButton: 'Mở khóa',
  unlockCancel: 'Hủy',
  problem_quota:
    'Tài khoản ở nhà cung cấp này không còn số dư hoặc hạn mức. Hãy kiểm tra gói và số dư với nhà cung cấp.',
} satisfies AiPanelStrings
