---
id: ligne-claire
dimension: style
name: "리뉴 클레르"
summary: "균일하고 깔끔한 윤곽선, 단색 면, 세밀한 배경을 쓰고 해칭과 그림자는 넣지 않아요."
swatch: ["#FBF8F1", "#1F1F1F", "#2E6DB4", "#E2B53E", "#C8473A"]
winsBack: [svg-illustration]
finish: [matte]
tier: full
---

## 구현 방법
모든 사물과 배경 요소를 같은 두께의 깔끔하고 균일한 윤곽선으로 그린 다음, 각 형태를 하나의 단색으로 채우세요. 해칭과 그라데이션은 없고 그림자도 거의 없으며, 선과 색만으로 형태를 설명하세요. 배경도 주제만큼 세심하게 그리고 건축과 풍경을 정확하게 표현하세요. 명료하면서 약간 차분한 색을 쓰세요.

## 질감과 구도
만화 한 칸처럼 차분하고 읽기 쉬운 배치로 구성하세요. 지평선은 분명하게, 원근은 자연스럽게 하고, 주제는 빛이 잘 드는 중경에 놓으세요. 모든 선의 굵기가 같아 세밀한 배경도 읽기 쉬워요. 왼쪽에는 글을 위한 단순한 하늘이나 벽 영역을 남기세요. 전체적으로 명료함과 질서가 느껴지게 하세요. 그림자가 있다면 표면색을 변형한 하나의 단색 면으로 만들고 별도 윤곽선은 두지 마세요. 명료한 여섯~일곱 색상을 페이지 전체에서 일관되게 쓰세요.

## 포인트로 활용할 때
깔끔한 선과 단색 면으로 만든 작은 삽화 하나만 가져오세요.

## 피해야 할 것
변하는 선 굵기, 해칭, 그라데이션, 어둡고 극적인 그림자, 말풍선과 글자.

## 이미지 프롬프트 템플릿
`European clear-line comic illustration of {subject}: uniform clean outlines, flat colours, no hatching, no shadows, detailed precise background, calm readable composition. No text, no speech bubbles, no logos, no people, no faces.`

## 코드 구현 참고 사항
작은 삽화는 SVG로 구현하세요. 전체에 같은 선 굵기와 단색 채우기를 쓰고 최대 60개 패스로 만들어 렌더링한 뒤 확인하세요. 큰 장면은 생성한 래스터 이미지로 만드세요. 밝은 바탕, 검정에 가까운 글자, 명료하고 평평한 버튼을 쓰세요.
