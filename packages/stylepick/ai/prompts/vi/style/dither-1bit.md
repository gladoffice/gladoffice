---
id: dither-1bit
dimension: style
summary: "Chỉ có điểm ảnh đen và trắng, mỗi sắc xám được dựng từ các mẫu có trật tự hoặc hạt khuếch tán sai số."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Giảm ảnh xuống đen trắng ở độ phân giải thấp, rộng khoảng 512 pixel, rồi phóng to mà không làm mịn. Dựng mọi tông trung gian từ các mẫu điểm ảnh: lưới đan chéo có trật tự cho vùng mịn như bầu trời, hạt khuếch tán sai số cho bề mặt hữu cơ. Giữ ít nhất năm bậc tông đọc được giữa đen đặc và trắng, và chiếu sáng chủ thể với độ tương phản mạnh để đường viền còn rõ.

## As an accent
Chỉ mượn một dải xám dithering làm chất liệu bề mặt.

## Avoid
Điểm ảnh xám hoặc cạnh được làm mịn, phóng to bị nhòe, sắc màu pha, các mẫu mịn đến mức trông như xám phẳng.

## Image prompt template
`{subject} dưới dạng ảnh dithering 1 bit: chỉ có điểm ảnh đen và trắng, tông trung gian dựng từ mẫu đan chéo Bayer có trật tự và hạt khuếch tán sai số, điểm ảnh vuông sắc nét không khử răng cưa, độ phân giải thấp, tương phản mạnh. Không chữ, không logo, không khuôn mặt.`
