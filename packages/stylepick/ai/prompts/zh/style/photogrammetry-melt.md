---
id: photogrammetry-melt
dimension: style
name: "三维地图融化"
summary: "场景变成坏掉的卫星三维网格：糊团的树、下垂的屋顶、顺墙拉长的贴图、破洞和切边。"
swatch: ["#6F7A5A", "#A79C86", "#3E4A3A", "#C9C4B8", "#8AA0B8"]
winsBack: []
finish: [matte]
tier: short
---

## 做法
把主体画成自动重建的三维地图，从高处斜看。树成了粘在地上的绿疙瘩，细部件下垂或化成一摊，屋顶照片顺着墙拉成长竖条。网格失败处留破洞，场景在一道笔直的切边处断掉，外面是空白的灰。光是烘焙进贴图的平板日光，没有真影子。

## 作为点缀时
只借一棵融成糊团的树或一片塌下的屋顶。

## 避免
干净的低多边形或游戏模型、地图界面、标注和定位针、品牌标志、精确的几何体。

## 生图提示词模板
`Melted 3D photogrammetry map view of {subject}: a satellite-captured mesh gone wrong, seen from a high oblique angle, trees as lumpy fused green blobs, drooping roofs and melting thin parts, photo textures smeared down vertical surfaces in long streaks, holes in the mesh, a straight cut tile edge dropping into blank grey void, flat baked-in daylight. No text, no labels, no map pins, no interface, no logos, no people, no faces.`
