---
id: ink-wash
dimension: style
name: "중국 수묵화"
summary: "먹의 농담과 넓은 종이 여백으로 분위기를 만드는 표현. 적은 획에 풍부한 의미를 담아요."
swatch: ["#F4F1EA", "#2B2B2B", "#8C8C8C", "#C8C3B8"]
winsBack: []
finish: [matte]
tier: full
---

## 표현 방법
짙고 옅은 먹, 마른 먹과 젖은 먹으로 모든 것을 표현하고 검정부터 연한 회색까지 적어도 네 단계의 뚜렷한 농담을 두세요. 몇 번의 정확한 붓질로 주제를 묘사하고 나머지는 빈 종이와 안개에 맡기세요. 그림의 절반 이상을 칠하지 않고 남기세요. 빈 종이 자체가 하늘, 물, 안개이므로 절대 색으로 채우지 마세요.

## 질감과 구도
선지의 결과 먹이 스며들어 번지는 모습을 드러내세요. 바위, 나무껍질, 지붕선에는 마르고 끊어진 붓자국을 쓰세요. 고원법이나 평원법으로 구성해 한쪽 모서리에 전경을 고정하고 먼 경치는 거의 사라질 만큼 옅게 하세요. 글은 제발문처럼 절제해 여백에 놓되 실제 낙관이나 시는 절대 넣지 마세요.

## 포인트로 활용할 때
넉넉한 여백과 배경이나 구분선에 쓸 옅은 먹 번짐, 이 두 가지만 가져오세요.

## 피해야 할 요소
낙관과 서예, 색 면 채우기, 서양의 일점 투시 사실주의, 먹처럼 꾸민 디지털 그라데이션, 모든 요소를 같은 농도로 표현하기.

## 이미지 프롬프트 템플릿
`Chinese ink-wash painting on xuan rice paper of {subject}. Ink ranging from dense black to pale grey wash, dry-brush texture, soft mist between layers, generous empty space, few precise strokes, monochrome. No seals, no calligraphy, no text, no logos, no human faces.`

## 구현 참고 사항
선지 바탕을 쓰고 필요하면 아주 옅은 종이 결 비트맵을 더하세요. 본문은 순수한 검정 대신 짙은 먹회색으로 설정하세요. 구분선과 배경에는 CSS 그라데이션 대신 옅은 먹 번짐 래스터 이미지를 쓰세요. 삽화는 반드시 생성한 래스터 이미지여야 하며 SVG로 산수화를 그리지 마세요.
