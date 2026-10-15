---
id: paper-layers
dimension: style
name: "겹겹이 쌓은 종이 오리기"
summary: "색 카드지 다섯~일곱 장의 또렷한 가장자리와 층 사이의 부드러운 그림자가 특징이에요."
swatch: ["#F6EFE6", "#2D4B5A", "#E07A5F", "#81B29A", "#F2CC8F"]
winsBack: []
finish: [matte]
tier: full
---

## 표현 방법
날카로운 칼로 자른 색 카드지 다섯~일곱 장을 약간씩 띄워 쌓아 그림을 만드세요. 각 층은 단색으로 하고, 앞 종이가 뒤 종이에 드리우는 부드러운 그림자로 깊이를 표현하세요. 형태는 가위로 오릴 수 있는 매끄러운 곡선과 깔끔한 끝으로 단순화하고 미세한 질감은 넣지 마세요.

## 질감과 구성
카드지에 옅은 섬유 질감과 살짝 들린 가장자리를 표현하세요. 정면에서 고르게 비추되 위쪽에서도 조금 비춰 그림자가 아래와 한쪽으로 떨어지게 하세요. 뒤는 밝게, 앞은 어둡게 층을 배열하고 야경에서는 반대로 하세요. 가장 뒤쪽 층의 왼편은 글자를 위해 비워 두세요.

## 포인트로 활용할 때
부드러운 그림자가 있는 물결 모양 종이 가장자리 하나만 섹션 구분선으로 활용하세요.

## 피할 요소
광택 소재, 3D 렌더처럼 매끈한 표면, 윤곽선, 한 층 안의 그라데이션, 칼로 자를 수 없는 미세한 디테일.

## 이미지 생성 프롬프트 템플릿
`Layered paper-cut art of {subject} made of five to seven sheets of coloured card stock with crisp cut edges, soft realistic shadows between layers creating depth, photographed straight on with even light. No text, no logos, no people, no faces.`

## 코드 구현 참고
메인 이미지에는 생성한 래스터 이미지를 사용하세요. 단순한 층형 구분선은 SVG나 CSS 도형에 `filter: drop-shadow(0 4px 6px rgb(0 0 0 / 0.15))`를 적용하고 팔레트 색으로 세~다섯 층을 만들어 렌더링 후 확인하세요. 둥근 휴머니스트 서체가 잘 어울려요.
