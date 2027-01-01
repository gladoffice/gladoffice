// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Mở {brand}',
  navAbout: 'Giới thiệu',
  navPrivacy: 'Quyền riêng tư',
  navLicenses: 'Giấy phép',
  navStyles: 'Phong cách',
  navHelp: 'Trợ giúp',
  navDocs: 'Tài liệu dành cho nhà phát triển',
  opensInNewTab: 'mở trong thẻ mới',

  // Not found (404.html)
  notFoundTitle: 'Không tìm thấy trang',
  notFoundText:
    'Không có nội dung nào tại địa chỉ này. Liên kết có thể đã lỗi thời hoặc bị nhập sai.',

  // About
  aboutTitle: 'Giới thiệu về {brand}',
  aboutDescription:
    'Ứng dụng này là gì và làm được gì, phiên bản nào đang trực tuyến, mã nguồn và giấy phép ở đâu, và cách liên hệ với chúng tôi.',
  aboutIntro:
    '{brand} là bộ ứng dụng văn phòng miễn phí, mã nguồn mở dành cho trình duyệt và máy tính.',
  aboutApps:
    'Bộ ứng dụng hỗ trợ tài liệu, bảng tính, bản trình bày, PDF, thiết kế, bản phác thảo trang web và ứng dụng, video, hình ảnh, bản vẽ vectơ, nhạc, âm thanh, mã và văn bản.',
  aboutNoAccount: 'Không cần tài khoản và không theo dõi.',
  aboutOffline: 'Hoạt động ngoại tuyến.',
  aboutLocal: 'Các tệp của bạn vẫn ở trên thiết bị của bạn.',
  aboutFormats: 'Mở và lưu các tệp Word, Excel, PowerPoint và PDF.',
  aboutAi:
    'Bạn có thể dùng AI với nhà cung cấp do mình chọn. Tính năng nhận dạng văn bản, xóa nền, xóa vật thể và chuyển văn bản thành giọng nói chạy trên thiết bị của bạn.',
  versionHeading: 'Phiên bản',
  version: 'Phiên bản {version}',
  licensesPointer: 'Mã nguồn, giấy phép và quyền được cấp: {licenses}.',
  footerLicence: 'Văn bản {text} · Hình ảnh {pictures} · Mã {code}',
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
    'GladOffice là phần mềm mã nguồn mở được cấp phép theo Apache License 2.0 ({license}). Mã nguồn có tại {github}. Các thành phần của bên thứ ba vẫn giữ giấy phép riêng.',
  ownershipHeading: 'Tệp của bạn thuộc về bạn',
  ownershipText:
    'Các tài liệu và tác phẩm khác do bạn tạo thuộc về bạn. Chúng tôi không tuyên bố nắm giữ bất kỳ quyền nào đối với chúng.',
  permissionHeading: 'Quyền bổ sung cho tác phẩm của bạn',
  permissionText:
    'Ngoài ra, các tài liệu, trang chiếu, trang web, video, âm nhạc và tác phẩm khác mà bạn tạo bằng các mẫu, hình ảnh, biểu tượng, âm nhạc và âm thanh của GladOffice có thể được sử dụng cho bất kỳ mục đích nào, kể cả mục đích thương mại, mà không cần ghi công hay kèm theo bất kỳ thông báo giấy phép nào.',
  permissionScope:
    'Quyền được cấp này áp dụng cho các tác phẩm của bạn. Phông chữ và các thành phần của bên thứ ba vẫn giữ giấy phép riêng.',
  templatesHeading: 'Mẫu',
  templatesText:
    'Các mẫu của GladOffice được những người đóng góp cho ứng dụng tạo ra với sự hỗ trợ của AI.',
  websiteTextHeading: 'Văn bản trên trang web và câu lệnh',
  websiteText:
    'Phần văn bản chỉ xuất hiện trên các trang web của GladOffice, gồm phần mô tả phong cách trên trang Phong cách và các bài viết trên trang Trợ giúp, được cấp phép theo {ccBySa}. Phần văn bản cũng được phân phối trong ứng dụng hoặc công cụ dòng lệnh, chẳng hạn như các hướng dẫn về AI và nội dung trợ giúp trong ứng dụng, dùng giấy phép Apache 2.0 như mã nguồn.',
  promptsText:
    'Các câu lệnh bạn có thể sao chép từ trang Phong cách và ứng dụng được đưa vào phạm vi công cộng theo {cc0}.',
  promptsCheck:
    'Hãy kiểm tra nội dung do AI tạo từ câu lệnh trước khi sử dụng, bao gồm việc xem nội dung đó có xâm phạm quyền của người khác hay không.',
  picturesHeading: 'Hình ảnh',
  picturesText:
    'Hình ảnh của GladOffice được những người đóng góp cho ứng dụng tạo ra với sự hỗ trợ của AI và được đưa vào phạm vi công cộng theo CC0 1.0 Universal.',
  illustrationsText:
    'Một số nhân vật trong thư viện tài nguyên SVG là hình vẽ từ bốn bộ sưu tập được đưa vào phạm vi công cộng theo CC0 1.0. Đó là Humaaans và Open Peeps của Pablo Stanley, cùng với Toon Characters 1 và Shape Characters của Kenney. Xin cảm ơn các tác giả. Để sử dụng trong GladOffice, các hình vẽ được cắt lại thành từng bộ phận riêng và gắn khung xương để tạo hoạt ảnh. Các nhân vật Open Peeps được tô màu bằng bảng màu chính thức của bộ sưu tập này. Nguồn của từng hình vẽ được ghi trong {assets}.',
  iconsHeading: 'Biểu tượng',
  iconLibrariesText:
    'Các biểu tượng được lấy từ các thư viện biểu tượng của bên thứ ba: Phosphor Icons, Octicons và Fluent UI System Icons theo giấy phép MIT, và Lucide theo giấy phép ISC. Toàn văn giấy phép của các thư viện này có trong {notices}.',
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
    'Âm thanh được tạo trong trình duyệt của bạn bằng bộ tổng hợp âm thanh của GladOffice (mã được cấp phép theo Apache-2.0). Âm thanh nhạc cụ được lưu dưới dạng tệp tham số của bộ tổng hợp, thuộc phần mềm được cấp phép theo Apache-2.0. Các tham số này được hiệu chỉnh dựa trên các bản ghi âm được cấp phép theo CC0 hoặc thuộc phạm vi công cộng. Các bản ghi âm đó không được phân phối kèm. Nguồn được ghi trong {notice} và {assets}.',
  musicEffects:
    'Bộ tổng hợp âm thanh tạo hiệu ứng âm thanh từ các tham số tổng hợp được định nghĩa trong mã (Apache-2.0). Một số tham số được xác định bằng cách phân tích các bản ghi âm tham chiếu không được phân phối kèm. Xem mục “Sound effects analysed from recordings” trong {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract và QuickJS (cho PDF; Tesseract cũng nhận dạng văn bản trong ảnh);',
  builtOnCode: 'CodeMirror, marked, KaTeX và Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow và tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz và Mediabunny (bố cục, phông chữ và video).',
  builtOn3d: 'three.js (mô hình và cảnh 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (xóa nền ảnh) và MI-GAN (xóa vật thể và khuyết điểm; mô hình được huấn luyện trên bộ dữ liệu Places2 do các tác giả cung cấp cho nghiên cứu học thuật và giáo dục);',
  builtOnUpscale:
    'Real-ESRGAN (dùng để phóng to hình ảnh; các tác giả đã huấn luyện mô hình trên hai bộ ảnh DF2K và OST. DIV2K, một phần của DF2K, “chỉ được cung cấp cho mục đích nghiên cứu học thuật”);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba và pypinyin (chuyển văn bản thành giọng nói ngoại tuyến; dữ liệu huấn luyện cho các giọng tiếng Trung của Kokoro được cấp phép từ LongMaoData).',
  builtOnSpeechToText:
    'Whisper, Silero VAD và OpenCC (chuyển giọng nói thành văn bản ngoại tuyến);',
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
    'Không gửi cookie hay dữ liệu tương tự tới máy chủ. GladOffice chỉ giữ dữ liệu trong trình duyệt để ứng dụng hoạt động: các cài đặt như ngôn ngữ, giao diện và tên bạn dùng để nhận xét, danh sách tệp gần đây và bản sao khôi phục. Dữ liệu này luôn nằm trong trình duyệt, không được đồng bộ giữa các thiết bị và sẽ bị xóa khi bạn xóa dữ liệu duyệt web của trang này. Trong Cài đặt, bạn có thể xuất cài đặt ra tệp, tùy chọn kèm theo các tài liệu đã lưu trong trình duyệt, rồi nhập lại. Tệp vẫn ở nơi bạn lưu và khóa của nhà cung cấp AI không bao giờ được xuất. Trang web là trang tĩnh; ứng dụng chạy cục bộ trong trình duyệt của bạn.',
  noneFonts:
    'Không có phông chữ bên ngoài. Tất cả phông chữ được lưu trữ trên tên miền của chính chúng tôi; chúng tôi không sử dụng Google Fonts hay bất kỳ dịch vụ phông chữ nào khác.',
  noneResources:
    'Không có tài nguyên bên ngoài. Các mẫu và tệp khác được lưu trữ trên tên miền của chính chúng tôi; chúng tôi không dùng hotlink hay nhúng nội dung từ các trang web khác.',
  documentsHeading: 'Tài liệu của bạn',
  documentsText:
    'Tài liệu bạn mở, tạo và chỉnh sửa không bao giờ rời khỏi thiết bị. Ngoài nội dung gửi tới nhà cung cấp AI (bên dưới), có ba ngoại lệ, và cả ba đều do bạn chủ động. Khi một trang web khác gửi tệp tới GladOffice và bạn đồng ý mở, thao tác lưu sẽ gửi tệp đã chỉnh sửa trở lại trang web đó. Tính năng Điều khiển từ xa bằng điện thoại của ứng dụng máy tính gửi các trang chiếu và ghi chú thuyết trình của bạn tới điện thoại qua mạng cục bộ, không mã hóa. Khi bạn xuất bản một trang web, các tệp của trang được gửi tới dịch vụ bạn đã chọn (bên dưới).Danh sách tệp gần đây và các bản sao khôi phục dùng để bảo vệ công việc chưa lưu nằm trong bộ nhớ của trình duyệt (IndexedDB). Bộ nhớ đệm ngoại tuyến chỉ chứa ứng dụng và các tệp ứng dụng tải xuống từ các trang của chúng tôi (mẫu, ảnh, nhạc, phông chữ, cùng bộ chuyển đổi, dữ liệu nhận dạng văn bản, mô hình AI và giọng nói sau khi bạn dùng đến chúng), không bao giờ chứa tài liệu của bạn.',
  aiHeading: 'AI',
  aiText:
    'AI mặc định tắt. Sau khi bạn cấu hình nhà cung cấp AI của mình, nội dung chỉ được gửi thẳng từ trình duyệt tới nhà cung cấp đó khi bạn nhấn Gửi hoặc bắt đầu một lệnh AI, chẳng hạn Dịch tài liệu, Kiểm tra chính tả hoặc Tạo ảnh. Kiểm tra kết nối và Dùng các cài đặt này gửi một phép thử ngắn. Dữ liệu không qua máy chủ của chúng tôi, còn khóa luôn nằm trên thiết bị của bạn. Tính năng nhận dạng văn bản, nhận dạng giọng nói, xóa nền, xóa vật thể bằng AI, Phóng to và cải thiện ảnh thông minh, Khử nhiễu thông minh và chuyển văn bản thành giọng nói không cần nhà cung cấp: chúng chạy trên thiết bị của bạn, với mô hình và dữ liệu được tải từ trang của chúng tôi trong lần dùng đầu tiên, và nội dung được xử lý không rời khỏi thiết bị.',
  externalHeading: 'Nội dung bên ngoài trong tài liệu',
  externalText:
    'GladOffice không tải ảnh mà tài liệu liên kết từ các trang khác. Ứng dụng hiển thị một khung giữ chỗ hoặc liên kết, nên khi mở tài liệu, ứng dụng không kết nối tới trang nào khác. Nội dung bạn tự nhúng trong Design, Website & App và Slides, ví dụ video hoặc bản đồ, chỉ được tải từ trang nguồn khi bạn bấm Xem trước. Trang web đã xuất sẽ tải nội dung này như thường lệ. Khi bạn ký tài liệu có dấu thời gian, chỉ dấu vân tay của chữ ký được gửi đến máy chủ cấp dấu thời gian do bạn chỉ định.',
  publishHeading: 'Xuất bản trang web',
  publishText:
    'Khi bạn nhấn Xuất bản, GladOffice gửi các tệp của trang web và token truy cập hoặc thông tin đăng nhập của bạn thẳng từ thiết bị của bạn tới dịch vụ bạn đã chọn, Cloudflare hoặc GitHub, và không gửi cho ai khác. Khi bạn nhấn Đăng nhập, hoặc mở hay lưu các bài viết của một trang web đã xuất bản, GladOffice cũng trao đổi trực tiếp với dịch vụ đó. Ngoài ra, không có gì được gửi đi trước khi bạn nhấn Xuất bản. Ai cũng mở được trang đã xuất bản, và mọi người đều xem được các tệp của một kho lưu trữ công khai.',
  publishToken:
    'Token hay thông tin đăng nhập không bao giờ nằm trong tài liệu hay bản sao lưu cài đặt. Trong ứng dụng máy tính, chúng được giữ trong chuỗi khóa của hệ thống hoặc, khi không có chuỗi khóa, chỉ đến khi bạn đóng ứng dụng; dòng lệnh lưu thông tin đăng nhập của nó trong một tệp chỉ bạn đọc được. Trong ứng dụng web, vốn chỉ xuất bản lên GitHub, token được giữ trong bộ nhớ đến khi bạn đóng hoặc tải lại trang hoặc, nếu bạn chọn ghi nhớ, được lưu không mã hóa trong trình duyệt này đến khi bạn xóa dữ liệu của trang. “Quên token” hoặc “Đăng xuất” xóa chúng bất cứ lúc nào.',
  publishKept:
    'Tài liệu ghi nhớ trang web nằm ở đâu: với Cloudflare là tài khoản, tên và địa chỉ, với GitHub là kho lưu trữ, nhánh và thư mục. Kho lưu trữ cũng chứa ID nội bộ của tài liệu và danh sách các tệp của trang web.',
  logsHeading: 'Nhật ký máy chủ',
  logsText:
    'Trang web gồm các trang tĩnh được lưu trữ trên Cloudflare; chúng tôi không vận hành máy chủ riêng nào và không lưu nhật ký truy cập. Để cung cấp các trang và ngăn chặn tấn công, Cloudflare xử lý thông tin kỹ thuật của mỗi lượt truy cập (như địa chỉ IP và thông tin trình duyệt, cùng cookie bảo mật khi cần) theo {cloudflarePolicy}, không nằm dưới sự kiểm soát của chúng tôi. Chúng tôi đã tắt mọi tính năng thống kê tùy chọn của Cloudflare (như Web Analytics và thông tin chuyên sâu về hiệu suất trình duyệt), và các trang của chúng tôi không chứa bất kỳ tập lệnh phân tích nào; bảng điều khiển chỉ hiển thị các số liệu tổng cộng tích hợp sẵn của nền tảng, không bao giờ hiển thị từng khách truy cập.',
  cloudflarePolicy: 'chính sách quyền riêng tư của chính họ',
  logsOtherSites:
    'Các trang khác của chúng tôi dưới tên miền gladoffice.com (trang mẫu, tmpl…; trang phông chữ, font…; trang hình ảnh, img…; ảnh trên trang phong cách, thumb… và preview…; kho gói của ứng dụng máy tính, apt…) và các tệp của bộ chuyển đổi tài liệu đều được lưu trữ theo cùng cách.',
  extensionHeading: 'Tiện ích mở rộng trình duyệt và công cụ AI trên máy tính của bạn',
  extensionText:
    'Tiện ích mở rộng trình duyệt của GladOffice là tùy chọn. Tiện ích chỉ chạy trên gladoffice.com, yêu cầu hai quyền (giao tiếp với một chương trình trên máy tính của bạn và lưu cài đặt riêng của tiện ích), không thu thập gì và không gửi gì lên internet. Tiện ích chỉ chuyển tiếp thông điệp giữa trang GladOffice và công cụ dòng lệnh GladOffice trên máy tính của bạn. Qua công cụ dòng lệnh này, công cụ AI do chính bạn chạy có thể đọc và chỉnh sửa các tài liệu đang mở trên trang. Không có kết nối nào được thiết lập cho đến khi bạn cho phép trên trang; khi một công cụ đang kết nối, trang sẽ thông báo và bạn có thể ngắt kết nối bất cứ lúc nào. Ứng dụng dành cho máy tính chấp nhận cùng loại kết nối, nhưng chỉ từ máy tính của chính bạn. Việc công cụ đó gửi thông tin gì tiếp đến nhà cung cấp AI của nó phụ thuộc vào công cụ và nhà cung cấp đó.',
  extensionSees:
    'Sau khi bạn đã cho phép một công cụ như vậy, công cụ đó đọc mà không hỏi lại bạn. Trong đó có hai danh sách. Các thẻ đang mở trong GladOffice: tên và loại của từng thẻ, có thay đổi chưa lưu hay không, các định dạng có thể lưu, và nội dung đang phát. Tệp gần đây: tên, loại, kích thước và ngày thay đổi gần nhất của từng tệp, bạn có gắn dấu sao hay không, và tệp có đang mở hay không. Các danh sách không chứa bất kỳ nội dung nào bên trong tệp.',
  extensionOpenCheck:
    'Một chương trình trên máy tính của bạn nêu tệp bằng đường dẫn đầy đủ có thể biết, mà không cần hỏi bạn, tệp đó có đang mở trong GladOffice và có thay đổi chưa lưu hay không. Nhờ vậy chương trình không ghi đè lên công việc của bạn.',
  extensionLimitedUse:
    'Việc GladOffice Bridge sử dụng thông tin tuân thủ Chính sách về dữ liệu người dùng của Chrome Web Store, bao gồm cả các yêu cầu về việc sử dụng hạn chế (Limited Use).',
  desktopHeading: 'Ứng dụng máy tính, di động và dòng lệnh',
  desktopText:
    'Ứng dụng máy tính, ứng dụng di động và công cụ dòng lệnh không thu thập dữ liệu. Trong các ứng dụng, AI hoạt động như mô tả ở trên, nhưng yêu cầu được gửi từ ứng dụng thay vì trình duyệt; các khóa bạn chọn ghi nhớ được giữ trong kho lưu trữ bảo mật của hệ thống. Khoảng một lần mỗi ngày, ứng dụng máy tính kiểm tra bản mới trên GitHub, nơi các bản phát hành được đăng, và không gửi thông tin nhận dạng nào ngoài số phiên bản. Trong Cập nhật và lưu trữ, bạn có thể chọn nhận thông báo trước hoặc không kiểm tra bản cập nhật. Công cụ dòng lệnh chỉ tải xuống những ảnh mà bạn cung cấp địa chỉ, cùng các mẫu, nhạc, ảnh và tệp nhận dạng văn bản từ các trang của chính chúng tôi khi một lệnh cần đến; lệnh verify-site của công cụ còn đọc trang mà bạn chỉ định và danh sách bản phát hành trên GitHub. Các lệnh publish và content của công cụ kết nối tới Cloudflare hoặc GitHub bằng token truy cập của bạn khi bạn chạy chúng, để xuất bản trang web hoặc để đọc và lưu các bài viết của trang.',
  changesHeading: 'Thay đổi',
  changesText: 'Khi trang này thay đổi, chúng tôi cập nhật ngày ở cuối trang.',
  questionsHeading: 'Đề xuất và câu hỏi',
  questionsText:
    'Chúng tôi hoan nghênh các đề xuất và câu hỏi trong các mục vấn đề và thảo luận trên GitHub ({github}) hoặc qua email gửi đến {email}.',
  updated: 'Cập nhật lần cuối: {date}',
} satisfies SiteStrings
