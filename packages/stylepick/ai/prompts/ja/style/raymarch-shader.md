---
id: raymarch-shader
dimension: style
name: "レイマーチングのシェーダーアート"
summary: "柔らかく融合した形が色付きの霧の中へ無限に反復する構成。柔らかな影とオクルージョン。"
swatch: ["#101828", "#F2E9DC", "#E26D5A", "#6EC5B8", "#3C4C7A"]
winsBack: []
finish: [gradient]
tier: short
---

## 表現方法
球、カプセル、角丸の箱など滑らかなプリミティブで対象を作り、柔らかく融合して継ぎ目が溶けるようにしてください。背景色の霧に消える無限のグリッドやトンネルとして反復してください。主光源は1つにし、柔らかな影と暗いくぼみ、マットな表面に小さなハイライトを使ってください。色は形用、霧用、アクセントの2〜3色に絞ってください。カメラは反復の奥を見るようにしてください。

## アクセントとして
霧に消えていく、柔らかく融合した形1つだけを取り入れてください。

## 避けること
写真のテクスチャ、硬いポリゴンのエッジ、色数が多く雑然とした場面、フィルムの粒子。

## 画像生成プロンプトのテンプレート
`Raymarched shader render of {subject}: smooth signed-distance forms that melt into one another, an infinite repeating field of the forms fading into coloured fog, soft shadows and ambient occlusion, matte surfaces with a small highlight, two- or three-colour palette, clean real-time computer-graphics look. No text, no logos, no faces.`
