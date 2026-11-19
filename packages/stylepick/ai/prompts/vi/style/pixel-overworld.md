---
id: pixel-overworld
dimension: style
summary: "Bản đồ ô ghép nhìn từ trên xuống bằng pixel vuông sắc nét: cỏ, đường mòn, bờ nước, những nhà nhỏ mái ngói đỏ, cây và hàng rào, các nhân vật nhỏ trên lưới và hộp thoại ở cạnh dưới."
source: {"summary":"d3d1f81a","how":"f052d491","accent":"fdd4baf4","avoid":"d670d6be","prompt":"cdbd9ae7"}
---

## How it works
Dựng bản đồ bằng ô ghép 16 pixel theo phép chiếu trực giao từ trên xuống: nhìn thẳng xuống mặt đất nhưng vẫn thấy mặt trước của tường, cây, hàng rào và người. Đặt cỏ, đường cát, bờ nước, nhà mái ngói đỏ, cây, hàng rào và biển chỉ đường khớp lưới, không để hở đường nối giữa các ô. Cho cửa nhà quay xuống, hướng về người xem. Nhân vật đứng ở tâm ô, rộng khoảng một ô và cao một ô rưỡi. Dùng tối đa mười sáu màu, mỗi vật liệu có một hoặc hai sắc độ, nét viền đậm nhưng không đen tuyền.

## As an accent
Chỉ lấy khung hộp thoại 9 lát cắt, hoặc một dải ô cỏ và đường mòn.

## Avoid
Tránh góc nhìn 45° và ô hình thoi của phối cảnh trục đo đều; phông vẽ ngang của Game phiêu lưu VGA; bốn sắc xanh cùng dáng màn LCD của Pixel game cầm tay bốn sắc độ. Không lấy nhân vật, quái vật, bản đồ hay trình đơn của game nổi tiếng; tránh pixel nhòe hoặc không đều, quá mười sáu màu, các ô ghép lệch nhau và cửa nhà quay lên trên hoặc sang bên.

## Image prompt template
`Bản đồ game nhập vai pixel nhìn từ trên xuống thể hiện {subject}: góc nhìn trực giao trên lưới ô 16 pixel; mặt đất nhìn thẳng từ trên cao, tường và cây lộ mặt trước; cỏ, đường cát, bờ nước, nhà nhỏ mái ngói đỏ có cửa quay xuống, cây và hàng rào; tối đa 16 màu, pixel vuông sắc nét không khử răng cưa, các ô ghép sát mép, ánh sáng từ trên trái, một hộp thoại trống có khung chạy dọc mép dưới. Không chữ, không thành phần giao diện nào khác, không logo, khuôn mặt hay nhân vật có bản quyền.`
