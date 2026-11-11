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
    title: '{name} — design system',
    intro:
      'This is the design system of this project. Every screen, page and document in it follows this file: use only these tokens and rules, and never invent new colours, fonts, sizes or effects.',
    colours: 'Colour tokens',
    lightScheme: 'Light scheme',
    darkScheme: 'Dark scheme',
    oneScheme: 'This style has one scheme only: keep these colours in dark mode too.',
    tokens: {
      bg: 'page background',
      surface: 'panels, cards and inputs',
      text: 'body text and headings',
      'text-muted': 'secondary text',
      primary: 'main colour: primary buttons, key shapes, links where they pass',
      secondary: 'second colour, in smaller areas',
      accent: 'third colour, the smallest touches',
      border: 'rules and borders',
      'on-primary': 'text and icons on the main colour',
    },
    css: 'Always use them as CSS custom properties, never as raw values in components:',
    pass: 'Text pairs that pass AA (4.5:1); use text only in these pairs:',
    pair: '{fg} on {bg}: {ratio}:1',
    typography: 'Typography',
    families: 'Use these families for every text:',
    scale: 'Type scale: ratio {ratio} on a 16 px body. Use only these sizes:',
    scaleHead: '| Level | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      h4: 'Heading 4',
      body: 'Body',
      small: 'Small',
      caption: 'Caption',
    },
    weights: 'Weights: headings {heading}, body text {body}, emphasis {bold}.',
    accentWeight: 'Quotes and highlights: weight {accent}.',
    leading:
      'Line heights: headings {heading}, body text {body}, Chinese, Japanese and Korean body text {cjk}.',
    space: 'Space, shape and depth',
    spacing:
      'Spacing scale; the base step is {base} px. Every margin, gap and padding is one of these steps:',
    corners: 'Corners: small {sm}, medium {md}, large {lg}, full {full}.',
    pillCorners:
      'Buttons, inputs and chips are fully round; cards and dialogs use the large corner.',
    border: 'Border: {border}.',
    noBorder: 'Border: none; separate areas with the surface colour and space.',
    shadows: 'Shadows: {one} for raised parts, {two} for dialogs and menus.',
    noShadow: 'Shadows: none; depth comes from colour and borders only.',
    rules: 'Rules: {name} ({detail}).',
    surface: 'Surfaces: flat fills.',
    glass:
      'Surfaces: translucent panels over a blurred background (`backdrop-filter: blur(16px)`), with the border as a highlight.',
    texture: 'Texture: {texture}, over the page background only, never under small text.',
    components: 'Components',
    componentsIntro: 'Build every control from the tokens above. Every control has these states:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Active (pressed): {active}.',
      focus: 'Focus-visible: {focus}; never remove it.',
      disabled: 'Disabled: {disabled}; no hover.',
      selected: 'Selected: {selected}.',
    },
    parts: {
      primary: 'Primary button',
      secondary: 'Secondary button',
      ghost: 'Ghost button',
      input: 'Inputs and selects',
      card: 'Cards',
      nav: 'Navigation bar',
      chip: 'Tags and chips',
      link: 'Links',
      table: 'Tables',
      dialog: 'Dialogs',
      icons: 'Icons',
    },
    layout: 'Layout and responsive',
    patterns: 'Use these page patterns, and vary them from page to page:',
    grid: 'Grid: 12 columns with a {gutter} px gutter; content at most {max} px wide, centred.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Below 640 px: one column; every heading steps down one level; side margins {margin} px.',
      medium: '640 to 1023 px: up to 6 columns; the navigation collapses into a menu button.',
      large: '1024 to 1279 px: 12 columns and the full navigation bar.',
      wide: '1280 px and wider: the content stays at {max} px; only the space around it grows.',
    },
    pictures: 'Pictures',
    photos: 'Photo treatment: {photos}.',
    frames: 'Frames: {name} ({detail}).',
    pattern: 'Picture prompt for an image model; replace {subject} with what the picture shows:',
    materials: 'Other materials',
    slides:
      'Slides: 1920 × 1080 px; titles {title} px (Heading 1 × 2); body text at least 24 px; one idea per slide; vary the page patterns above.',
    documents:
      'Documents: body text {body} pt; headings {h4}, {h3}, {h2} and {h1} pt; the same colours and families.',
    posters:
      'Posters: set the display size first ({display} px at 1080 px wide); everything else clearly smaller.',
    never: 'Never',
    tokensOnly: 'Never use a colour, font, size, corner or shadow that is not a token above.',
    failing: 'Never set {fg} text on {bg}: {ratio}:1 fails AA.',
  },
  forUserKind: (name, kind) => `Thiết kế ${KIND_VI[kind]} theo phong cách ${name}.`,
  subject:
    'Viết mỗi yêu cầu tạo ảnh theo mẫu này, thay `{subject}` bằng một câu đơn giản nêu đủ các yếu tố phải xuất hiện, ví dụ: “Chủ thể: cảnh tĩnh vật trên mặt bàn: một ấm trà gốm tròn, hai tách nhỏ và một cuốn sách chưa mở.” Không có chữ, biểu trưng hay khuôn mặt trong ảnh.',
}
