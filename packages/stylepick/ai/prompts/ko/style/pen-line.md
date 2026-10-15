---
id: pen-line
dimension: style
name: "펜 선화와 담채"
summary: "자신 있는 잉크 선과 교차 해칭 음영 위에 두 가지 색의 옅은 담채를 더해요."
swatch: ["#FAF7F0", "#1F1F1F", "#5E7FA3", "#D49A6A", "#9AA79C"]
winsBack: [svg-illustration]
finish: [matte]
tier: full
---

## 표현 방법
먼저 가는 펜으로 모든 것을 그리세요. 확신 있는 윤곽선을 잡은 뒤 평행 해칭과 교차 해칭으로 음영을 넣으세요. 선 굵기를 조금씩 바꾸고 가끔 끝에 닿기 전에 멈춰 손그림임을 드러내세요. 이후 두 가지 색으로 자유로운 담채를 더하되 모든 형태를 채우지 않아도 되고 선 밖으로 조금 넘어가도 되게 하세요.

## 질감과 구성
선이 주된 역할을 하고 담채는 색과 빛만 암시하게 하세요. 가장 밝은 부분은 흰 종이를 남기세요. 배경은 대상보다 옅고 성기게 그려 선 밀도로 깊이를 표현하세요. 왼쪽의 빈 종이에는 글자를 놓을 수 있어요. 이가 나간 테두리나 헐거운 돌처럼 관찰한 작은 디테일로 상상이 아닌 실제를 보고 그린 느낌을 주세요.

## 포인트로 활용할 때
손으로 그린 해칭 선 몇 개를 구분선으로 쓰거나 작은 삽화 하나만 활용하세요.

## 피할 요소
완벽하게 일정한 기계적 선, 모든 가장자리까지 꽉 채운 단색, 굵은 만화 윤곽선, 흔들림을 모두 없앤 디지털 선 보정.

## 이미지 생성 프롬프트 템플릿
`Fine-liner ink drawing of {subject} with confident lines and crosshatching for shadow, finished with a light two-colour watercolour wash, precise but clearly hand-drawn, white paper. No text, no logos, no people, no faces.`

## 코드 구현 참고
주요 삽화에는 생성한 래스터 이미지를 사용하세요. 작은 선화는 단순하게 유지하면 SVG로 만들 수 있어요. 선 굵기 하나, 둥근 끝, 잉크색만 사용하고 패스는 40개 미만으로 하며 렌더링 후 SVG 품질 기준을 확인하세요. 따뜻한 흰 바탕에 글자는 거의 검은 잉크색을 쓰세요.
