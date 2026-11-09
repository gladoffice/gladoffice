---
id: generative
dimension: style
summary: "Hàng nghìn đường nét mảnh được vạch qua một trường dòng chảy có hạt giống, mật độ của chúng dựng nên đường viền của chủ thể."
source: {"summary":"52e91c3b","how":"faf4325c","accent":"4afd1425","avoid":"f5e810f9","prompt":"45f833b2"}
---

## How it works
Vẽ bằng mã, không dùng mô hình ảnh. Xác định một trường vector mượt dựa trên nhiễu từ một hạt giống cố định, để cùng một hạt giống luôn cho cùng một bức hình, rồi vạch hàng nghìn đường mảnh hoặc hạt dọc theo nó. Mật độ và độ dài đường dựng nên hình bóng của chủ thể: thưa ở ngoài, dày ở trong. Dùng một hoặc hai loại mực trên nền trắng giấy hoặc xanh navy đậm, nét 0.5 đến 1 px với độ đục thấp. Chừa lề rộng và yên tĩnh.

## As an accent
Chỉ mượn một dải các đường chảy có hạt giống làm họa tiết nền.

## Avoid
Tính ngẫu nhiên không có hạt giống, thay đổi mỗi lần tải, nét dày, màu cầu vồng đổi liên tục, trường đều đến mức không hiện hình, ảnh bitmap giả làm các đường nét.

## Image prompt template
`Bản vẽ trường dòng chảy tạo sinh của {subject}: hàng nghìn đường mảnh được vạch qua một trường nhiễu mượt, mật độ đường tạo nên hình bóng của chủ thể, một hoặc hai màu mực trên nền trắng giấy, chỗ chồng nhau có độ đục thấp, lề rộng và yên tĩnh. Không chữ, không logo, không khuôn mặt.`
