---
id: blueprint
dimension: style
name: "청사진"
summary: "짙은 파란 종이 위의 가는 흰색 제도선으로, 보조선과 정투영의 정밀함을 담아요."
swatch: ["#123A73", "#F2F6FC", "#7FA4D9", "#0B2550"]
winsBack: [decorative-dots]
finish: [matte]
tier: full
---

## 표현 방법
주제를 기술 도면으로 그리세요. 짙은 파란 종이에 가늘고 고른 흰 선을 쓰고 정면도, 측면도, 평면도와 간단한 축측 투상도를 배치하세요. 보조선, 중심선, 화살표가 있는 치수선도 그림의 일부로 넣으세요. 곡선은 컴퍼스로 그린 듯 정확하게 만드세요. 음영은 넣지 말고 뷰의 겹침과 선의 위계로 깊이를 표현하세요.

## 질감과 구성
선 굵기는 두세 가지를 쓰세요. 윤곽은 굵게, 세부는 중간, 보조선은 아주 가늘게 하세요. 도면 아래에 희미한 격자를 둘 수 있어요. 종이에는 약한 얼룩과 접힌 자국을 넣어도 돼요. 주제의 여러 뷰를 오른쪽에 공통 축으로 정렬하고 왼쪽은 글을 위한 빈 공간으로 남기세요.

## 포인트로 활용할 때
치수선 몇 개나 한 구역 뒤의 희미한 격자만 가져오세요.

## 피할 것
그림 안의 읽을 수 있는 글자나 숫자, 음영, 흰색과 파랑 이외의 색, 엉성한 손그림 선, 도면 없는 장식 격자는 피하세요.

## 이미지 프롬프트 템플릿
`Technical blueprint of {subject}: thin white line drawing on deep blue paper, construction lines, orthographic and axonometric views, dimension lines without numbers, precise and clean. No text, no letters, no numbers, no logos, no people, no faces.`

## 구현 참고 사항
이 스타일은 SVG에 잘 맞아요. 두세 가지 고정 굵기의 흰색 선을 쓰고 채우기 없이 격자에 맞추세요. 각 도면은 패스 60개 미만으로 유지하고 렌더링 후 확인하세요. 짙은 파랑을 바탕으로, 미색을 글자색으로 쓰고 고정폭 글꼴은 치수와 데이터에만 쓰세요.
