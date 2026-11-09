---
id: continuous-line
dimension: style
summary: "Một đường liền mạch có độ đậm đều vẽ nên cả chủ thể, đôi khi phủ trên một hình màu phẳng mềm."
source: {"summary":"a572aec8","how":"31db2ce5","accent":"2f3b2dd3","avoid":"ec21caaa","prompt":"7dce1eb8"}
---

## How it works
Vẽ toàn bộ chủ thể bằng một đường liền mạch có độ đậm đều và không bao giờ nhấc bút: nó quay lại dọc các cạnh, tạo vòng ở các khớp và tự cắt chính mình khi cần. Giữ ít khúc ngoặt và để hở vài hình. Dùng nét gần đen trên nền trắng ngà, với một hoặc hai hình màu phẳng mềm phía sau, hơi lệch khớp màu. Trong SVG, dùng một path duy nhất, nét 1.5 đến 2.5 px, đầu nét bo tròn, kiểm tra bằng svgQualityGate sau khi render.

## As an accent
Chỉ mượn một đường liền mạch vẽ một vật thể duy nhất.

## Avoid
Nét đứt hoặc bắt đầu lại, độ đậm nét thay đổi, đổ bóng hoặc gạch bóng, quá nhiều vòng đến mức thành nét nguệch ngoạc.

## Image prompt template
`Tranh vẽ một nét liền về {subject}: một đường gần đen liền mạch có độ đậm đều mô tả mọi hình mà không nhấc bút, tối giản và tinh nghịch, trên nền trắng ngà trơn với một hoặc hai hình màu phẳng mềm phía sau. Không chữ, không logo, không khuôn mặt.`
