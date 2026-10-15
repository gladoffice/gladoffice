---
id: circuit-board
dimension: style
name: "회로 기판 그래픽"
summary: "녹색 기판 위의 구리 배선으로 대상을 그리고, 직선 구간을 45도로 꺾어 둥근 패드로 마무리해요."
swatch: ["#0F5132", "#1E7A4C", "#C8A25A", "#E8E4D8", "#2B2B2B"]
winsBack: []
finish: [metallic]
tier: short
---

## 표현 방법
대상의 윤곽과 내부 선을 녹색 기판 위의 구리 배선으로 그리세요. 직선으로 뻗다가 45도나 90도로만 꺾이고, 끝에는 둥근 패드나 비아를 배치하세요. 배선 폭은 두세 가지로 제한하고 간격은 일정하게 유지하세요. 금색 접점 몇 개, 작은 직사각형 부품과 흰색 실크스크린 윤곽을 더하되 읽을 수 있는 라벨은 넣지 마세요. 바로 위에서 내려다보는 평면 구도, 고른 조명, 구리 표면의 은은한 광택을 사용하세요.

## 포인트로 사용할 때
둥근 패드로 끝나는 꺾인 배선 몇 개만 가져오세요.

## 피해야 할 것
네온처럼 빛나는 배선, 유기적으로 휘는 경로, 어지럽게 겹친 전선, 읽을 수 있는 부품 번호.

## 이미지 프롬프트 템플릿
`{subject} drawn as a printed circuit board: copper traces running in straight lines with 45-degree bends across a green solder-mask board, round vias and gold-plated pads, a few small surface-mount components, white silkscreen outlines without readable labels, flat top view, crisp macro detail. No readable text, no logos, no faces.`
