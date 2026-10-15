---
id: manga
dimension: style
name: "흑백 만화"
summary: "선명한 잉크 선, 스크린톤 점, 속도선을 만화 한 칸처럼 극적으로 구성해요."
swatch: ["#FAFAF7", "#111111", "#8A8A8A", "#C9C9C9"]
winsBack: [pure-black]
finish: [matte]
tier: full
---

## 표현 방법
굵기가 다양한 선명한 검은 잉크 선으로 그리세요. 실루엣과 가까운 사물은 굵게, 세부와 먼 곳은 가늘게 하세요. 중간 톤은 회색 물감 대신 기계적인 스크린톤 점과 망점 그라데이션으로 채우세요. 대상으로 향하는 속도선이나 집중선으로 에너지를 더하고 밤이나 그림자는 검은 면으로 채우세요. 모든 표현은 흑백으로 하세요.

## 질감과 구성
장면을 극적인 한 칸처럼 구성하세요. 낮거나 높은 시점, 강한 원근감, 핵심 사물을 바짝 자른 구도를 쓰세요. 배경은 분위기에 따라 상세하게 그리거나 톤과 선으로 줄일 수 있어요. 왼쪽에 흰색이나 균일한 톤의 빈 영역을 남겨 텍스트를 놓으세요. 조밀한 검은 영역과 탁 트인 흰 영역의 대비로 시선을 이끄세요.

## 포인트로 활용할 때
제목 하나 뒤에 스크린톤 질감이나 퍼지는 속도선만 가져오세요.

## 피할 것
말풍선, 효과음 글자, 컬러, 붓으로 칠한 부드러운 회색 음영, 얼굴과 캐릭터.

## 이미지 프롬프트 템플릿
`Black-and-white manga panel art of {subject}: crisp ink lines of varied weight, screentone dots, speed lines, solid blacks, dramatic framing and perspective, no speech bubbles. No text, no lettering, no logos, no people, no faces.`

## 코드 구현 참고 사항
이미지는 생성한 래스터 이미지여야 해요. 스크린톤 영역은 CSS radial-gradient로 흰 바탕에 검은 점 패턴을 만들 수 있어요. 순백과 순흑을 쓰고 순흑 사용도 허용해요. 굵고 폭이 좁은 제목용 서체와 만화 칸 같은 2~3px 섹션 테두리를 사용하세요.
