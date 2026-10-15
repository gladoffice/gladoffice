---
id: continuous-line
dimension: style
name: "한 줄 드로잉"
summary: "굵기가 일정한 끊기지 않는 선 하나로 대상 전체를 그리고, 때로는 뒤에 부드러운 단색 형태를 놓아요."
swatch: ["#FAF8F3", "#1A1A1A", "#E8B4A0", "#9DB7C9"]
winsBack: ["svg-illustration"]
finish: [matte]
tier: short
---

## 표현 방법
펜을 떼지 않고 굵기가 일정한 선 하나로 대상 전체를 그리세요. 가장자리를 따라 되돌아가고, 연결부에서 고리를 만들고, 필요하면 선을 교차하세요. 꺾임을 적게 하고 일부 형태는 열린 채로 두세요. 미색 바탕에 검정에 가까운 선을 쓰고, 뒤에는 살짝 어긋난 부드러운 단색 형태 한두 개를 놓으세요. SVG에서는 단일 패스, 1.5~2.5px 선 두께, 둥근 선 끝을 사용하고 렌더링 후 svgQualityGate로 확인하세요.

## 포인트로 사용할 때
물체 하나를 그리는 끊기지 않는 선 하나만 가져오세요.

## 피해야 할 것
끊거나 다시 시작한 선, 변하는 선 두께, 음영이나 해칭, 낙서가 될 만큼 많은 고리.

## 이미지 프롬프트 템플릿
`Single continuous-line drawing of {subject}: one unbroken near-black line of even weight describes every shape without lifting the pen, minimal and playful, on a plain off-white ground with one or two soft flat color shapes behind. No text, no logos, no faces.`
