---
id: voronoi-cells
dimension: style
summary: "Chủ thể bị chia thành các ô lồi không đều, nhỏ dọc các cạnh và lớn ở vùng lặng, mỗi ô một màu phẳng."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Rải các điểm sinh trên hình, dày dọc các cạnh và chi tiết của chủ thể, thưa ở vùng trống, và gán cho mỗi điểm vùng mặt phẳng gần nó nhất. Tô mỗi ô bằng một màu phẳng lấy mẫu từ chủ thể tại đó, ngăn cách bằng những khe nhạt mảnh. Vài trăm ô là đủ: chủ thể hiện ra khi nheo mắt, trong khi mỗi ô vẫn là một đa giác lồi gọn gàng.

## As an accent
Chỉ mượn một trường các ô Voronoi lớn, nhạt làm nền.

## Avoid
Lục giác hay tam giác đều, kích thước ô bằng nhau khắp nơi, chuyển sắc trong ô, kết cấu bùn nứt.

## Image prompt template
`{subject} được dựng thành tranh khảm Voronoi: hình ảnh chia thành các ô đa giác lồi không đều quanh những điểm sinh rải rác, ô nhỏ hơn dọc các cạnh và chi tiết, ô lớn hơn ở vùng phẳng, mỗi ô tô một màu phẳng, khe nhạt mảnh giữa các ô. Không chữ, không logo, không khuôn mặt.`
