---
id: xerox-zine
dimension: style
name: "복사 진"
summary: "강한 대비의 토너, 반점, 오려 붙인 가장자리로 복사기에서 빠르고 저렴하게 만든 느낌을 내요."
swatch: ["#F2F2EE", "#0A0A0A", "#8C8C8C", "#D7262E"]
winsBack: [pure-black]
finish: [matte]
tier: full
---

## 표현 방법
모든 것이 복사된 듯하게 하세요. 값싼 흰 종이에 검은 토너를 쓰고 중간톤은 검정이나 흰색으로 뭉개세요. 이미지는 가위로 오려 붙인 듯 가장자리가 보이고 조금 비뚤어지게 하세요. 복사기 노이즈로 반점, 줄무늬, 덮개가 열렸던 곳의 부드러운 검은 가장자리를 더하세요. 서로 다른 출처의 조각을 다른 크기로 콜라주하세요.

## 질감과 구도
대비는 극단적으로, 질감은 거칠게 하세요. 조각을 살짝 기울여 겹치고 가장자리에 테이프나 풀의 그림자를 드러내세요. 한쪽은 빽빽하게 채우고 다른 쪽은 대부분 흰색으로 남겨 글을 놓되, 타자기로 치거나 붙여 넣은 듯 배치하세요. 도장 같은 빨간 형태 하나를 유일한 색으로 써도 돼요. 같은 이미지를 두 크기로 반복하거나 두 번 복사해 두 번째 사본이 더 어둡고 거칠어지게 하세요. 그 열화도 매력의 일부예요.

## 포인트로 활용할 때
반점 토너 질감 띠나 오린 종이 가장자리 하나만 차용하세요.

## 피할 것
매끈한 그라데이션, 깔끔한 벡터 형태, 풀컬러, 이미지 안의 읽을 수 있는 글, 세련된 디지털 콜라주.

## 이미지 프롬프트 템플릿
`Photocopied zine page showing {subject}: high-contrast black-and-white toner texture, speckles and streaks, cut-and-paste edges at slight angles, cheap white paper. No readable text, no logos, no people, no faces.`

## 코드 참고 사항
이미지는 래스터여야 해요. UI에는 순검정과 미색을 쓰고, 오린 블록을 `transform: rotate(-1deg)`로 회전시키며 토너 반점 비트맵을 겹치세요. 타자기 서체나 폭이 좁은 그로테스크체가 어울려요. 빨강 강조색은 최대 하나만 쓰세요.
