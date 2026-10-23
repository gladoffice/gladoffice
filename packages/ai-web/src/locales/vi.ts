// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Nhà cung cấp AI và cài đặt khóa cục bộ',
  byokTitle: 'Dùng khóa của riêng bạn',
  byokNote:
    'GladOffice không có máy chủ AI, tài khoản hay điểm sử dụng AI. Chỉ khi bạn nhấp Gửi thì yêu cầu mới được gửi đến nhà cung cấp đã chọn và có thể phát sinh phí API.',
  provider: 'Nhà cung cấp',
  customProvider: 'Tùy chỉnh, tương thích OpenAI',
  customBaseUrl: 'URL gốc của API tùy chỉnh',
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
  savedRemembered: 'Đã lưu trong trình duyệt này. Không có yêu cầu mạng nào được gửi.',
  savedSession: 'Sẵn sàng cho phiên này. Không có yêu cầu mạng nào được gửi.',
  sessionNotStored:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt và xuất hiện lại sau khi tải lại. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  saveFailed: 'Không lưu được cài đặt.',
  forgotten: 'Đã xóa khóa.',
  forgetPartial:
    'Khóa đã bị tắt cho trang này, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  forgetFailed:
    'Không xóa được bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt.',
  help_anthropic:
    'Yêu cầu trực tiếp có kèm tiêu đề direct-browser-access mà Anthropic yêu cầu. Khóa và văn bản đã chọn chỉ được gửi đến api.anthropic.com.',
  help_openai:
    'Yêu cầu trực tiếp được gửi đến api.openai.com. OpenAI khuyên giữ khóa ở phía máy chủ; dùng khóa riêng trong trình duyệt sẽ để lộ khóa cho tập lệnh và tiện ích mở rộng. Hỗ trợ CORS có thể khác nhau tùy điểm cuối hoặc tài khoản.',
  help_gemini:
    'Yêu cầu trực tiếp được gửi đến generativelanguage.googleapis.com, khóa nằm trong tiêu đề, không bao giờ trong URL. Google khuyên giữ khóa dùng thật ở phía máy chủ.',
  help_custom:
    'Hãy dùng điểm cuối bạn tin cậy. Điểm cuối phải hỗ trợ POST /chat/completions và yêu cầu kiểm tra trước OPTIONS cho phép nguồn gốc của bạn, Content-Type và Authorization. GladOffice không thể vượt qua CORS. HTTP chỉ được phép cho localhost hoặc 127.0.0.1, tùy theo quyền mạng cục bộ của trình duyệt.',
  error_provider: 'Hãy chọn một nhà cung cấp AI được hỗ trợ.',
  error_key: 'Hãy nhập khóa API của riêng bạn.',
  error_model: 'Hãy nhập ID mô hình của nhà cung cấp.',
  error_modelSpaces: 'ID mô hình không được chứa dấu cách.',
  error_baseUrl: 'Hãy nhập đầy đủ URL gốc của API tùy chỉnh.',
  error_ipv6:
    'Với điểm cuối HTTP cục bộ, hãy dùng http://localhost hoặc http://127.0.0.1. Chính sách bảo mật của trình duyệt chặn HTTP qua IPv6.',
  error_https: 'Điểm cuối tùy chỉnh phải dùng HTTPS (hoặc HTTP trên localhost).',
  error_endpointParts:
    'Điểm cuối không được chứa thông tin đăng nhập, tham số truy vấn hoặc phân đoạn.',
  decisionsTitle: 'Quyết định',
  decisionsNote:
    'Một số bước cần lựa chọn thay vì viết nội dung, chẳng hạn chọn bố cục phù hợp. Mô hình trò chuyện của bạn xử lý các bước này, trừ khi bạn chọn Jev, mô hình ra quyết định, qua OpenRouter.',
  decisionsChatModel: 'Dùng mô hình trò chuyện',
  decisionsJev: 'Jev qua OpenRouter',
  openRouterKey: 'Khóa API OpenRouter',
  help_jev:
    'Yêu cầu ra quyết định sẽ được gửi đến openrouter.ai bằng khóa này, chỉ khi một bước cần ra quyết định. Khóa tuân theo cài đặt Ghi nhớ ở trên.',
  error_decisionsKey: 'Hãy nhập khóa API OpenRouter của bạn cho Jev.',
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
  error_decisionsKeyRejected:
    'OpenRouter đã từ chối khóa dùng cho quyết định của Jev. Hãy kiểm tra khóa trong cài đặt AI.',
  rememberDesktop: 'Ghi nhớ khóa của tôi trong chuỗi khóa hệ thống',
  rememberNoteDesktop:
    'Không chọn: chỉ trong bộ nhớ, bị xóa khi đóng GladOffice hoặc tải lại cửa sổ này. Có chọn: lưu trong chuỗi khóa hệ thống (Keychain trên macOS, Credential Manager trên Windows, Secret Service trên Linux) cho đến khi bạn xóa khóa. Đừng bao giờ dùng khóa dùng chung.',
  storageUnavailableDesktop:
    'Không dùng được chuỗi khóa hệ thống. Khóa vẫn có thể được dùng trong bộ nhớ tạm.',
  savedRememberedDesktop: 'Đã lưu trong chuỗi khóa hệ thống. Không có yêu cầu mạng nào được gửi.',
  sessionNotStoredDesktop:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trong chuỗi khóa hệ thống và xuất hiện lại sau khi khởi động lại. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn để gỡ bỏ.',
  forgetPartialDesktop:
    'Khóa đã bị tắt trong cửa sổ này, nhưng khóa đã lưu trước đó có thể vẫn còn trong chuỗi khóa hệ thống. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn để gỡ bỏ.',
  forgetFailedDesktop:
    'Không xóa được chuỗi khóa hệ thống. Hãy xóa mục GladOffice trong ứng dụng chuỗi khóa của bạn.',
  help_customDesktop:
    'Hãy dùng điểm cuối bạn tin cậy. Điểm cuối phải hỗ trợ POST /chat/completions. Ứng dụng máy tính tự gửi yêu cầu nên CORS không áp dụng. HTTP chỉ được phép cho localhost hoặc 127.0.0.1.',
  decisionsNoteDesktop:
    'Một số bước cần lựa chọn thay vì viết nội dung, chẳng hạn chọn bố cục phù hợp. Mô hình trò chuyện của bạn xử lý các bước này, trừ khi bạn chọn Jev, mô hình ra quyết định, qua OpenRouter hoặc TypeSafe.',
  decisionsJevTypeSafe: 'Jev qua TypeSafe',
  typeSafeKey: 'Khóa API TypeSafe',
  help_jevTypeSafe:
    'Yêu cầu ra quyết định sẽ được gửi đến api.typesafe.ai bằng khóa này, chỉ khi một bước cần ra quyết định. Khóa tuân theo cài đặt Ghi nhớ ở trên.',
  error_decisionsKeyTypeSafe: 'Hãy nhập khóa API TypeSafe của bạn cho Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe đã từ chối khóa dùng cho quyết định của Jev. Hãy kiểm tra khóa trong cài đặt AI.',
  instructionsNoteApp:
    'Hướng dẫn cố định mà AI tuân theo trong một trình chỉnh sửa, như định dạng số hoặc quy tắc thương hiệu. Chúng được lưu trong GladOffice trên thiết bị này và gửi kèm mọi yêu cầu từ trình chỉnh sửa đó.',
  instructionsSavedApp: 'Đã lưu trên thiết bị này.',
  rememberMobile: 'Ghi nhớ khóa của tôi trên thiết bị này',
  rememberNoteMobile:
    'Không chọn: chỉ trong bộ nhớ, bị xóa khi đóng GladOffice. Có chọn: lưu trong kho lưu trữ an toàn của thiết bị này (Android Keystore hoặc iOS Keychain) cho đến khi bạn xóa khóa. Đừng bao giờ dùng khóa dùng chung.',
  storageUnavailableMobile:
    'Không dùng được kho lưu trữ an toàn trên thiết bị này. Khóa vẫn có thể được dùng trong bộ nhớ tạm.',
  savedRememberedMobile:
    'Đã lưu trong kho lưu trữ an toàn của thiết bị này. Không có yêu cầu mạng nào được gửi.',
  sessionNotStoredMobile:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trên thiết bị này và xuất hiện lại sau khi khởi động lại. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị để gỡ bỏ.',
  forgetPartialMobile:
    'Khóa tạm thời đã bị tắt, nhưng khóa đã lưu trước đó có thể vẫn còn trên thiết bị này. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị để gỡ bỏ.',
  forgetFailedMobile:
    'Không xóa được kho lưu trữ an toàn trên thiết bị này. Hãy xóa dữ liệu lưu trữ của GladOffice trong phần cài đặt thiết bị.',
  help_customMobile:
    'Hãy dùng điểm cuối bạn tin cậy. Điểm cuối phải hỗ trợ POST /chat/completions. Ứng dụng tự gửi yêu cầu nên CORS không áp dụng. HTTP chỉ được phép cho localhost hoặc 127.0.0.1.',
} satisfies AiPanelStrings
