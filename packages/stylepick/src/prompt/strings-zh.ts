// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Simplified Chinese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ZH: Record<PageKind, string> = {
  deck: '演示文稿',
  poster: '海报',
  site: '网站',
  doc: '文档',
  social: '社交媒体帖子',
  card: '卡片',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('、')}和${xs.at(-1)}`

export const PROMPT_ZH: PromptStrings = {
  punct: { colon: '：', stop: '。', space: '', open: '（', close: '）' },
  look: '整体观感',
  palette: '配色',
  type: '字体',
  detail: '线条、形状和图片',
  composition: '构图',
  pictures: '配图',
  avoid: '避免使用',
  accentOnly: '轻量点缀',
  picture: {
    lead: '{name}风格',
    palette: '配色',
    roles: {
      ground: '底色',
      text: '前景笔触',
      primary: '主色',
      accent: '点缀色',
      accent2: '细微点缀色',
    },
    aspect: '宽高比：3:2（可按需更改）',
    avoid: '避免',
    exclusions: {
      text: '文字或字母',
      logos: '标志',
      watermarks: '水印',
      brands: '真实品牌',
      people: '真实人物',
    },
  },
  forKind: (name, kind) => `制作${name}风格的${KIND_ZH[kind]}模板。`,
  forUser: (name) => `以${name}风格进行设计。`,
  forAi: (name) => `风格：${name}。按此风格完成设计。`,
  reference: '这些说明仅供参考，并非硬性规则：保留风格的精髓，根据内容调整细节。',
  roles: {
    ground: '页面底色',
    surface: '面板和卡片',
    text: '文字',
    muted: '次要文字',
    primary: '主色：标题、主要形状和按钮',
    accent: '第二色，用于较小区域',
    accent2: '第三色，仅用于细微点缀',
    line: '分隔线和边框',
  },
  lightSet: '浅色页面',
  darkSet: '深色页面',
  voiceLabel: '文案语气',
  cjk: '中文、日文和韩文字体',
  heading: '标题',
  body: '正文',
  accentFace: '引文和重点文字',
  lines: '线条',
  shapes: '形状和图片框',
  photos: '照片处理',
  icons: '图标',
  density: '信息密度',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: '双线', thickThin: '粗细双线', thinThick: '细粗双线', tri: '三重线' }[l.compound],
      l.dash && { dashed: '虚线', dotted: '点线', 'dash-dot': '点划线' }[l.dash],
      `宽${l.px}px的分隔线`,
    ]
      .filter(Boolean)
      .join('、'),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? '图片按此形状裁切'
        : s.corners === 0
          ? '直角'
          : `圆角半径为短边的${Math.round(s.corners * 100)}％`,
      s.shadow && '柔和阴影',
      s.glow && '发光',
      s.outlined && '带描边的卡片',
    ]
      .filter(Boolean)
      .join('、'),
  vary: '交替使用以下版式：',
  plan: {
    deck: (l) =>
      `规划幻灯片：封面采用${l[0]}，章节分隔页采用${l[1] ?? l[0]}，内容页交替使用${list(l)}。相邻两页不要使用相同版式；每页设一个明确的视觉焦点。`,
    poster: (l) =>
      `选定一种版式：${l[0]}${l[1] ? `或${l[1]}` : ''}，并贯彻到底：一个元素占据主导，其余元素都要明显小于它。`,
    site: (l) =>
      `首屏采用${l[0]}；下方各区块在统一网格上交替使用${list(l.slice(1).length ? l.slice(1) : l)}。`,
    doc: (l) => `封面采用${l[0]}；内页采用${l[1] ?? l[0]}，专题页采用${l[2] ?? l[0]}。`,
    social: (l) => `每篇帖子只用一种版式，即${l[0]}；系列帖子轮换使用${list(l)}。`,
    card: (l) => `正面采用${l[0]}；背面采用${l[1] ?? l[0]}，视觉表现更克制。`,
  },
  examples: {
    colon: '：',
    title: '参考示例',
    intro:
      '若能打开网页链接，请先研究以下示例，了解此风格的实际运用。参照其视觉表现（配色、字体、线条、质感、构图），不得照搬内容、文字或图片。无法访问网页时跳过。',
    page: '此风格的在线网页',
    picture: '此风格的图片',
    preview: '此风格的设计作品',
  },
  fonts: {
    colon: '：',
    title: '加载字体',
    roles: {
      heading: '标题',
      body: '正文',
      accent: '引文和重点文字',
      'zh-heading': '中文标题',
      'zh-body': '中文正文',
      'ja-heading': '日文标题',
      'ja-body': '日文正文',
      'ko-heading': '韩文标题',
      'ko-body': '韩文正文',
    },
    gladoffice:
      '从GladOffice字体站加载每种字体：将各自对应的代码行放入页面的<head>，再在CSS中设置其font-family。',
    google:
      '从Google Fonts加载字体：将此代码行放入页面的<head>，再在CSS中分别设置各字体的font-family。',
    googleMissing:
      '以下字体未收录于Google Fonts，请改从GladOffice字体站加载，并将每种字体各自对应的代码行放入<head>：',
    download: '将字体文件与页面一同部署。对下方每种字体分别执行以下步骤：',
    steps: [
      '1. 下载该字体的每个zip压缩包，将它们全部解压到页面文件旁该字体对应的同一文件夹中，并保留其中的许可证文件（每个zip压缩包都包含同一份许可证文件）。',
      '2. 将该字体对应的所有代码行放入页面的<head>。',
      '3. 在CSS中设置该字体的font-family。',
    ],
    zip: '压缩包',
    folder: '文件夹',
    fallback:
      '若某种字体加载失败，回退到最接近的通用字体族（根据情况选择serif、sans-serif、monospace或cursive），不要改用另一款具体字体。',
  },
  designmd: {
    title: '{name}——设计系统',
    intro:
      '这是本项目的设计系统。项目中的每个界面、页面和文档都遵循此文件：只使用这些令牌和规则，绝不自创新的颜色、字体、字号或效果。',
    colours: '颜色令牌',
    lightScheme: '浅色主题',
    darkScheme: '深色主题',
    oneScheme: '此风格只有一套配色：在深色模式下也保持这些颜色。',
    tokens: {
      bg: '页面背景',
      surface: '面板、卡片和输入框',
      text: '正文和标题',
      'text-muted': '次要文字',
      primary: '主色：主要按钮、主要形状，以及对比度达标处的链接',
      secondary: '第二色，用于较小区域',
      accent: '第三色，仅用于细微点缀',
      border: '分隔线和边框',
      'on-primary': '主色之上的文字和图标',
    },
    css: '始终将它们用作CSS自定义属性，不要在组件中直接写原始值：',
    pass: '达到AA标准（4.5:1）的文字组合；文字只能使用这些组合：',
    pair: '{fg}在{bg}上：{ratio}:1',
    typography: '字体',
    families: '所有文字都使用这些字体族：',
    scale: '字号阶梯：以16px正文为基准，比例为{ratio}。只使用这些字号：',
    scaleHead: '| 级别 | px | rem | 令牌 |',
    levels: {
      display: '展示',
      h1: '标题1',
      h2: '标题2',
      h3: '标题3',
      h4: '标题4',
      body: '正文',
      small: '小字',
      caption: '说明文字',
    },
    weights: '字重：标题{heading}，正文{body}，强调{bold}。',
    accentWeight: '引文和重点文字：字重{accent}。',
    leading: '行高：标题{heading}，正文{body}，中文、日文和韩文正文{cjk}。',
    space: '间距、形状和层次',
    spacing: '间距阶梯；基础步长为{base}px。每个外边距、间隙和内边距都取这些步长之一：',
    corners: '圆角：小{sm}，中{md}，大{lg}，完全圆形{full}。',
    pillCorners: '按钮、输入框和标签完全圆角；卡片和对话框使用大圆角。',
    border: '边框：{border}。',
    noBorder: '边框：无；用表面色和留白区分各区域。',
    shadows: '阴影：凸起部分用{one}，对话框和菜单用{two}。',
    noShadow: '阴影：无；层次感只来自颜色和边框。',
    rules: '分隔线：{name}（{detail}）。',
    surface: '表面：纯色平涂。',
    glass: '表面：模糊背景之上的半透明面板（`backdrop-filter: blur(16px)`），边框用作高光。',
    texture: '纹理：{texture}，仅用于页面背景之上，绝不放在小字下方。',
    components: '组件',
    componentsIntro: '所有控件都用上面的令牌来构建。每个控件都有这些状态：',
    states: {
      hover: '悬停：{hover}。',
      active: '按下：{active}。',
      focus: 'Focus-visible：{focus}；绝不移除。',
      disabled: '禁用：{disabled}；无悬停效果。',
      selected: '选中：{selected}。',
    },
    parts: {
      primary: '主要按钮',
      secondary: '次要按钮',
      ghost: '幽灵按钮',
      input: '输入框和下拉选择',
      card: '卡片',
      nav: '导航栏',
      chip: '标签和徽章',
      link: '链接',
      table: '表格',
      dialog: '对话框',
      icons: '图标',
    },
    layout: '布局与响应式',
    patterns: '使用这些页面版式，并在不同页面之间交替使用：',
    grid: '网格：12列，间距{gutter}px；内容宽度最大{max}px，居中。',
    breakpoints: '断点：',
    steps: {
      small: '640px以下：单列；每级标题降低一级；左右边距{margin}px。',
      medium: '640至1023px：最多6列；导航收起为菜单按钮。',
      large: '1024至1279px：12列，显示完整导航栏。',
      wide: '1280px及以上：内容保持{max}px宽；只有周围的留白增大。',
    },
    pictures: '配图',
    photos: '照片处理：{photos}。',
    frames: '图框：{name}（{detail}）。',
    pattern: '给图像模型的图片提示词；将{subject}替换为图片所展示的内容：',
    materials: '其他物料',
    slides:
      '幻灯片：1920×1080px；标题{title}px（标题1的2倍）；正文至少24px；每页只讲一个观点；交替使用上述页面版式。',
    documents: '文档：正文{body}pt；标题{h4}、{h3}、{h2}和{h1}pt；颜色和字体族与上述相同。',
    posters: '海报：先确定展示字号（宽1080px时为{display}px）；其余文字都明显更小。',
    never: '禁止事项',
    tokensOnly: '绝不使用上述令牌之外的颜色、字体、字号、圆角或阴影。',
    failing: '绝不在{bg}上设置{fg}文字：{ratio}:1未达到AA标准。',
  },
  forUserKind: (name, kind) => `以${name}风格设计${KIND_ZH[kind]}。`,
  subject:
    '每张图片的提示词都按上述模板编写，将`{subject}`替换为一句直白的描述，列出所有必须出现的元素，例如：“Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.”图片中不得出现文字、标志或人脸。',
  video: {
    intro: '制作{name}风格的视频。',
    motion: '动效',
    rules: '视频',
    personalities: {
      calm: '平静：从容柔和，没有任何弹跳。缓动：ease-out。',
      smooth:
        '流畅：元素滑动约12px到位，平稳停住，不过冲。缓动：cubic-bezier(0.22, 1, 0.36, 1)，一种强烈的ease-out。',
      spring: '弹性：元素从96％开始放大，略有过冲，然后回稳。缓动：弹簧曲线。',
      'stop-motion':
        '定格动画：每个动作分成4个清晰可见的步骤，如同逐帧拍摄；每个元素落位时随机倾斜，最多1°。',
      showcase:
        '展示：由一个标志性动作带起全部活力，其余元素保持安静。缓动：cubic-bezier(0.22, 1, 0.36, 1)。',
    },
    parts: {
      heading: '标题和数字',
      text: '文字和按钮',
      picture: '图片',
      other: '图标、图表和形状',
    },
    entrance: '{part}入场：{effect}，{ms}ms（{frames}帧）',
    stagger:
      '错开{ms}ms（{frames}帧），从引发动作的元素向外依次展开；每个元素在前一个完成三分之一时开始。',
    exit: '退场{min}–{max}ms，比入场短40–50％，且加速离开，或随镜头一起移出；绝不在停留之后淡出。',
    emphasis: '强调：{effect}，仅一次，用于关键数字或行动号召。',
    noEmphasis: '用大小和颜色来强调，而不是用动效。',
    transition:
      '标志性转场，取自该风格自身的媒介（纸张折叠或撕开、墨迹洇开、照片透过其中某个物体打开）：{effect}，{ms}ms（{frames}帧），用在最关键的那次切镜上。',
    effects: {
      fade: '淡入',
      'fly-up': '从下方升起到位',
      'fly-left': '从左侧滑入',
      zoom: '从略小的尺寸放大',
      wipe: '擦除式显现',
      typewriter: '逐字打出',
      pulse: '脉动一下',
      grow: '略微放大后回稳',
      teeter: '左右轻轻摇晃一下',
      spin: '整整转一圈',
    },
    transitions: {
      fade: '底色从画面里的某个物体涌出，再褪去，露出下一个镜头',
      dissolve: '以两个镜头共有的形状或颜色做match cut',
      push: '下一个镜头顺着画面中已有的运动方向，把旧镜头推出画面',
      wipe: '用画面世界里的某个形状做擦除（页面边缘、一道笔触、横穿画面的物体）',
      zoom: '镜头穿过一个物体（一扇窗、一个字母、一个圆点），推进到下一个镜头',
      cover: '下一个镜头跟在横穿画面的物体后面，滑入并盖住旧镜头',
      uncover: '旧镜头像翻页或抽走卡片一样滑开，露出下一个镜头',
      split: '画面沿着画中的一条线裂开',
      morph: '共有元素移向各自的新位置',
      circle: '光圈从画面中的某个物体（太阳、圆点、镜头）处张开',
    },
    frame:
      '画面：16:9（1920 × 1080）或9:16（1080 × 1920），30 fps。文字和人脸保持在安全区内，距每条边缘5％；9:16时还要避开顶部15％和底部20％，那里是应用放置按钮的位置。',
    shots:
      '每个镜头{min}–{max}s；每个镜头都要说明主体在做什么（要用动作动词，“出现”不算）。上面的版式在镜头之间轮换使用。',
    subject:
      '拍一个主体，而不是一页：{subject}在每个镜头里都有动作（移动、转动、倾斜、落定），并带着视线越过各次切镜；至少一半的镜头里有东西在转动。',
    subjects: {
      photo: '从照片里抠出的一件真实物体（一条船、一只杯子、一辆自行车）',
      painting: '一件画出来的物体（一条船、一个水果、一只鸟）',
      drawing: '一件自己一笔笔画出来的线描物体',
      print: '一个印刷图案，像木刻版或印章那样刻出（一只鸟、一把钥匙、一轮太阳）',
      craft: '一件纸艺或手工物体（一只剪纸鸟、一条折纸船、一颗缝制的心）',
      digital: '一件扁平矢量物体或图标',
      'art-movement': '一件用该流派自身造型画出的物体',
      'east-asian': '一件毛笔画出的物体（一条鱼、一根枝条、一弯月亮）',
      'world-folk': '一个民间图案（一只鸟、一朵花、一个人物）',
      design: '一件表现得像实物的几何物体（一个圆盘加一个把手：一口被提起、倾斜、放下的锅）',
      animation: '一个按该风格画出的角色或道具',
      genre: '一件代表该类型的标志性物体',
      literature: '一件来自故事世界的物体（一本书、一盏灯、一封信）',
      profession: '一件该行业的工具或产品',
      'world-contemporary': '一件来自该文化街头和屏幕的物体',
    },
    craft: {
      photo:
        '让镜头来制造运动：缓缓推近，从一个失焦的近景物体旁滑过，焦点由近移到远。只会放大的照片像一页幻灯片：把主体从背景中分离出来，让两者以不同速度移动。声音：现场本身（风、街道、房间），手触碰物件，快门声至多一次。',
      print:
        '像印刷机那样构建画面：一次一个平涂色，套版略有偏差，然后压实；纸张在正对纸面的镜头下掀起、翻转、叠放。柔和的阴影和光晕会把油墨变成光：去掉它们，让颜色整块地出现。声音：滚筒、压印的闷响、纸张滑动和撕开。',
      'east-asian':
        '让画面的留白参与表演：镜头沿着它移动，像手展开卷轴一样，雾、水或空地把两处场景连接起来。满幅的纹饰让眼睛无处可去：只让留白处的一样东西在动，并在切镜前让它停稳。声音：一声拨弦或木鱼声，四周寂静，水声、纸声。',
      painting:
        '让颜料带来变化：一笔铺出一个形体，一片晕染漫开，一种颜色悄悄渗到旁边颜色之下；镜头缓缓贴近表面，无论是布纹、笔触隆起还是光泽。在移动形体上爬动的纹理像滤镜：把颗粒固定在底子上，把笔触固定在各自的物体上。声音：笔毛、水、布擦过表面。',
      drawing:
        '让痕迹按手画的方式出现（线、点、擦或墨渍），先主体后细节，镜头贴近落笔处。处处同时描出的画像是机器做的：让一处领头。活物的线条可以在每张画之间微微抖动；纸面保持不动。声音：工具在纸面上的声响。',
      craft:
        '像手指那样移动部件：滑、折、铰接、放下，手松开时稍作停顿；镜头放低、靠近。没有重量地滑动的部件像贴上去的：在前方或后方固定一盏灯，让光影回应每个动作，让纸起皱、线绷紧、黏土压出凹痕。声音：材料被触摸、折叠、轻敲。',
      digital:
        '按构成画面的规则运动：像素整格跳动，字符原地变换，轮廓靠节点弯曲，立体在一盏固定的灯下旋转。像素或字符若平滑旋转或缩放，就会破坏网格：每一步重新绘制，平移按整格进行；其他情况镜头可以滑行。声音：短促干净的音调、按键声、低沉的嗡鸣。',
      'art-movement':
        '让该流派自身的理念动起来：平面彼此错开，色点聚成形体，塑造出体积的人物在一束侧光中转动。对名画缓慢推近就是博物馆幻灯片：用它那类形状搭建新场景，让它们依次表演。声音：工具在画面上的声响，以及那个时代的一件乐器或一种声音。',
      'world-folk':
        '让纹样在眼前制作出来：按织、绣、刻或画的顺序生长，镜头沿着一条边饰走，再拉远看全貌。扭曲变形或混入别处纹样的图案会失去含义：整体移动它，保持它的对称。声音：织机、针、凿或笔在工作，背后是庭院。',
      design:
        '以构造方式运动：部件沿版式自身的轴线滑动、锁定、分开、绕真实的支点转动；镜头沿一条边直行或沿墙面上升。所有部件一起动，秩序就没了：只动一个，让其余回应它，镜头收在一帧可以当海报的画面上。声音：清脆的咔嗒声、插销、木头、玻璃或钢。',
      animation:
        '从一个姿势到另一个姿势：小小的预备动作，快速变化，然后停住，只有眼睛、头发或衣料还在动，背景按自己的速度滑动。处处均匀缓动的角色像在飘：让重心领先，松动的部分拖后。没有角色时，图形逐帧跳动变化。声音：脚步、衣料，每次接触一声准确的打击。',
      genre:
        '让光在任何物体之前先定下气氛：它扫过、闪光、摇曳或熄灭，主体作出回应；镜头从边缘后方或沿着一道痕迹发现事物。类型片的道具一次全上就成了戏服店：每个镜头给一条线索，其余留在画外。声音：房间或天气的声音，然后一个尚无解释的声响。',
      literature:
        '通过人们留下的东西讲述：半开的门、杯上的热气、熄灭的灯；镜头从一个小细节走向它的含义，一次切镜回答或延迟一个问题。重复旁边文字的画面毫无增益：呈现文字之前或之后的那一刻。声音：翻页、笔、隔壁房间的脚步，然后寂静。',
      profession:
        '按真实顺序展现工作：工具接触，做一个精确的动作，成果留在画面中；镜头从工作台推到接触点再返回。握手和漂浮图标适用于任何行业：拍只有这个行业才做的那个手势，用它自己工作场所的光。声音：工具作用在材料上，工作中的房间。',
      'world-contemporary':
        '像当地那样运动：招牌一部分一部分亮起，彩绘板滚过，卷帘升起，标签啪地贴上；镜头以视线高度走过，停在一件事物上。一堆国家象征就是纪念品摊：选一件日常物品，让它的颜色和磨损说明地点。声音：车流、人声、室内的收音机。',
    },
  },
  check: {
    strongest: '把最鲜明的风格元素用在第一眼要看的对象上，正文和小细节保持朴素易读。',
    share: '约{pct} %',
    ratio: '字号阶梯：每一级字号都是下一级的{ratio}倍。',
    tiers: {
      display: '展示文字',
      heading: '标题',
      label: '标签',
      body: '正文',
    },
    cases: {
      upper: '全大写',
      lower: '全小写',
      title: '主要单词首字母大写',
      sentence: '句首和专名首字母大写',
      'small-caps': '小型大写字母',
    },
    tier: '{tier}：{case}，字距{tracking} em，行高{leading}',
    title: '完成前请检查',
    colours: '只用这些颜色：',
    shares: '只用这些颜色，各色面积大致符合对应的占比：',
    fonts: '只用这些字体和字重：{fonts}。',
    pairs: '正文只用这些配色组合（4.5:1）：',
    large: '标题和大字还可以使用下列对比度至少为3:1的组合：',
    pair: '{bg}底上的{fg}（{ratio}:1）',
    buttons:
      '{bg}底上的按钮标签：没有颜色能达到4.5:1；最高的是{fg}，对比度为{ratio}:1，因此标签要用大号粗体。',
    avoid: '以下都不要出现',
    preview: '如果能预览或渲染成品，检查画面，修正不符合这份清单的地方。',
  },
  never: {
    items: {
      colour: '配色方案',
      fonts: '字体搭配',
      layout: '版式',
      motion: '动效',
      texture: '纹理',
      ornaments: '装饰',
      charts: '图表样式',
    },
    hues: '以下色系的主色或强调色：{hues}',
    hue: {
      red: '红色',
      orange: '橙色',
      yellow: '黄色',
      green: '绿色',
      cyan: '青色',
      blue: '蓝色',
      purple: '紫色',
      pink: '粉色',
    },
    flags: {
      gradient: '渐变填充',
      shadow: '任何阴影',
      'soft-shadow': '柔和模糊的阴影（边缘清晰的偏移阴影可以使用）',
      glow: '发光',
    },
    rounded: '圆角',
    radius: '半径超过短边{pct} %的圆角',
  },
}
