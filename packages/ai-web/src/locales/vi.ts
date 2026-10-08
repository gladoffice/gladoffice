// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Nhà cung cấp AI và cài đặt khóa cục bộ',
  byokTitle: 'Dùng khóa của riêng bạn',
  byokNote:
    'GladOffice không có máy chủ AI, tài khoản hay tín dụng. Chỉ khi bạn nhấp Gửi thì nhà cung cấp đã chọn mới được liên hệ, và có thể phát sinh phí API của họ.',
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
  askNote:
    'Câu trả lời chỉ là gợi ý. Hãy kiểm tra trước khi dùng. Bảng này không tự động chỉnh sửa tài liệu.',
  conversation: 'Cuộc trò chuyện với AI',
  yourMessage: 'Tin nhắn của bạn',
  promptPlaceholder: 'Viết yêu cầu hoặc dán đoạn văn bản bạn cần trợ giúp',
  includeContext: 'Gửi kèm văn bản của tài liệu hiện tại trong yêu cầu này',
  send: 'Gửi cho nhà cung cấp',
  stop: 'Dừng',
  storageUnavailable:
    'Không dùng được bộ nhớ trình duyệt. Khóa vẫn có thể được dùng trong bộ nhớ tạm khi được phép.',
  savedRemembered: 'Đã lưu trong trình duyệt này. Không có yêu cầu mạng nào được gửi.',
  savedSession: 'Sẵn sàng cho phiên này. Không có yêu cầu mạng nào được gửi.',
  sessionNotStored:
    'Sẵn sàng cho phiên này. Khóa mới chưa được lưu, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt và xuất hiện lại sau khi tải lại. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  saveFailed: 'Không lưu được cài đặt.',
  forgotten: 'Đã xóa khóa và cuộc trò chuyện này.',
  forgetPartial:
    'Khóa đã bị tắt cho trang này, nhưng khóa đã lưu trước đó có thể vẫn còn trong bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt để gỡ bỏ.',
  forgetFailed:
    'Không xóa được bộ nhớ trình duyệt. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt.',
  chooseProviderFirst: 'Hãy chọn nhà cung cấp và áp dụng cài đặt khóa ở trên trước.',
  waitingFor: 'Đang chờ {provider}…',
  you: 'Bạn',
  ai: 'AI',
  noText: 'Không có văn bản nào được trả về.',
  maxTokens: 'Nhà cung cấp đã dừng ở giới hạn token đầu ra.',
  requestFailed: 'Yêu cầu AI thất bại.',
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
} satisfies AiPanelStrings
