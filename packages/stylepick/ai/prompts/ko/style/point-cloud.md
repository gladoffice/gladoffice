---
id: point-cloud
dimension: style
name: "포인트 클라우드 스캔"
summary: "수백만 개의 스캔 점이 대상의 표면을 그려내며, 속이 비고 군데군데 누락된 형태로 어두운 허공에 떠 있어요."
swatch: ["#0B0D12", "#2D6CDF", "#3FC1A5", "#F2D541", "#E9EEF2"]
winsBack: []
finish: [matte]
tier: short
---

## 표현 방법
모든 표면을 작은 원형 점으로 만드세요. 형태를 알아볼 만큼 조밀하면서도 반대쪽이 비쳐 보일 만큼 성기게 하세요. 시야가 가려진 곳의 구멍, 거친 가장자리, 조금 흩어진 이탈 점, 바닥의 스캔 고리처럼 실제 스캐너가 만드는 흔적을 유지하세요. 높이에 따라 파랑에서 노랑으로 이어지는 하나의 색상 램프로 점을 칠하거나 샘플링한 실제 색을 쓰세요. 거의 검은 허공에 대상을 띄우고 사선의 4분의 3 시점으로 보이게 하세요.

## 포인트로 활용할 때
가장자리에서 사라지는 성긴 색점 구름만 가져오세요.

## 피해야 할 것
음영이 있는 꽉 찬 표면, 완벽하게 균일한 간격, 점 사이의 빛나는 연결선, 청록색만 쓰는 팔레트.

## 이미지 프롬프트 템플릿
`3D point-cloud scan of {subject}: millions of tiny dots sampled from surfaces by a laser scanner, surfaces hollow and slightly see-through, missing patches where the scanner could not see, a few stray points, colour mapped by height from blue to yellow, floating in a dark void, three-quarter view. No text, no logos, no faces.`
