---
id: gaussian-splat
dimension: style
summary: "Một bản quét 3D gaussian splat: chân thực như ảnh ở trung tâm, các mép tan thành những hình elip màu trong mờ, mảng lơ lửng và vệt nhòe, bên ngoài là khoảng trống."
source: {"summary":"e759b8fb","how":"37b53cf3","accent":"d82b1f85","avoid":"51ac412e","prompt":"7ed96cda"}
---

## How it works
Dựng phần giữa của chủ thể như một bản chụp gần như nhiếp ảnh, sắc nét và được chiếu sáng đúng. Về phía mép, vỡ nó thành những hình elip màu trong mờ chồng lên nhau, kéo dài ở nơi máy ảnh không bao quát tới, như những nét sáng bị quệt. Treo vài mảng lơ lửng rời rạc trong không khí phía trước và để nền sờn thành một đĩa rách mép. Ngoài vùng được quét chỉ có bóng tối, một khoảng trống đều.

## As an accent
Chỉ mượn một mép tan thành những mảnh elip trong mờ.

## Avoid
Các chấm hay điểm rời, khung dây, hình cắt gọn, khối glitch, độ sắc nét từ mép này sang mép kia.

## Image prompt template
`Bản quét gaussian splat 3D của {subject}: chân thực như ảnh và sắc nét ở trung tâm, các mép vỡ thành những splat elip màu trong mờ chồng lên nhau, vệt nhòe kéo dài phụ thuộc góc nhìn ở nơi độ phủ mỏng, các mảng lơ lửng rải rác treo trong không khí, nền mờ dần thành một đĩa rách mép, khoảng trống tối rỗng bên ngoài vùng được quét. Không chữ, không giao diện, không logo, không người, không khuôn mặt.`
