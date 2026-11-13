// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Vietnamese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_VI: Record<PageKind, string> = {
  deck: 'bản trình chiếu',
  poster: 'áp phích',
  site: 'trang web',
  doc: 'tài liệu',
  social: 'bài đăng mạng xã hội',
  card: 'thiệp',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} và ${xs.at(-1)}`

export const PROMPT_VI: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Diện mạo',
  palette: 'Bảng màu',
  type: 'Kiểu chữ',
  detail: 'Đường nét, hình dạng và hình ảnh',
  composition: 'Bố cục',
  pictures: 'Hình ảnh',
  avoid: 'Tránh',
  accentOnly: 'Dùng làm điểm nhấn nhẹ',
  picture: {
    lead: 'Phong cách {name}',
    palette: 'Bảng màu',
    roles: {
      ground: 'nền',
      text: 'nét ở tiền cảnh',
      primary: 'màu chủ đạo',
      accent: 'màu nhấn',
      accent2: 'những điểm màu nhỏ nhất',
    },
    aspect: 'Tỷ lệ khung hình: 3:2 (điều chỉnh khi cần)',
    avoid: 'Tránh',
    exclusions: {
      text: 'văn bản hoặc chữ trang trí',
      logos: 'biểu trưng',
      watermarks: 'hình mờ',
      brands: 'thương hiệu có thật',
      people: 'người thật',
    },
  },
  forKind: (name, kind) => `Tạo mẫu ${KIND_VI[kind]} theo phong cách ${name}.`,
  forUser: (name) => `Thiết kế theo phong cách ${name}.`,
  forAi: (name) => `Phong cách: ${name}. Hãy thiết kế theo phong cách này.`,
  reference:
    'Xem đây là tài liệu tham khảo, không phải bộ quy tắc: giữ tinh thần của phong cách và điều chỉnh chi tiết cho phù hợp với nội dung.',
  roles: {
    ground: 'nền trang',
    surface: 'khung nội dung và thẻ',
    text: 'văn bản',
    muted: 'văn bản phụ',
    primary: 'màu chủ đạo: tiêu đề, hình khối chính, nút',
    accent: 'màu thứ hai, dùng trên các vùng nhỏ hơn',
    accent2: 'màu thứ ba, cho những điểm nhấn nhỏ nhất',
    line: 'đường phân cách và đường viền',
  },
  lightSet: 'Trang nền sáng',
  darkSet: 'Trang nền tối',
  voiceLabel: 'Giọng văn',
  cjk: 'Với văn bản tiếng Trung, tiếng Nhật và tiếng Hàn',
  heading: 'Tiêu đề',
  body: 'Văn bản chính',
  accentFace: 'Trích dẫn và nội dung nhấn mạnh',
  lines: 'Đường nét',
  shapes: 'Hình dạng và khung ảnh',
  photos: 'Cách xử lý ảnh',
  icons: 'Biểu tượng',
  density: 'Mật độ',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'nét đôi',
          thickThin: 'nét dày rồi mảnh',
          thinThick: 'nét mảnh rồi dày',
          tri: 'nét ba',
        }[l.compound],
      l.dash && { dashed: 'nét đứt', dotted: 'nét chấm', 'dash-dot': 'gạch chấm xen kẽ' }[l.dash],
      `đường kẻ ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'ảnh được cắt theo hình này'
        : s.corners === 0
          ? 'góc vuông'
          : `bo góc với bán kính bằng ${Math.round(s.corners * 100)} % cạnh ngắn`,
      s.shadow && 'bóng đổ mềm',
      s.glow && 'quầng sáng',
      s.outlined && 'thẻ có đường viền',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Các bố cục để luân phiên:',
  plan: {
    deck: (l) =>
      `Lên kế hoạch cho các trang chiếu: dùng ${l[0]} cho trang bìa, ${l[1] ?? l[0]} cho trang chuyển phần, rồi luân phiên ${list(l)} cho các trang nội dung. Không dùng cùng một bố cục trên hai trang chiếu liên tiếp; mỗi trang cần một điểm tập trung thị giác rõ ràng.`,
    poster: (l) =>
      `Chọn một bố cục, ${l[0]}${l[1] ? ` hoặc ${l[1]}` : ''}, và giữ nhất quán với lựa chọn đó: một yếu tố nổi trội, mọi yếu tố khác nhỏ hơn rõ rệt.`,
    site: (l) =>
      `Dùng ${l[0]} cho phần mở đầu; các phần bên dưới luân phiên ${list(l.slice(1).length ? l.slice(1) : l)} trên cùng một hệ lưới nhất quán.`,
    doc: (l) =>
      `Dùng ${l[0]} cho trang bìa, ${l[1] ?? l[0]} cho các trang bên trong và ${l[2] ?? l[0]} cho các trang nổi bật.`,
    social: (l) =>
      `Mỗi bài đăng dùng một bố cục, ${l[0]}; trong một loạt bài, luân phiên ${list(l)}.`,
    card: (l) => `Dùng ${l[0]} cho mặt trước; mặt sau tiết chế hơn, dùng ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Ví dụ để nghiên cứu',
    intro:
      'Nếu mở được liên kết web, hãy xem các ví dụ này trước: chúng cho thấy cách áp dụng phong cách. Học cách thể hiện (màu sắc, kiểu chữ, đường nét, chất bề mặt, bố cục); không sao chép nội dung, câu chữ hay hình ảnh. Nếu không truy cập được web, hãy bỏ qua.',
    page: 'Trang web đang hoạt động theo phong cách này',
    picture: 'Hình ảnh theo phong cách này',
    preview: 'Thiết kế theo phong cách này',
    colon: ': ',
  },
  fonts: {
    title: 'Tải phông chữ',
    roles: {
      heading: 'Tiêu đề',
      body: 'Văn bản chính',
      accent: 'Trích dẫn và nội dung nhấn mạnh',
      'zh-heading': 'Tiêu đề tiếng Trung',
      'zh-body': 'Văn bản chính tiếng Trung',
      'ja-heading': 'Tiêu đề tiếng Nhật',
      'ja-body': 'Văn bản chính tiếng Nhật',
      'ko-heading': 'Tiêu đề tiếng Hàn',
      'ko-body': 'Văn bản chính tiếng Hàn',
    },
    gladoffice:
      'Tải từng phông từ trang phông chữ GladOffice: thêm dòng tương ứng vào <head> của trang, rồi đặt font-family trong CSS.',
    google:
      'Tải phông từ Google Fonts: thêm dòng này vào <head> của trang, rồi đặt font-family cho từng phông trong CSS.',
    googleMissing:
      'Các phông này không có trên Google Fonts, nên hãy tải từ trang phông chữ GladOffice, mỗi phông một dòng riêng trong <head>:',
    download: 'Lưu trữ các tệp phông chữ cùng trang. Với mỗi phông dưới đây:',
    steps: [
      '1. Tải mọi tệp zip của phông và giải nén tất cả vào thư mục riêng của phông cạnh trang; giữ tệp giấy phép trong đó (mọi tệp zip đều chứa cùng một giấy phép).',
      '2. Thêm các dòng tương ứng vào <head> của trang.',
      '3. Đặt font-family trong CSS.',
    ],
    zip: 'Tệp zip',
    folder: 'Thư mục',
    fallback:
      'Nếu phông không tải được, dùng họ phông chung gần nhất (serif, sans-serif, monospace hoặc cursive, tùy trường hợp), không thay bằng một phông có tên riêng khác.',
    colon: ': ',
  },
  designmd: {
    title: '{name} — hệ thống thiết kế',
    intro:
      'Đây là hệ thống thiết kế của dự án này. Mọi màn hình, trang và tài liệu trong dự án đều tuân theo tệp này: chỉ dùng các token và quy tắc này, và không bao giờ tự tạo thêm màu, phông chữ, cỡ chữ hay hiệu ứng mới.',
    colours: 'Token màu',
    lightScheme: 'Giao diện sáng',
    darkScheme: 'Giao diện tối',
    oneScheme: 'Phong cách này chỉ có một giao diện: giữ nguyên các màu này cả ở chế độ tối.',
    tokens: {
      bg: 'nền trang',
      surface: 'khung nội dung, thẻ và ô nhập liệu',
      text: 'văn bản chính và tiêu đề',
      'text-muted': 'văn bản phụ',
      primary: 'màu chủ đạo: nút chính, hình khối chính, liên kết ở nơi độ tương phản đạt yêu cầu',
      secondary: 'màu thứ hai, dùng trên các vùng nhỏ hơn',
      accent: 'màu thứ ba, cho những điểm nhấn nhỏ nhất',
      border: 'đường phân cách và đường viền',
      'on-primary': 'văn bản và biểu tượng trên màu chủ đạo',
    },
    css: 'Luôn dùng chúng dưới dạng thuộc tính tùy chỉnh CSS, không bao giờ dùng giá trị thô trong các thành phần:',
    pass: 'Các cặp văn bản đạt AA (4.5:1); chỉ dùng văn bản trong các cặp này:',
    pair: '{fg} trên {bg}: {ratio}:1',
    typography: 'Kiểu chữ',
    families: 'Dùng các họ phông này cho mọi văn bản:',
    scale: 'Thang cỡ chữ: tỷ lệ {ratio} trên văn bản chính 16 px. Chỉ dùng các cỡ sau:',
    scaleHead: '| Cấp | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Tiêu đề 1',
      h2: 'Tiêu đề 2',
      h3: 'Tiêu đề 3',
      h4: 'Tiêu đề 4',
      body: 'Văn bản chính',
      small: 'Nhỏ',
      caption: 'Chú thích',
    },
    weights: 'Độ đậm: tiêu đề {heading}, văn bản chính {body}, nhấn mạnh {bold}.',
    accentWeight: 'Trích dẫn và nội dung nhấn mạnh: độ đậm {accent}.',
    leading:
      'Chiều cao dòng: tiêu đề {heading}, văn bản chính {body}, văn bản chính tiếng Trung, tiếng Nhật và tiếng Hàn {cjk}.',
    space: 'Khoảng cách, hình dạng và chiều sâu',
    spacing:
      'Thang khoảng cách; bước cơ sở là {base} px. Mọi lề ngoài, khoảng hở và đệm trong đều là một trong các bước này:',
    corners: 'Góc: nhỏ {sm}, vừa {md}, lớn {lg}, bo tròn hoàn toàn {full}.',
    pillCorners: 'Nút, ô nhập liệu và chip được bo tròn hoàn toàn; thẻ và hộp thoại dùng góc lớn.',
    border: 'Viền: {border}.',
    noBorder: 'Viền: không có; tách các vùng bằng màu bề mặt và khoảng trống.',
    shadows: 'Bóng đổ: {one} cho các phần nổi, {two} cho hộp thoại và menu.',
    noShadow: 'Bóng đổ: không có; chiều sâu chỉ đến từ màu sắc và đường viền.',
    rules: 'Đường kẻ: {name} ({detail}).',
    surface: 'Bề mặt: nền phẳng.',
    glass:
      'Bề mặt: khung trong mờ trên nền được làm mờ (`backdrop-filter: blur(16px)`), với đường viền đóng vai trò viền sáng.',
    texture: 'Kết cấu: {texture}, chỉ đặt trên nền trang, không bao giờ đặt dưới chữ nhỏ.',
    components: 'Thành phần',
    componentsIntro:
      'Xây dựng mọi điều khiển từ các token ở trên. Mọi điều khiển đều có các trạng thái sau:',
    states: {
      hover: 'Di chuột qua: {hover}.',
      active: 'Đang nhấn: {active}.',
      focus: 'Focus-visible: {focus}; không bao giờ gỡ bỏ.',
      disabled: 'Vô hiệu hóa: {disabled}; không có hiệu ứng di chuột.',
      selected: 'Được chọn: {selected}.',
    },
    parts: {
      primary: 'Nút chính',
      secondary: 'Nút phụ',
      ghost: 'Nút ghost',
      input: 'Ô nhập liệu và danh sách chọn',
      card: 'Thẻ',
      nav: 'Thanh điều hướng',
      chip: 'Nhãn và chip',
      link: 'Liên kết',
      table: 'Bảng',
      dialog: 'Hộp thoại',
      icons: 'Biểu tượng',
    },
    layout: 'Bố cục và responsive',
    patterns: 'Dùng các mẫu trang này và thay đổi luân phiên giữa các trang:',
    grid: 'Lưới: 12 cột với khoảng cách cột {gutter} px; nội dung rộng tối đa {max} px, canh giữa.',
    breakpoints: 'Điểm ngắt:',
    steps: {
      small: 'Dưới 640 px: một cột; mỗi tiêu đề giảm một cấp; lề hai bên {margin} px.',
      medium: 'Từ 640 đến 1023 px: tối đa 6 cột; thanh điều hướng thu gọn thành nút menu.',
      large: 'Từ 1024 đến 1279 px: 12 cột và thanh điều hướng đầy đủ.',
      wide: 'Từ 1280 px trở lên: nội dung giữ nguyên {max} px; chỉ khoảng trống xung quanh tăng lên.',
    },
    pictures: 'Hình ảnh',
    photos: 'Cách xử lý ảnh: {photos}.',
    frames: 'Khung: {name} ({detail}).',
    pattern: 'Yêu cầu tạo ảnh cho mô hình ảnh; thay {subject} bằng nội dung bức ảnh thể hiện:',
    materials: 'Tài liệu khác',
    slides:
      'Trang chiếu: 1920 × 1080 px; tiêu đề {title} px (Tiêu đề 1 × 2); văn bản chính tối thiểu 24 px; mỗi trang một ý; luân phiên các mẫu trang ở trên.',
    documents:
      'Tài liệu: văn bản chính {body} pt; tiêu đề {h4}, {h3}, {h2} và {h1} pt; cùng màu sắc và họ phông.',
    posters:
      'Áp phích: xác định cỡ display trước ({display} px ở chiều rộng 1080 px); mọi thứ khác nhỏ hơn rõ rệt.',
    never: 'Không bao giờ',
    tokensOnly:
      'Không bao giờ dùng màu, phông chữ, cỡ chữ, góc hay bóng đổ nào không phải là một trong các token ở trên.',
    failing: 'Không bao giờ đặt chữ {fg} trên {bg}: {ratio}:1 không đạt AA.',
  },
  forUserKind: (name, kind) => `Thiết kế ${KIND_VI[kind]} theo phong cách ${name}.`,
  subject:
    'Viết mỗi yêu cầu tạo ảnh theo mẫu này, thay `{subject}` bằng một câu đơn giản nêu đủ các yếu tố phải xuất hiện, ví dụ: “Chủ thể: cảnh tĩnh vật trên mặt bàn: một ấm trà gốm tròn, hai tách nhỏ và một cuốn sách chưa mở.” Không có chữ, biểu trưng hay khuôn mặt trong ảnh.',
  video: {
    intro: 'Tạo video theo phong cách {name}.',
    motion: 'Chuyển động',
    rules: 'Video',
    personalities: {
      calm: 'Êm dịu: thong thả và mềm mại; không có gì nảy bật. Đường cong chuyển động: ease-out.',
      smooth:
        'Mượt mà: các yếu tố lướt khoảng 12 px vào đúng vị trí rồi dừng lại, không vọt quá điểm đến. Đường cong chuyển động: cubic-bezier(0.22, 1, 0.36, 1), một ease-out mạnh.',
      spring:
        'Đàn hồi: các yếu tố lớn dần từ 96 % với một chút vọt quá rồi ổn định. Đường cong chuyển động: lò xo.',
      'stop-motion':
        'Stop motion: mọi chuyển động chia thành 4 bước nhìn thấy rõ, như quay từng khung hình một; mỗi yếu tố hạ xuống với độ nghiêng ngẫu nhiên tối đa 1°.',
      showcase:
        'Trình diễn: một chuyển động đặc trưng mang toàn bộ năng lượng; mọi thứ còn lại giữ yên lặng. Đường cong chuyển động: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Tiêu đề và con số',
      text: 'Văn bản và nút',
      picture: 'Hình ảnh',
      other: 'Biểu tượng, biểu đồ và hình dạng',
    },
    entrance: '{part}: {effect}, {ms} ms ({frames} khung hình)',
    stagger: 'Lần lượt theo thứ tự đọc, cách nhau {ms} ms ({frames} khung hình).',
    emphasis: 'Nhấn mạnh: {effect}, một lần, ở con số then chốt hoặc lời kêu gọi hành động.',
    noEmphasis: 'Nhấn mạnh bằng kích thước và màu sắc, không bằng chuyển động.',
    transition: 'Giữa các cảnh: {effect}, {ms} ms ({frames} khung hình).',
    effects: {
      fade: 'hiện dần',
      'fly-up': 'trồi lên vị trí từ bên dưới',
      'fly-left': 'trượt vào từ bên trái',
      zoom: 'phóng to từ kích thước nhỏ hơn một chút',
      wipe: 'quét hiện ra',
      typewriter: 'gõ từng chữ một',
      pulse: 'một nhịp đập',
      grow: 'lớn lên một chút rồi ổn định',
      teeter: 'một cái lắc nhẹ qua lại',
      spin: 'xoay trọn một vòng',
    },
    transitions: {
      fade: 'mờ chồng',
      dissolve: 'hòa tan',
      push: 'cảnh mới đẩy cảnh cũ ra ngoài',
      wipe: 'quét',
      zoom: 'phóng vào cảnh kế tiếp',
      cover: 'cảnh mới trượt vào phủ lên cảnh cũ',
      uncover: 'cảnh cũ trượt đi để lộ cảnh mới',
      split: 'tách mở từ giữa',
      morph: 'biến hình mượt, các yếu tố dùng chung di chuyển đến vị trí mới',
      circle: 'một vòng tròn mở ra từ giữa',
    },
    frame:
      'Khung hình: 16:9 (1920 × 1080) hoặc 9:16 (1080 × 1920), 30 fps. Giữ văn bản và khuôn mặt trong vùng an toàn, cách mỗi mép 5 %; với 9:16, cũng chừa trống 15 % phía trên và 20 % phía dưới, nơi các ứng dụng đặt nút của chúng.',
    scenes: 'Mỗi cảnh một ý, dài {min}–{max} s; luân phiên các bố cục ở trên giữa các cảnh.',
    read: 'Để mỗi đoạn văn bản hiện trên màn hình đủ lâu để đọc hai lần: tối thiểu 2 s, cộng thêm 1 s cho mỗi 15 ký tự (mỗi 6 ký tự với tiếng Trung, tiếng Nhật hoặc tiếng Hàn).',
    captions:
      'Phụ đề: giữa phía dưới trong vùng an toàn, tối đa hai dòng, không bao giờ nhanh hơn 25 ký tự mỗi giây; trên hình ảnh nhiều chi tiết, đặt trên một tấm nền tối trong mờ. Chỉ chuyển lên trên khi phần dưới phải để trống.',
    beat: 'Khi có nhạc, cắt cảnh đúng nhịp và cho các lần xuất hiện quan trọng rơi vào nhịp đó; khi không có nhạc, cắt ngay khi đoạn văn bản cuối đã được đọc xong.',
    loop: 'Clip dưới 15 s cho bảng tin mạng xã hội được lặp vòng: khung hình cuối nối liền về khung hình đầu. Video dài hơn kết thúc bằng một khung hình cuối được giữ ít nhất 2 s.',
  },
}
