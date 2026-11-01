// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Mở GladOffice',
  navAbout: 'Giới thiệu',
  navPrivacy: 'Quyền riêng tư',
  navLicenses: 'Giấy phép',
  navStyles: 'Phong cách',
  opensInNewTab: 'mở trong thẻ mới',

  // Not found (404.html)
  notFoundTitle: 'Không tìm thấy trang',
  notFoundText:
    'Không có nội dung nào tại địa chỉ này. Liên kết có thể đã lỗi thời hoặc bị nhập sai.',

  // About
  aboutTitle: 'Giới thiệu về GladOffice',
  aboutDescription:
    'GladOffice là bộ ứng dụng văn phòng miễn phí chạy trong trình duyệt của bạn, không cần tài khoản. Các tệp của bạn vẫn ở trên thiết bị của bạn.',
  aboutIntro: 'GladOffice là bộ ứng dụng văn phòng miễn phí chạy trong trình duyệt của bạn.',
  aboutApps:
    'Bộ ứng dụng này có tài liệu, bảng tính, bản trình bày, PDF, thiết kế, bản mô phỏng trang web và ứng dụng, cùng mã và văn bản.',
  aboutNoAccount: 'Không cần tài khoản.',
  aboutOffline: 'Hoạt động ngoại tuyến.',
  aboutLocal: 'Các tệp của bạn vẫn ở trên thiết bị của bạn.',
  aboutFormats: 'Mở và lưu các tệp Word, Excel, PowerPoint và PDF.',
  aboutAi: 'AI tùy chọn với nhà cung cấp của riêng bạn.',
  versionHeading: 'Phiên bản',
  version: 'Phiên bản {version}',
  licensesPointer: 'Mã nguồn, giấy phép và quyền được cấp: {licenses}.',
  connectorPointer:
    'Các công cụ AI trên máy tính của bạn, như Claude Code hoặc Codex, có thể làm việc trong GladOffice thông qua {connector}.',
  licenseLink: 'Giấy phép',
  thirdPartyNotices: 'Thông báo của bên thứ ba',
  noticeLink: 'Thông báo',
  converterText:
    'Trình chuyển đổi tùy chọn mở và lưu các tệp Office và OpenDocument đời cũ (doc, xls, ppt, odt, ods, odp và rtf) bằng LibreOffice được biên dịch cho WebAssembly và cấp phép theo Mozilla Public License 2.0. Mã nguồn của phần mềm này: {libreoffice}. Các thay đổi của chúng tôi đối với phần mềm này và các tập lệnh dùng để biên dịch nó: {buildScripts}.',
  contactHeading: 'Liên hệ',
  contactText: 'Chúng tôi hoan nghênh các câu hỏi và đề xuất gửi đến {email}.',
  privacyPointer: 'Cách GladOffice xử lý dữ liệu của bạn: {privacy}.',

  // Licences & credits
  licensesTitle: 'Giấy phép và ghi công',
  licensesDescription:
    'Giấy phép, quyền được cấp và ghi công cho GladOffice, các thư viện của ứng dụng và những tác phẩm bạn tạo bằng ứng dụng.',
  openSourceHeading: 'Nguồn mở',
  openSourceText:
    'GladOffice có mã nguồn mở theo giấy phép Apache-2.0: {license}. Mã nguồn: {github}. Các thành phần của bên thứ ba vẫn giữ giấy phép riêng.',
  ownershipHeading: 'Tệp của bạn thuộc về bạn',
  ownershipText:
    'Các tài liệu và tác phẩm khác do bạn tạo thuộc về bạn. Chúng tôi không tuyên bố nắm giữ bất kỳ quyền nào đối với chúng.',
  permissionHeading: 'Quyền được cấp bổ sung bên cạnh giấy phép Apache-2.0',
  permissionText:
    'Ngoài giấy phép Apache-2.0, các tài liệu, trang chiếu, trang web, video, âm nhạc và tác phẩm khác mà bạn tạo bằng các mẫu, hình ảnh, biểu tượng, âm nhạc và âm thanh của GladOffice có thể được sử dụng cho bất kỳ mục đích nào, kể cả mục đích thương mại, mà không cần ghi công và không cần kèm theo bất kỳ thông báo giấy phép nào.',
  permissionScope:
    'Quyền được cấp này áp dụng cho các tác phẩm của bạn. Phông chữ và các thành phần của bên thứ ba vẫn giữ giấy phép riêng.',
  templatesHeading: 'Mẫu',
  templatesText:
    'Các mẫu của GladOffice được những người đóng góp cho ứng dụng tạo ra với sự hỗ trợ của AI.',
  templatesGallery:
    'Các mẫu trang web trong bộ sưu tập TheGallery được điều chỉnh từ TheGallery của Kyle Provost (giấy phép MIT, bản quyền 2026 Kyle Provost), vốn cũng được tạo với sự hỗ trợ của AI. Tất cả các mẫu đều được cấp phép theo MIT, cùng với quyền bổ sung nêu trên cho những tác phẩm bạn tạo bằng các mẫu đó.',
  picturesHeading: 'Hình ảnh',
  picturesText:
    'Hình ảnh của GladOffice được những người đóng góp cho ứng dụng tạo ra với sự hỗ trợ của AI và được đưa vào phạm vi công cộng theo CC0 1.0 Universal.',
  picturesGallery:
    'Hình ảnh trong các mẫu trang web TheGallery được lấy từ mã của chính các trang web đó và được cấp phép theo MIT: TheGallery, bản quyền 2026 Kyle Provost. Xin cảm ơn. Thông tin ghi công và giấy phép đầy đủ có trong {notice}.',
  iconsHeading: 'Biểu tượng',
  iconsText:
    'Phosphor Icons là thư viện biểu tượng của bên thứ ba theo giấy phép MIT. Toàn văn giấy phép của thư viện có trong {notices}.',
  fontsHeading: 'Phông chữ',
  fontsText:
    'Tất cả các họ phông chữ có trong GladOffice đều được cấp phép theo SIL Open Font License (OFL) hoặc Apache 2.0. Được phép nhúng các phông chữ này vào tài liệu. Các Tên Phông chữ Dành riêng và mọi việc đổi tên cục bộ được ghi lại trong {notice} và trong các giấy phép phông chữ tại {notices}. Không được bán riêng các tệp phông chữ OFL.',
  musicHeading: 'Âm nhạc và âm thanh',
  musicIntro:
    'Âm nhạc và âm thanh trong GladOffice được lưu dưới dạng bản nhạc hoặc tham số tổng hợp âm thanh trong mã, không phải dưới dạng bản ghi âm.',
  musicScores:
    'Tệp .gladmusic chứa dữ liệu nốt nhạc: nốt nhạc, tiết tấu và lựa chọn nhạc cụ. Các tệp bản nhạc của cả tác phẩm nguyên gốc lẫn tác phẩm cổ điển đều theo CC0 1.0 Universal; xem {scoreLicense}.',
  musicSources:
    'Các bản nhạc cổ điển được lấy từ những bản in thuộc phạm vi công cộng và những bản mã hóa theo CC0 hoặc thuộc phạm vi công cộng. Xin cảm ơn OpenScore, PDMX, Mutopia và các nguồn khác được liệt kê trong {notice}.',
  musicSynth:
    'Âm thanh được tạo trong trình duyệt của bạn bằng bộ tổng hợp âm thanh của GladOffice (mã được cấp phép theo Apache-2.0). Âm thanh nhạc cụ là các tệp tham số của bộ tổng hợp âm thanh đó, thuộc phần mềm được cấp phép theo Apache-2.0, được hiệu chỉnh theo các bản ghi âm theo CC0 hoặc thuộc phạm vi công cộng, và các bản ghi âm đó không được phân phối kèm. Các nguồn có trong {notice} và {assets}.',
  musicEffects:
    'Hiệu ứng âm thanh được bộ tổng hợp âm thanh tạo ra từ các tham số tổng hợp âm thanh được định nghĩa trong mã (MIT). Một số tham số này được rút ra bằng cách phân tích các bản ghi âm tham chiếu, vốn không được phân phối kèm; xem “Sound effects analysed from recordings” trong {assets}.',
  musicExports:
    'Âm nhạc và âm thanh bạn xuất hoặc đưa vào bản trình bày là tác phẩm của bạn theo quyền bổ sung nêu trên. Điều này bao gồm MP3, WAV, FLAC, M4A, các bản nhạc PDF/PNG/SVG và video.',
  builtOnHeading: 'Thành phần nền tảng và mã nguồn',
  builtOnIntro:
    'GladOffice chủ yếu sử dụng các bộ máy xử lý và thư viện của bên thứ ba sau đây (cùng một số thành phần khác):',
  builtOnSvelte: 'Svelte (gần như toàn bộ giao diện, ngoại trừ Sheets);',
  builtOnText:
    'GenOffice của Mainfunc, Inc. (Genspark), Apache-2.0 (trình soạn thảo tài liệu và các bộ máy xử lý đọc, ghi và chuyển đổi tệp .docx, .xlsx và .pptx);',
  builtOnDocs: 'Tiptap và ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc và Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract và QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX và Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow và tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz và Mediabunny (bố cục, phông chữ và video).',
  enginesText:
    'Giấy phép và thông tin ghi công của các thành phần này có trong {notices}; các lời cảm ơn bổ sung có trong {notice}.',
  mtxText:
    'Bộ giải mã MicroType Express (MTX) được cấp phép theo MPL-2.0. Mã nguồn của bộ giải mã nằm trong kho mã tại {mtx}.',
  trademarksHeading: 'Tuyên bố',
  trademarksText:
    'GladOffice là một dự án độc lập. Dự án không liên kết với Microsoft, Adobe, Genspark hay bất kỳ công ty hoặc tổ chức nào khác. Word, Excel, PowerPoint, PDF và các tên khác được đề cập là nhãn hiệu của các chủ sở hữu tương ứng và chỉ được dùng để mô tả khả năng tương thích với định dạng tệp.',
  sourceStatementText:
    'Dự án này chưa từng dịch ngược hoặc thực hiện kỹ thuật đảo ngược đối với bất kỳ phần mềm độc quyền, nguồn đóng nào. Tất cả mã và thư viện bên ngoài mà dự án sử dụng đều là phần mềm tự do và nguồn mở, theo các giấy phép ít hạn chế (như MIT, Apache 2.0 và BSD) hoặc giấy phép copyleft yếu (MPL 2.0); dự án không sử dụng mã theo giấy phép copyleft mạnh như GPL, AGPL hoặc LGPL.',
  copyrightHeading: 'Vấn đề bản quyền',
  copyrightText:
    'Nếu bạn có quan ngại về bản quyền, vui lòng liên hệ {email}, nêu rõ mục liên quan và các chi tiết để chúng tôi có thể điều tra.',
  scoreLicenseLink: 'Giấy phép bản nhạc (CC0 1.0)',
  assetModificationsLink: 'Các thay đổi đối với tài nguyên',

  // Connector (connector.html)
  connectorTitle: 'Trình kết nối GladOffice',
  connectorDescription:
    'Cài đặt trình kết nối GladOffice, chương trình nhỏ cho phép các công cụ AI trên máy tính của bạn làm việc với GladOffice.',
  connectorIntro:
    'Các công cụ AI trên máy tính của bạn, như Claude Code, Codex hoặc Cursor, làm việc với GladOffice thông qua một chương trình nhỏ trên chính máy tính đó: trình kết nối GladOffice. Một trang web hoặc tiện ích mở rộng trình duyệt không thể là chương trình đó, nên bạn cài đặt chương trình một lần, bên ngoài trình duyệt.',
  connectorInstallHeading: 'Cài đặt',
  connectorNode:
    'Trình kết nối cần Node.js 22.12 trở lên. Chạy lệnh dành cho hệ điều hành của bạn trong cửa sổ dòng lệnh: lệnh này kết nối các trình duyệt và công cụ AI của bạn chỉ trong một bước.',
  connectorMacLinux: 'macOS và Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Nhà phát triển (npm)',
  connectorAfter:
    'Sau đó, khởi động lại các công cụ AI đang chạy để chúng tìm thấy trình kết nối, rồi chọn Thử lại trong tiện ích mở rộng trình duyệt của GladOffice.',
  connectorRemoveHeading: 'Gỡ bỏ',
  connectorRemove: 'Để ngắt kết nối các trình duyệt và công cụ AI của bạn, hãy chạy:',
  connectorReleases:
    'Các tập lệnh cài đặt là một phần của mỗi bản phát hành GladOffice ({releases}). Chúng kiểm tra xem có Node.js hay không rồi chạy lệnh thiết lập ở trên.',
  copy: 'Sao chép',
  copied: 'Đã sao chép',

  // Privacy
  privacyTitle: 'Quyền riêng tư',
  privacyDescription:
    'GladOffice không thu thập bất kỳ thông tin nào về bạn. Tài liệu của bạn không bao giờ rời khỏi thiết bị của bạn.',
  privacyIntro:
    'GladOffice chạy trong trình duyệt của bạn. Chúng tôi không thu thập bất kỳ thông tin nào về bạn, và tài liệu của bạn không bao giờ rời khỏi thiết bị của bạn.',
  noneHeading: 'Những gì chúng tôi không có',
  noneAnalytics: 'Không có bất kỳ hình thức phân tích hay thống kê nào.',
  noneTracking:
    'Không có quảng cáo và không có hoạt động theo dõi do các trình cắm mạng xã hội thực hiện.',
  noneAccounts: 'Không có tài khoản.',
  noneCookies:
    'Không có cookie hay dữ liệu tương tự nào được gửi đến máy chủ. Những gì GladOffice lưu trong trình duyệt của bạn (các cài đặt như ngôn ngữ và chủ đề giao diện, tệp gần đây, bản sao khôi phục) chỉ nhằm giúp ứng dụng hoạt động: dữ liệu này vẫn ở trong trình duyệt của bạn, không bao giờ được đồng bộ giữa các thiết bị và sẽ bị xóa khi bạn xóa dữ liệu của trang web này trong trình duyệt. Bản thân trang web là trang tĩnh; ứng dụng chạy cục bộ trong trình duyệt của bạn.',
  noneFonts:
    'Không có phông chữ bên ngoài. Tất cả phông chữ được lưu trữ trên tên miền của chính chúng tôi; chúng tôi không sử dụng Google Fonts hay bất kỳ dịch vụ phông chữ nào khác.',
  noneResources:
    'Không có tài nguyên bên ngoài. Các mẫu và tệp khác được lưu trữ trên tên miền của chính chúng tôi; chúng tôi không dùng hotlink hay nhúng nội dung từ các trang web khác.',
  documentsHeading: 'Tài liệu của bạn',
  documentsText:
    'Các tài liệu bạn mở, tạo và chỉnh sửa không bao giờ rời khỏi thiết bị của bạn. Danh sách tệp gần đây và các bản sao khôi phục bảo vệ nội dung chưa lưu được giữ trong bộ nhớ của trình duyệt (IndexedDB). Bộ nhớ đệm ngoại tuyến chỉ chứa ứng dụng, mẫu và phông chữ, không bao giờ chứa tài liệu của bạn.',
  aiHeading: 'AI',
  aiText:
    'AI mặc định bị tắt. Chỉ sau khi bạn cấu hình nhà cung cấp AI của riêng mình và nhấn Gửi, nội dung mới được gửi trực tiếp từ trình duyệt của bạn đến nhà cung cấp đó, theo chính sách quyền riêng tư của họ. Không có máy chủ nào của chúng tôi ở giữa, và các khóa của bạn vẫn ở trên thiết bị của bạn.',
  externalHeading: 'Nội dung bên ngoài trong tài liệu',
  externalText:
    'Các hình ảnh ở trang web khác mà tài liệu liên kết đến không được tải: thay vào đó, GladOffice hiển thị vùng giữ chỗ hoặc liên kết, nên việc mở tài liệu không bao giờ liên hệ với trang web khác.',
  logsHeading: 'Nhật ký máy chủ',
  logsText:
    'Trang web gồm các trang tĩnh được lưu trữ trên Cloudflare; chúng tôi không vận hành máy chủ riêng nào và không lưu nhật ký truy cập. Để cung cấp các trang và ngăn chặn tấn công, Cloudflare xử lý thông tin kỹ thuật của mỗi lượt truy cập (như địa chỉ IP và thông tin trình duyệt, cùng cookie bảo mật khi cần) theo {cloudflarePolicy}, không nằm dưới sự kiểm soát của chúng tôi. Chúng tôi đã tắt mọi tính năng thống kê tùy chọn của Cloudflare (như Web Analytics và thông tin chuyên sâu về hiệu suất trình duyệt), và các trang của chúng tôi không chứa bất kỳ tập lệnh phân tích nào; bảng điều khiển chỉ hiển thị các số liệu tổng cộng tích hợp sẵn của nền tảng, không bao giờ hiển thị từng khách truy cập.',
  cloudflarePolicy: 'chính sách quyền riêng tư của chính họ',
  logsOtherSites:
    'Các trang web khác của chúng tôi dưới tên miền gladoffice.com (các trang mẫu, tmpl…; các trang phông chữ, font…; các trang hình ảnh, img…) và các tệp của trình chuyển đổi tài liệu đều được lưu trữ theo cùng cách đó.',
  extensionHeading: 'Tiện ích mở rộng trình duyệt và công cụ AI trên máy tính của bạn',
  extensionText:
    'Tiện ích mở rộng trình duyệt của GladOffice là tùy chọn. Tiện ích chỉ chạy trên gladoffice.com, yêu cầu một quyền duy nhất (giao tiếp với một chương trình trên máy tính của bạn), không thu thập gì và không gửi gì lên internet. Tiện ích chỉ chuyển tiếp thông điệp giữa trang GladOffice và công cụ dòng lệnh GladOffice trên máy tính của bạn, qua đó một công cụ AI do chính bạn chạy có thể đọc và chỉnh sửa các tài liệu đang mở trong trang. Không có kết nối nào được thiết lập cho đến khi bạn cho phép trên trang; trong thời gian một công cụ được kết nối, trang sẽ thông báo điều đó, và bạn có thể ngắt kết nối bất cứ lúc nào. Ứng dụng dành cho máy tính chấp nhận cùng các kết nối đó, chỉ từ máy tính của chính bạn. Việc một công cụ như vậy gửi gì tiếp đến nhà cung cấp AI của nó phụ thuộc vào công cụ đó và nhà cung cấp đó.',
  desktopHeading: 'Ứng dụng máy tính, di động và dòng lệnh',
  desktopText:
    'Các ứng dụng dành cho máy tính và di động cùng công cụ dòng lệnh không thu thập gì. Trong các ứng dụng, AI hoạt động như mô tả ở trên, ngoại trừ việc yêu cầu được gửi từ ứng dụng thay vì từ trình duyệt, và các khóa bạn chọn ghi nhớ được lưu trong vùng lưu trữ an toàn của hệ thống. Bản thân công cụ dòng lệnh không thực hiện yêu cầu mạng nào.',
  changesHeading: 'Thay đổi',
  changesText: 'Khi trang này thay đổi, chúng tôi cập nhật ngày ở cuối trang.',
  questionsHeading: 'Đề xuất và câu hỏi',
  questionsText:
    'Chúng tôi hoan nghênh các đề xuất và câu hỏi trong các mục vấn đề và thảo luận trên GitHub ({github}) hoặc qua email gửi đến {email}.',
  updated: 'Cập nhật lần cuối: {date}',
} satisfies SiteStrings
