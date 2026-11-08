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
  forUserKind: (name, kind) => `Thiết kế ${KIND_VI[kind]} theo phong cách ${name}.`,
  guide: {
    process: 'Cách thực hiện',
    processLines: [
      '1. Trước khi bố trí, ghi rõ cần làm gì, ai dùng và ở đâu, điều họ phải nắm được trong ba giây, cùng một thủ pháp đặc trưng của phong cách khiến họ nhớ đến thiết kế.',
      '2. Hình dung phiên bản ai cũng sẽ làm, rồi làm một phiên bản khác: để phong cách định hình bố cục, đừng chỉ đổi màu một bố cục có sẵn.',
      '3. Dùng nội dung có thật, cụ thể (tên, địa điểm, ngày tháng, giá). Không dùng lorem ipsum, Acme hay Jane Doe; không bịa lời chứng thực, giải thưởng hay số liệu. Bỏ thông tin chưa được cung cấp thay vì bịa ra; không để trống hay ghi “chờ xác nhận”.',
      '4. Rà soát một lần trước khi trả lời. Khi làm mờ, yếu tố chính có còn nổi bật đầu tiên? Thiết kế có thể giữ nguyên để dùng cho chủ đề khác không? Mỗi yếu tố có chức năng không? Phong cách có bị làm nhạt đi không? Sửa tất cả trong một lượt rồi dừng.',
    ],
    craft: 'Kỹ thuật thiết kế',
    craftLines: [
      '- Kiểu chữ: chỉ dùng các phông ở trên; mỗi cấp lớn ít nhất 1.3 lần cấp kế tiếp; tiêu đề chính tối đa ba dòng; chiều cao dòng văn bản chính 1.4 đến 1.6 (1.6 đến 1.8 với tiếng Trung, Nhật, Hàn), 45 đến 75 ký tự mỗi dòng; nhấn bằng độ đậm hoặc cỡ chữ, không đổi màu riêng một từ.',
      '- Khoảng cách: một thang chung (4, 8, 16, 24, 32, 48, 64, 96 px); sát trong nhóm, thoáng giữa các nhóm, trên tiêu đề rộng hơn dưới; một vài đường căn chỉnh chung.',
      '- Màu sắc: theo vai trò trong bảng màu ở trên. Văn bản chính có độ tương phản ít nhất 4.5:1 với nền thực tế, chữ lớn 3:1; chữ trên ảnh chỉ đặt ở vùng ít chi tiết hoặc trên lớp phủ tạo tương phản.',
      '- Câu chữ: ngắn, cụ thể, tiêu đề chỉ phù hợp với chủ đề này, nút ghi rõ chức năng. Không dùng từ sáo rỗng (nâng tầm, liền mạch, khai phóng, thế hệ mới), không dùng khẩu hiệu kiểu “Không phải X. Mà là Y.”.',
      '- Hình ảnh: dùng chất liệu thể hiện riêng của phong cách và một ngôn ngữ thị giác thống nhất; ít ảnh, kích thước lớn, mỗi ảnh có chức năng; vật thể đơn lẻ được tách nền; không cắt mất chi tiết quan trọng. Không có chữ, biểu trưng, thương hiệu có thật hay người thật; không ghép từ các hình cơ bản. Nếu không tạo được ảnh, viết yêu cầu cho từng ảnh theo mẫu trên và để khung có nhãn mô tả.',
      '- Bỏ các dấu hiệu thiết kế AI quen thuộc trừ khi phong cách cần đến: nhãn viết hoa trên mọi tiêu đề, “01 —” hay “02 / 06” để trang trí, dải “A · B · C”, mũi tên gắn thêm vào nút, ba thẻ biểu tượng giống nhau một hàng, thẻ lồng thẻ, chuyển sắc tím sang xanh lam, quầng sáng, biểu tượng cảm xúc làm biểu tượng giao diện.',
      '- Đa dạng: đổi bố cục giữa các trang và các phần, không lặp lại hai lần liên tiếp; không mặc định dùng phần mở đầu căn giữa, lưới thẻ hay chia đôi bằng nhau.',
      '- Nếu đính kèm được ảnh, thêm hai hoặc ba ảnh ví dụ của phong cách để tham khảo chất liệu thể hiện, màu sắc và chất bề mặt, không lấy chủ thể trong đó làm mẫu.',
    ],
    kind: {
      site: {
        title: 'Với trang web',
        lines: [
          '- Trang hoạt động được bằng HTML và CSS, thích ứng từ chiều rộng 320 px đến màn hình lớn, không cuộn ngang, một cột trên điện thoại; văn bản chính 16 đến 18 px, không gì dưới 14 px; tiêu đề phần ít nhất 32 px trên máy tính.',
          '- Màn hình đầu nói rõ đây là gì và đưa ra một hành động chính. Không rập khuôn phần mở đầu, ba tính năng, lời chứng thực, lời kêu gọi hành động: mỗi phần có bố cục và lý do riêng.',
          '- Mọi thành phần dẫn tới địa chỉ đều là liên kết <a href>, kể cả khi có hình thức nút; liên kết sang trang web khác mở trong thẻ mới (rel="noopener noreferrer"). Mỗi liên kết và nút có trạng thái di chuột và tiêu điểm bàn phím rõ ràng, không dịch chuyển hay che chữ, con trỏ hình bàn tay và vùng bấm 44 px.',
          '- Nếu có bảng màu sáng và tối, tuân theo prefers-color-scheme và kiểm tra tương phản ở cả hai.',
          '- Chuyển động: ngắn (150 đến 500 ms, transform và opacity), hiệu ứng xuất hiện chỉ chạy một lần, không chuyển động vô tận; tôn trọng prefers-reduced-motion; nội dung hiển thị khi không có JavaScript.',
          '- Đường kẻ, chấm, khối, khung dùng CSS, không dùng SVG hay ảnh; biểu tượng từ cùng một bộ, cùng độ dày nét; HTML có ngữ nghĩa, văn bản thay thế cho ảnh, nhãn trên ô nhập.',
          '- Kiểm tra ở 320, 390, 768 và 1280 px.',
        ],
      },
      deck: {
        title: 'Với bản trình chiếu',
        lines: [
          '- Trang chiếu tỷ lệ 16:9 (1920 × 1080). Lập dàn ý trước: mỗi trang có vai trò, tiêu đề, thông điệp một câu và hình ảnh chính. Một ý mỗi trang.',
          '- Tiêu đề nêu thông điệp (“Lượt đặt chỗ tăng 28 % từ tháng Năm”, không phải “Lượt đặt chỗ”), trong một hoặc hai dòng.',
          '- Ở chiều rộng 1920 px: tiêu đề 56 đến 96 px, văn bản chính ít nhất 28 px, không gì dưới 20 px, tối đa khoảng 40 từ mỗi trang. Tách trang quá nhiều nội dung thay vì thu nhỏ chữ.',
          '- Dùng cùng một hệ lưới và lề cho mọi trang chiếu; tiêu đề và các yếu tố lặp lại giữ nguyên vị trí.',
          '- Ít nhất bốn nhóm bố cục trong tám trang chiếu, không lặp bố cục hai lần liên tiếp; sau trang dày đặc là một trang thoáng.',
          '- Từ ba con số trở lên, dùng biểu đồ với nhãn trực tiếp và làm nổi bật giá trị chính; các bước thành lưu đồ; một con số lớn có thể chiếm cả trang chiếu.',
          '- Mỗi trang chiếu có ghi chú cho người thuyết trình: hai đến bốn câu về nội dung cần nói.',
          '- Kết thúc rõ ràng: một hành động, thông tin liên hệ hoặc ngày hẹn.',
        ],
      },
      poster: {
        title: 'Với áp phích hoặc tờ rơi',
        lines: [
          '- Bàn giao bảng vẽ kích thước cố định (ví dụ A3 dọc hoặc 1080 × 1350 px), không phải trang cuộn.',
          '- Một yếu tố nổi trội, ảnh hoặc tiêu đề, và ba cấp rõ ràng: tiêu đề, thông tin chính, chữ nhỏ. Đọc được trong nửa giây ở chiều rộng 300 px và từ khoảng cách vài mét.',
          '- Tiêu đề vài từ; ngày, địa điểm và cách tham gia đặt cùng nhau tại điểm cuối của luồng nhìn.',
          '- Có ý tưởng thị giác thay vì chỉ trang trí: ảnh và chữ tạo thành một bố cục.',
          '- Mọi chi tiết quan trọng cách mép vào trong ít nhất 5 %; khi in, thêm 3 mm tràn lề và giữ chữ nhỏ ít nhất 8 pt.',
          '- Không đặt chữ lên vùng ảnh nhiều chi tiết; tương phản vẫn rõ khi in và dưới ánh sáng ban ngày.',
        ],
      },
      social: {
        title: 'Với bài đăng mạng xã hội',
        lines: [
          '- Dùng kích thước của nền tảng: 1080 × 1080, 1080 × 1350 hoặc 1080 × 1920 cho tin (không đặt chữ quan trọng trong 220 px phía trên và 300 px phía dưới).',
          '- Khiến người xem dừng lướt trong nửa giây: một chủ đề, một thông điệp, tiêu đề ba đến tám từ với cỡ ít nhất 80 px, không gì dưới 24 px.',
          '- Bài nhiều ảnh mở đầu bằng điểm thu hút, mỗi trang một ý và kết thúc bằng bước tiếp theo; một hệ thống thị giác, mỗi trang một bố cục khác.',
          '- Tương phản cao, ít chữ; không có chữ nhỏ, liên kết hay mã QR không dùng được trong bảng tin.',
        ],
      },
      doc: {
        title: 'Với tài liệu',
        lines: [
          '- Trang A4 hoặc Letter với lề 18 đến 25 mm; văn bản chính 10 đến 12 pt, chiều cao dòng khoảng 1.45, mỗi dòng 60 đến 75 ký tự; cấp tiêu đề phân biệt rõ, có thể dùng lập mục lục.',
          '- Phong cách thể hiện rõ ở bìa, tiêu đề, đường kẻ và điểm nhấn; trang nội dung tiết chế, dễ đọc và vẫn in rõ ở thang xám.',
          '- Mở bằng đoạn dẫn ngắn nêu ý chính; phóng lớn một trích dẫn hoặc số liệu then chốt làm điểm tập trung thị giác của trang.',
          '- Bảng có hàng tiêu đề, các số được căn chỉnh kèm đơn vị, không có đường kẻ dọc; hình minh họa có chú thích.',
          '- Tiêu đề đi cùng nội dung, không có dòng đơn lẻ ở đầu hay cuối trang; có số trang và đầu trang lặp lại.',
          '- Trong HTML, thêm CSS cho bản in (kích thước và lề qua @page).',
        ],
      },
      card: {
        title: 'Với thiệp',
        lines: [
          '- Khổ nhỏ cố định (thiệp mời 5 × 7 in, thiệp chúc mừng, danh thiếp 85 × 55 mm), có mặt trước và mặt sau tiết chế hơn nếu cần.',
          '- Một thông điệp chính; thông tin thiết yếu (tên, ngày, giờ, địa điểm, cách phản hồi) đặt cùng nhau và rõ ràng, không dưới 7 pt trên danh thiếp hoặc 9 pt ở các loại khác.',
          '- Một hình ảnh hoặc họa tiết đặc trưng của phong cách; bố cục căn giữa phù hợp với thiệp mời và thiệp chúc mừng.',
          '- Giữ chữ cách đường xén vào trong 4 mm và thêm 3 mm tràn lề khi in.',
        ],
      },
    },
  },
  subject:
    'Viết mỗi yêu cầu tạo ảnh theo mẫu này, thay `{subject}` bằng một câu đơn giản nêu đủ các yếu tố phải xuất hiện, ví dụ: “Chủ thể: cảnh tĩnh vật trên mặt bàn: một ấm trà gốm tròn, hai tách nhỏ và một cuốn sách chưa mở.” Không có chữ, biểu trưng hay khuôn mặt trong ảnh.',
}
