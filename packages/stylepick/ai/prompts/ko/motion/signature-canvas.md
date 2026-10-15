---
id: signature-canvas
dimension: motion
name: "Canvas 2D"
summary: "2D canvas의 입자, 물리, 생성형 드로잉이에요."
---

## 사용 방법
requestAnimationFrame과 시드가 있는 난수 생성기로 구동하는 2D canvas로 입자, 간단한 물리, 생성형 패턴을 만드세요. 휴대전화에서는 입자 수를 적절히 유지하고 화면 밖에서는 루프를 멈추세요. canvas 크기를 컨테이너에 맞추고 픽셀 비율은 2로 제한하세요.

## 피할 것
시드 없는 난수, 끝없는 CPU 사용, DOM 대응 텍스트 없는 canvas 텍스트.
