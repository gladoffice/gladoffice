---
id: pixel-8bit
dimension: style
summary: "Điểm ảnh to nhìn thấy được, vài màu cho mỗi sprite và nền phẳng, như máy chơi game gia đình giữa thập niên 1980."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Làm việc trên lưới rất nhỏ, rộng khoảng 128 điểm ảnh, và phóng to bằng nearest-neighbour để mỗi điểm ảnh là một ô vuông cứng. Cho mỗi sprite ba màu cộng với độ trong suốt, từ bảng màu cố định khoảng 25 màu, không khử răng cưa và không chuyển sắc dither. Nền là màu phẳng hoặc các ô lát lặp đơn giản; chủ thể là hình bóng dễ đọc cao vài chục điểm ảnh. Ảnh tạo ra được thu nhỏ, lượng tử hóa và phóng to theo cùng cách.

## As an accent
Chỉ mượn một sprite to khối hoặc một hàng ô điểm ảnh vuông.

## Avoid
Điểm ảnh nhòe hoặc không đều, chuyển sắc mượt, hơn bốn màu cho mỗi sprite, trộn các cỡ điểm ảnh, chi tiết độ phân giải cao.

## Image prompt template
`Pixel art 8-bit của {subject}: độ phân giải rất thấp, điểm ảnh vuông to khối, ba màu cho mỗi sprite từ bảng màu giới hạn, không khử răng cưa, không dithering, nền màu phẳng hoặc ô lát đơn giản, hình bóng dễ đọc. Không chữ, không logo, không khuôn mặt.`
