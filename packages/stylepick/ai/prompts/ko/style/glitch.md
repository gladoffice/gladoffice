---
id: glitch
dimension: style
name: "글리치 아트"
summary: "RGB 채널 분리, 픽셀 소팅, 손상된 블록과 주사선으로 고장 난 신호를 아름답게 표현해요."
swatch: ["#0B0B12", "#F2F2F2", "#FF2E63", "#08D9D6", "#7A5CFF"]
winsBack: [cyan-neon-on-black]
finish: [matte]
tier: full
---

## 표현 방법
선명한 피사체 이미지로 시작해 일부러 손상시키세요. 빨강·초록·파랑 채널을 몇 픽셀씩 서로 어긋나게 해 가장자리에 색 테두리를 만드세요. 픽셀 소팅으로 수평 띠를 길게 번지게 하세요. 손상된 영상 파일처럼 사각형을 위치가 어긋나거나 반복되는 블록으로 대체하세요. 가는 주사선을 겹치세요. 손상 아래에서도 피사체를 반드시 알아볼 수 있어야 해요.

## 질감과 구도
손상은 띠 형태로 배치할 때 가장 효과적이에요. 심하게 왜곡된 수평 띠 몇 개와 그 사이의 차분한 영역을 만드세요. 색 테두리가 빛나도록 배경을 어둡게 하세요. 강한 형태 하나는 온전히 남겨 중심을 잡으세요. 텍스트는 왼쪽의 차분하고 왜곡되지 않은 띠에 놓으세요. 채널 테두리에는 두 가지 강조색을 쓰고 나머지는 채도를 낮춰, 손상이 무질서한 노이즈가 아니라 의도적인 표현으로 보이게 하세요.

## 포인트로 활용할 때
제목 하나나 이미지 하나의 가장자리에 쓰는 RGB 분리 효과만 가져와 한 번만 적용하세요.

## 피할 것
피사체가 사라질 때까지 모든 것을 왜곡하기, 손상 영역 안의 읽을 수 있는 텍스트, 구조 없는 무작위 노이즈, 끊임없이 깜박이는 애니메이션.

## 이미지 프롬프트 템플릿
`Digital glitch art of {subject}: RGB channel splits, horizontal pixel sorting, datamosh blocks and fine scanlines over a recognisable image, dark background, a few calm undistorted bands. No text, no logos, no people, no faces.`

## 코드 참고 사항
주요 이미지는 생성한 래스터 이미지로 표현하세요. 작은 효과는 CSS로 만들 수 있어요. 텍스트 레이어를 복제해 시안과 마젠타로 2 px씩 어긋나게 하고 `mix-blend-mode: screen`을 사용하세요. 기본값으로 깜박임 애니메이션을 절대 넣지 말고, 동작 줄이기 설정을 존중하세요. 고정폭 서체는 데이터에만 사용하고 장식에는 사용하지 마세요.
