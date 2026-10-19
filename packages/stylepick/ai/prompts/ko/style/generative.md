---
id: generative
dimension: style
name: "생성형 흐름장"
summary: "시드가 있는 흐름장을 따라 수천 개의 가는 선을 그리고 그 밀도로 주제의 윤곽을 만들어요."
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
---

## 표현 방법
이미지 모델이 아니라 코드로 그리세요. 고정 시드의 부드러운 노이즈 기반 벡터장을 정의해 같은 시드는 항상 같은 그림을 만들게 하고, 그 흐름을 따라 수천 개의 가는 선이나 입자를 그리세요. 선의 밀도와 길이로 주제의 실루엣을 만드세요. 바깥은 성기게, 안쪽은 촘촘하게 하세요. 종이 흰색이나 짙은 남색 위에 잉크 1~2색을 쓰고 선은 0.5~1 px 두께와 낮은 불투명도로 하세요. 넓고 차분한 여백을 남기세요.

## 포인트로 활용할 때
시드가 있는 흐르는 선의 띠만 배경 질감으로 가져오세요.

## 피할 것
로드할 때마다 달라지는 시드 없는 무작위성, 굵은 선, 무지개색 순환, 너무 균일해 형태가 나타나지 않는 장, 선을 흉내 낸 비트맵은 피하세요.

## 이미지 프롬프트 템플릿
`Generative flow-field drawing of {subject}: thousands of thin lines traced through a smooth noise field, line density forming the subject's silhouette, one or two ink colours on paper white, low-opacity overlaps, wide quiet margin. No text, no logos, no faces.`
