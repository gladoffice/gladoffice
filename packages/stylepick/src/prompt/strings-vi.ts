// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Vietnamese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_VI: Record<PageKind, string> = {
  deck: 'bản trình bày',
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
    entrance: '{part} xuất hiện: {effect}, {ms} ms ({frames} khung hình)',
    stagger:
      'Lệch nhau {ms} ms ({frames} khung hình), lan ra ngoài từ thứ đã gây ra chuyển động; mỗi phần tử bắt đầu khi phần tử trước đó đã đi được một phần ba.',
    exit: 'Thoát cảnh {min}–{max} ms, ngắn hơn lúc xuất hiện 40–50 % và tăng tốc dần, hoặc rời đi cùng máy quay; không bao giờ mờ dần sau khi đứng yên.',
    emphasis: 'Nhấn mạnh: {effect}, một lần, ở con số then chốt hoặc lời kêu gọi hành động.',
    noEmphasis: 'Nhấn mạnh bằng kích thước và màu sắc, không bằng chuyển động.',
    transition:
      'Chuyển cảnh đặc trưng, lấy từ chất liệu riêng của phong cách (giấy gập hoặc xé, mực loang, ảnh mở ra qua một vật trong ảnh): {effect}, {ms} ms ({frames} khung hình), tại cú cắt quan trọng nhất.',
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
      fade: 'màu nền tràn ra từ một vật trên màn hình rồi rút đi, để lộ cảnh quay kế tiếp',
      dissolve: 'cắt khớp trên một hình hoặc màu mà cả hai cảnh quay cùng có',
      push: 'cảnh quay kế đẩy cảnh quay cũ ra theo hướng mà mọi thứ vốn đã chuyển động',
      wipe: 'quét bằng một hình của thế giới trong ảnh (mép trang giấy, một nét vẽ, một vật băng ngang khung hình)',
      zoom: 'máy quay xuyên qua một vật (cửa sổ, một chữ cái, một chấm) để vào cảnh quay kế tiếp',
      cover: 'cảnh quay kế trượt lên phủ cảnh quay cũ, đi sau một vật băng ngang khung hình',
      uncover: 'cảnh quay cũ trượt đi như một trang giấy hay tấm thẻ, để lộ cảnh quay kế',
      split: 'khung hình tách mở dọc theo một đường trong ảnh',
      morph: 'các yếu tố dùng chung di chuyển đến vị trí mới',
      circle: 'vòng iris mở ra từ một vật trên màn hình (mặt trời, một chấm, một ống kính)',
    },
    frame:
      'Khung hình: 16:9 (1920 × 1080) hoặc 9:16 (1080 × 1920), 30 fps. Giữ văn bản và khuôn mặt trong vùng an toàn, cách mỗi mép 5 %; với 9:16, cũng chừa trống 15 % phía trên và 20 % phía dưới, nơi các ứng dụng đặt nút của chúng.',
    shots:
      'Mỗi cảnh quay dài {min}–{max} s; mỗi cảnh quay nói rõ chủ thể làm gì (bằng một động từ hành động: "xuất hiện" không phải). Luân phiên các bố cục ở trên giữa các cảnh quay.',
    subject:
      'Hãy quay một chủ thể, không phải một trang: {subject}. Chủ thể này hành động trong từng cảnh quay (di chuyển, xoay, nghiêng, đáp xuống) và dẫn mắt đi qua các cú cắt; ít nhất một nửa số cảnh quay có thứ gì đó xoay.',
    subjects: {
      photo: 'bản tách nền của một vật thật trong ảnh (thuyền, cốc, xe đạp)',
      painting: 'một vật được vẽ bằng màu (thuyền, trái cây, chim)',
      drawing: 'một vật vẽ bằng nét, tự vẽ mình ra',
      print: 'một họa tiết in, khắc như khuôn in hoặc con dấu (chim, chìa khóa, mặt trời)',
      craft: 'một vật bằng giấy hoặc thủ công (chim giấy cắt, thuyền gấp, trái tim khâu)',
      digital: 'một vật vector phẳng hoặc biểu tượng hình',
      'art-movement': 'một vật được vẽ bằng chính các hình khối của trường phái',
      'east-asian': 'một vật vẽ bằng bút lông (cá, cành cây, mặt trăng)',
      'world-folk': 'một họa tiết dân gian (chim, hoa, nhân vật)',
      design:
        'một vật hình học hành xử như đồ vật thật (một cái đĩa và một tay cầm: chiếc chảo được nhấc lên, nghiêng đi và đặt xuống)',
      animation: 'một nhân vật hoặc đạo cụ được vẽ theo phong cách đó',
      genre: 'một vật biểu tượng của thể loại',
      literature: 'một vật từ thế giới của câu chuyện (sách, đèn, lá thư)',
      profession: 'một công cụ hoặc sản phẩm của nghề',
      'world-contemporary': 'một vật từ đường phố và màn hình của nền văn hóa đó',
    },
    craft: {
      photo:
        'Để ống kính tạo chuyển động: đẩy vào chậm, lướt qua một vật gần bị mờ, chuyển nét từ gần ra xa. Ảnh chỉ phóng to trông như trang trình chiếu: tách chủ thể khỏi nền và cho hai lớp chuyển động với tốc độ khác nhau. Âm thanh: chính nơi đó (gió, phố, phòng), tay chạm đồ vật, nhiều nhất một tiếng màn trập.',
      print:
        'Dựng hình như máy in: mỗi lần một màu mực phẳng, lệch chồng màu một chút, rồi ép xuống; các tờ giấy nhấc lên, lật và xếp chồng dưới máy quay vuông góc với giấy. Bóng mềm và quầng sáng biến mực thành ánh sáng: bỏ chúng đi, để màu hiện ra trọn vẹn. Âm thanh: trục lăn, tiếng dập của máy ép, giấy trượt và rách.',
      'east-asian':
        'Cho khoảng trống trong tranh diễn: máy quay đi dọc theo nó như tay mở cuộn tranh, và sương, nước hoặc nền trơn nối hai nơi. Hoa văn kín từ mép này sang mép kia khiến mắt không có lối đi: chỉ cho một vật chuyển động ở khoảng mở và để nó lắng lại trước khi cắt cảnh. Âm thanh: một tiếng gảy dây hoặc gõ gỗ giữa tĩnh lặng, nước, giấy.',
      painting:
        'Để màu vẽ tạo thay đổi: một nét cọ đặt hình, mảng loang lan ra, màu này luồn xuống dưới màu bên cạnh; máy quay trôi sát bề mặt, dù là thớ vải, gờ sơn hay độ bóng. Chất liệu bò trên hình đang di chuyển trông như bộ lọc: cố định hạt vào nền và nét cọ vào vật của nó. Âm thanh: lông cọ, nước, khăn lau trên mặt tranh.',
      drawing:
        'Để nét hiện ra đúng cách tay vẽ (đường, chấm, chà, vết mực), hình chính trước chi tiết, máy quay gần nơi nét chạm xuống. Hình vẽ hiện ra khắp nơi cùng lúc trông như máy làm: để một chỗ dẫn đầu. Nét của sinh vật sống có thể run từ hình này sang hình khác; tờ giấy đứng yên. Âm thanh: dụng cụ trên nền vẽ.',
      craft:
        'Di chuyển các mảnh như ngón tay làm: trượt, gấp, xoay quanh bản lề, đặt xuống, nghỉ một nhịp ngắn khi tay buông; máy quay thấp và gần. Mảnh trượt không trọng lượng trông như dán vào: giữ một ngọn đèn cố định phía trước hoặc sau, đáp lại từng chuyển động, để giấy nhăn, chỉ căng, đất sét lõm. Âm thanh: vật liệu được chạm, gấp, gõ.',
      digital:
        'Chuyển động theo đúng quy tắc dựng nên hình: điểm ảnh nhảy trọn ô, ký tự đổi tại chỗ, đường viền uốn theo điểm neo, khối quay dưới một nguồn sáng cố định. Điểm ảnh hay ký tự xoay, co giãn mượt sẽ phá lưới: vẽ lại ở mỗi bước và lia theo trọn ô; chỗ khác máy quay có thể lướt. Âm thanh: âm ngắn và trong, tiếng phím, tiếng ù trầm.',
      'art-movement':
        'Cho chính ý tưởng của trào lưu chuyển động: các mặt phẳng trượt qua nhau, chấm tụ thành hình, một nhân vật có khối quay dưới ánh sáng xiên. Bức tranh nổi tiếng với cú zoom chậm là trang chiếu bảo tàng: dựng cảnh mới từ loại hình khối của nó và cho chúng diễn lần lượt. Âm thanh: dụng cụ trên nền, cùng một nhạc cụ hay tiếng động của thời đó.',
      'world-folk':
        'Để hoa văn được làm ra trước mắt: lớn dần theo thứ tự dệt, thêu, chạm hoặc vẽ, máy quay đi theo đường viền rồi lùi ra toàn cảnh. Họa tiết bị bóp méo hay trộn với vùng khác sẽ mất ý nghĩa: di chuyển nguyên khối và giữ tính đối xứng. Âm thanh: khung cửi, kim, đục hay cọ đang làm việc, sân nhà phía sau.',
      design:
        'Chuyển động theo cấu trúc: các phần trượt theo trục của bố cục, khớp vào, tách ra, xoay quanh một trục thật; máy quay đi thẳng theo cạnh hoặc lên tường. Khi mọi thứ cùng động, trật tự mất: cho một phần chuyển động, các phần khác đáp lại, và kết cảnh ở khung hình đủ làm áp phích. Âm thanh: tiếng tách khô, then cài, gỗ, kính hay thép.',
      animation:
        'Đi từ tư thế này sang tư thế khác: lấy đà nhỏ, đổi nhanh, rồi nghỉ, chỉ còn mắt, tóc hoặc vải chuyển động, trong khi nền trôi theo nhịp riêng. Nhân vật được làm mượt đều khắp trông như lơ lửng: để trọng lượng dẫn trước, phần lỏng theo sau. Không có nhân vật thì nét vẽ nhảy và đổi theo từng khung hình. Âm thanh: bước chân, vải, mỗi va chạm một tiếng chuẩn xác.',
      genre:
        'Để ánh sáng tạo không khí trước mọi đồ vật: nó quét, lóe, chập chờn hoặc tắt, và chủ thể đáp lại; máy quay tìm ra sự vật từ sau một góc hoặc dọc theo dấu vết. Bày hết đạo cụ của thể loại cùng lúc là thành tiệm phục trang: mỗi cảnh một manh mối, phần còn lại để ngoài khung. Âm thanh: căn phòng hoặc thời tiết, rồi một tiếng động chưa được giải thích.',
      literature:
        'Kể qua những gì người ta để lại: cánh cửa hé, hơi nước trên tách, ngọn đèn đang tắt; máy quay đi từ chi tiết nhỏ đến ý nghĩa của nó, một cú cắt trả lời hoặc trì hoãn câu hỏi. Hình lặp lại lời bên cạnh không thêm gì: hãy cho thấy khoảnh khắc trước hoặc sau đó. Âm thanh: trang giấy, ngòi bút, bước chân phòng bên, rồi im lặng.',
      profession:
        'Cho thấy công việc theo đúng trình tự: dụng cụ bám vào, làm một việc chính xác, và kết quả vẫn trong khung; máy quay đi từ bàn làm việc đến điểm tiếp xúc rồi quay lại. Bắt tay và biểu tượng bay lơ lửng hợp với mọi nghề: hãy quay động tác chỉ nghề này mới có, trong ánh sáng nơi làm việc của nó. Âm thanh: dụng cụ trên vật liệu, căn phòng đang làm việc.',
      'world-contemporary':
        'Chuyển động như chính nơi đó: biển hiệu sáng dần từng phần, tấm pa-nô vẽ lăn qua, cửa cuốn kéo lên, nhãn dán đập xuống; máy quay đi ngang tầm mắt và dừng ở một vật. Một đống biểu tượng quốc gia là quầy lưu niệm: chọn một đồ vật hằng ngày, để màu sắc và vết mòn nói lên nơi chốn. Âm thanh: xe cộ, tiếng người, radio trong nhà.',
    },
  },
  check: {
    strongest:
      'Dành những thủ pháp nổi bật nhất của phong cách cho thứ cần thấy đầu tiên; giữ văn bản chính và các chi tiết nhỏ đơn giản, dễ đọc.',
    share: 'khoảng {pct} %',
    ratio: 'Thang cỡ chữ: mỗi cỡ bằng {ratio} lần cỡ ngay dưới.',
    tiers: {
      display: 'Chữ cỡ lớn',
      heading: 'Tiêu đề',
      label: 'Nhãn',
      body: 'Văn bản chính',
    },
    cases: {
      upper: 'viết hoa toàn bộ',
      lower: 'viết thường toàn bộ',
      title: 'viết hoa các từ chính',
      sentence: 'viết hoa đầu câu',
      'small-caps': 'chữ hoa nhỏ',
    },
    tier: '{tier}: {case}, giãn chữ {tracking} em, chiều cao dòng {leading}',
    title: 'Kiểm tra trước khi hoàn tất',
    colours: 'Chỉ dùng các màu sau:',
    shares: 'Chỉ dùng các màu sau, mỗi màu chiếm xấp xỉ tỷ lệ diện tích đã nêu:',
    fonts: 'Chỉ dùng các phông chữ và độ đậm này: {fonts}.',
    pairs: 'Chỉ dùng các cặp màu sau cho văn bản chính (4.5:1):',
    large: 'Tiêu đề và chữ lớn cũng có thể dùng các cặp màu sau có độ tương phản ít nhất 3:1:',
    pair: '{fg} trên {bg} ({ratio}:1)',
    buttons:
      'Nhãn nút trên nền {bg}: không màu nào đạt 4.5:1; màu tốt nhất là {fg} với tỷ lệ {ratio}:1, vì vậy hãy đặt chữ cỡ lớn và đậm.',
    avoid: 'Không dùng những thứ sau',
    preview:
      'Nếu có thể xem trước hoặc kết xuất thành phẩm, hãy quan sát và sửa những điểm không đáp ứng danh sách này.',
  },
  never: {
    items: {
      colour: 'Bảng màu',
      fonts: 'Cặp phông chữ',
      layout: 'Bố cục',
      motion: 'Chuyển động',
      texture: 'Kết cấu',
      ornaments: 'Họa tiết trang trí',
      charts: 'Kiểu biểu đồ',
    },
    hues: 'Màu chủ đạo hoặc màu nhấn thuộc các tông sau: {hues}',
    hue: {
      red: 'đỏ',
      orange: 'cam',
      yellow: 'vàng',
      green: 'xanh lá',
      cyan: 'lục lam',
      blue: 'xanh dương',
      purple: 'tím',
      pink: 'hồng',
    },
    flags: {
      gradient: 'Tô chuyển sắc',
      shadow: 'Mọi loại bóng đổ',
      'soft-shadow': 'Bóng mềm, mờ (bóng cứng lệch vị trí vẫn được)',
      glow: 'Quầng sáng',
    },
    rounded: 'Góc bo tròn',
    radius: 'Góc bo với bán kính lớn hơn {pct} % cạnh ngắn',
  },
}
