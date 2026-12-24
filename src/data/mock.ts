import type { ClipboardItem, ClipboardKind } from "../types";

function art(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.trim())}`;
}

const berryBlueprint = art(`
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#fff5ef"/><stop offset="1" stop-color="#ffd9df"/>
      </linearGradient>
      <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
        <path d="M36 0H0V36" fill="none" stroke="#e85a6c" stroke-opacity=".13" stroke-width="1"/>
      </pattern>
    </defs>
    <rect width="900" height="600" rx="34" fill="url(#bg)"/>
    <rect width="900" height="600" rx="34" fill="url(#grid)"/>
    <circle cx="720" cy="110" r="130" fill="#f7c95c" fill-opacity=".72"/>
    <rect x="70" y="92" width="380" height="416" rx="34" fill="#fff" fill-opacity=".74" stroke="#e54a60" stroke-width="2"/>
    <g transform="translate(260 310)">
      <path d="M-94-125C-57-165 57-165 94-125C106-65 42 134 0 160C-42 134-106-65-94-125Z" fill="#e84c61"/>
      <path d="M-78-124L-24-152L0-126L28-158L76-126L48-104L0-118L-45-102Z" fill="#4e9a6a"/>
      <g fill="#ffe6c9"><ellipse cx="-46" cy="-52" rx="8" ry="12"/><ellipse cx="10" cy="-66" rx="8" ry="12"/><ellipse cx="54" cy="-38" rx="8" ry="12"/><ellipse cx="-28" cy="10" rx="8" ry="12"/><ellipse cx="30" cy="24" rx="8" ry="12"/><ellipse cx="-4" cy="78" rx="8" ry="12"/></g>
    </g>
    <g fill="#321c25" font-family="Avenir Next, Helvetica, Arial, sans-serif">
      <text x="488" y="218" font-size="24" letter-spacing="5" fill="#d94158" font-weight="700">BERRY GOOD TOOLS</text>
      <text x="500" y="308" font-size="74" font-weight="800">USELESS</text>
      <text x="500" y="386" font-size="74" font-weight="800">BUT</text>
      <text x="500" y="464" font-size="74" font-weight="800" fill="#d94158">USEFUL.</text>
      <text x="505" y="518" font-size="21" letter-spacing="4" fill="#79646c">莓用良品 · IDEA BOARD 001</text>
    </g>
  </svg>
`);

const greenNotebook = art(`
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#173b30"/><stop offset="1" stop-color="#3d7659"/></linearGradient></defs>
    <rect width="900" height="600" rx="34" fill="url(#g)"/>
    <circle cx="122" cy="96" r="42" fill="#f2c14e"/>
    <circle cx="814" cy="506" r="126" fill="none" stroke="#b8dbc3" stroke-width="2" stroke-dasharray="8 12"/>
    <g transform="rotate(-5 450 300)">
      <rect x="170" y="76" width="560" height="448" rx="22" fill="#f8f1df"/>
      <rect x="190" y="96" width="520" height="408" rx="16" fill="none" stroke="#cabf9f" stroke-width="2"/>
      <g fill="#284b3e" font-family="Avenir Next, Helvetica, Arial, sans-serif">
        <text x="240" y="196" font-size="24" letter-spacing="5" fill="#ca5a54">FIELD NOTE / 07</text>
        <text x="236" y="294" font-size="76" font-weight="800">good tools,</text>
        <text x="236" y="376" font-size="76" font-weight="800">small joys.</text>
        <text x="242" y="448" font-size="22" letter-spacing="2" fill="#687a6f">把顺手的小事，认真做好。</text>
      </g>
      <path d="M630 156l14 29 32 5-23 23 6 32-29-15-29 15 6-32-23-23 32-5z" fill="#f0bd47"/>
    </g>
  </svg>
`);

const sunsetPoster = art(`
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff2da"/><stop offset=".65" stop-color="#ffd2ba"/><stop offset="1" stop-color="#ef7f78"/></linearGradient></defs>
    <rect width="900" height="600" rx="34" fill="url(#sky)"/>
    <circle cx="618" cy="220" r="140" fill="#ef5f68"/>
    <path d="M0 442C134 350 246 358 360 430C490 512 614 386 900 338V600H0Z" fill="#793c50"/>
    <path d="M0 502C170 422 332 452 466 510C628 580 760 478 900 452V600H0Z" fill="#3e293b"/>
    <g fill="#3e293b" font-family="Avenir Next, Helvetica, Arial, sans-serif">
      <text x="68" y="118" font-size="22" letter-spacing="6" font-weight="700">A SLOW MORNING</text>
      <text x="58" y="238" font-size="108" font-weight="800" letter-spacing="-3">SLOW</text>
      <text x="58" y="334" font-size="108" font-weight="800" letter-spacing="-3">MORNING</text>
    </g>
    <path d="M66 392H404" stroke="#3e293b" stroke-width="5" stroke-linecap="round"/>
  </svg>
`);

const lavenderPalette = art(`
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <rect width="900" height="600" rx="34" fill="#eee9fb"/>
    <rect x="68" y="64" width="764" height="472" rx="28" fill="#fbf9ff" stroke="#d8cdf1" stroke-width="2"/>
    <g font-family="Avenir Next, Helvetica, Arial, sans-serif" fill="#372a52">
      <text x="108" y="122" font-size="21" letter-spacing="5" font-weight="700">PALETTE STUDY / 2026</text>
      <text x="104" y="212" font-size="64" font-weight="800">soft focus</text>
    </g>
    <g>
      <circle cx="168" cy="356" r="76" fill="#6e5ca8"/>
      <circle cx="314" cy="340" r="92" fill="#a38fd1"/>
      <circle cx="486" cy="374" r="68" fill="#f1a7b6"/>
      <circle cx="620" cy="330" r="86" fill="#f5cf7a"/>
      <circle cx="760" cy="376" r="58" fill="#79ad9c"/>
      <path d="M110 442C256 488 624 486 790 426" fill="none" stroke="#372a52" stroke-width="2" stroke-dasharray="2 9" stroke-linecap="round"/>
    </g>
    <g font-family="Avenir Next, Helvetica, Arial, sans-serif" font-size="14" fill="#6f6486" font-weight="600">
      <text x="136" y="480">#6e5ca8</text><text x="276" y="480">#a38fd1</text><text x="448" y="480">#f1a7b6</text><text x="582" y="480">#f5cf7a</text><text x="724" y="480">#79ad9c</text>
    </g>
  </svg>
`);

const toolboxStudy = art(`
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <defs><linearGradient id="tb" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffd8bd"/><stop offset="1" stop-color="#f39a8e"/></linearGradient></defs>
    <rect width="900" height="600" rx="34" fill="url(#tb)"/>
    <circle cx="732" cy="130" r="94" fill="#fff8e8" fill-opacity=".7"/>
    <rect x="188" y="234" width="464" height="252" rx="42" fill="#fff8ed" stroke="#3d2830" stroke-width="9"/>
    <path d="M304 234V186C304 150 332 136 362 136H478C508 136 536 150 536 186V234" fill="none" stroke="#3d2830" stroke-width="18" stroke-linecap="round"/>
    <rect x="376" y="308" width="88" height="64" rx="16" fill="#e75466" stroke="#3d2830" stroke-width="8"/>
    <path d="M404 342H436" stroke="#fff8ed" stroke-width="8" stroke-linecap="round"/>
    <g font-family="Avenir Next, Helvetica, Arial, sans-serif" fill="#3d2830">
      <text x="64" y="94" font-size="22" font-weight="700" letter-spacing="5">TINY TOOLBOX, BIG JOY</text>
      <text x="68" y="522" font-size="24" font-weight="700" letter-spacing="3">莓用良品 · USELESS TOOLS</text>
    </g>
  </svg>
`);

const base = { source: "系统剪贴板" } as const;

function makeItem(input: {
  id: string;
  kind: ClipboardKind;
  content: string;
  title?: string | null;
  minutesAgo: number;
  now: number;
  favorite?: boolean;
  favoriteName?: string | null;
  imageData?: string | null;
  imagePath?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  fileSize?: number | null;
  fileCount?: number | null;
}): ClipboardItem {
  return {
    ...base,
    id: input.id,
    kind: input.kind,
    content: input.content,
    title: input.title ?? null,
    createdAt: input.now - input.minutesAgo * 60_000,
    favorite: input.favorite ?? false,
    favoriteName: input.favoriteName ?? null,
    imagePath: input.imagePath ?? null,
    thumbnailData: input.imageData ?? null,
    imageData: input.imageData ?? null,
    imageWidth: input.imageWidth ?? null,
    imageHeight: input.imageHeight ?? null,
    fileSize: input.fileSize ?? null,
    fileCount: input.fileCount ?? null,
    contentHash: `demo-${input.id}`,
  };
}

export function createMockItems(now = Date.now()): ClipboardItem[] {
  return [
    makeItem({
      id: "demo-01",
      kind: "link",
      content: "https://github.com/superjunjie/useless-tools",
      minutesAgo: 2,
      now,
    }),
    makeItem({
      id: "demo-02",
      kind: "image",
      content: "剪贴板图片 · 900 × 600",
      title: "剪贴板图片",
      minutesAgo: 6,
      now,
      favorite: true,
      favoriteName: "草莓工具箱 · 灵感图",
      imageData: berryBlueprint,
      imagePath: "clipboard-images/demo-02.png",
      imageWidth: 900,
      imageHeight: 600,
      fileSize: 251_904,
    }),
    makeItem({
      id: "demo-03",
      kind: "text",
      content: "没什么大用，但真的很好用。\n—— 莓用良品 uselessTools",
      minutesAgo: 11,
      now,
    }),
    makeItem({
      id: "demo-04",
      kind: "document",
      content: "/Users/yanjunjie/Documents/产品/Q4 产品路线图.pdf",
      title: "Q4 产品路线图.pdf",
      minutesAgo: 18,
      now,
      favorite: true,
      favoriteName: "Q4 产品路线图",
      fileCount: 1,
    }),
    makeItem({
      id: "demo-05",
      kind: "link",
      content: "https://react-icons.github.io/react-icons/",
      minutesAgo: 27,
      now,
    }),
    makeItem({
      id: "demo-06",
      kind: "text",
      content:
        "周会记录\n1. 剪贴板历史先跑通自动记录、分类和收藏\n2. 所有数据只留在本地，不上传云端\n3. 周五前完成第一版体验走查",
      minutesAgo: 38,
      now,
    }),
    makeItem({
      id: "demo-07",
      kind: "image",
      content: "剪贴板图片 · 900 × 600",
      title: "剪贴板图片",
      minutesAgo: 52,
      now,
      imageData: greenNotebook,
      imagePath: "clipboard-images/demo-07.png",
      imageWidth: 900,
      imageHeight: 600,
      fileSize: 196_608,
    }),
    makeItem({
      id: "demo-08",
      kind: "text",
      content: "pnpm create tauri-app@latest",
      minutesAgo: 65,
      now,
    }),
    makeItem({
      id: "demo-09",
      kind: "document",
      content:
        "/Users/yanjunjie/Desktop/品牌字体规范.pdf\n/Users/yanjunjie/Desktop/配色参考-2026.png",
      title: "品牌字体规范.pdf 等 2 个文件",
      minutesAgo: 82,
      now,
      fileCount: 2,
    }),
    makeItem({
      id: "demo-10",
      kind: "link",
      content: "https://www.figma.com/community/file/1234567890/berry-ui-kit",
      minutesAgo: 106,
      now,
    }),
    makeItem({
      id: "demo-11",
      kind: "text",
      content: "把常用的东西放在顺手的位置，把复杂留给自己。",
      minutesAgo: 128,
      now,
    }),
    makeItem({
      id: "demo-12",
      kind: "image",
      content: "剪贴板图片 · 900 × 600",
      title: "剪贴板图片",
      minutesAgo: 155,
      now,
      imageData: sunsetPoster,
      imagePath: "clipboard-images/demo-12.png",
      imageWidth: 900,
      imageHeight: 600,
      fileSize: 327_680,
    }),
    makeItem({
      id: "demo-13",
      kind: "link",
      content: "https://v2.tauri.app/start/",
      minutesAgo: 192,
      now,
    }),
    makeItem({
      id: "demo-14",
      kind: "text",
      content: "#E5485B 莓果红\n#F7C95C 奶油黄\n#4F8A62 叶片绿\n#FAF7F3 暖纸白\n#2A1920 深莓棕",
      minutesAgo: 228,
      now,
    }),
    makeItem({
      id: "demo-15",
      kind: "document",
      content: "/Users/yanjunjie/Documents/合同/年度合作协议.docx",
      title: "年度合作协议.docx",
      minutesAgo: 260,
      now,
      fileCount: 1,
    }),
    makeItem({
      id: "demo-16",
      kind: "link",
      content: "https://github.com/ChurchTao/clipboard-rs",
      minutesAgo: 301,
      now,
    }),
    makeItem({
      id: "demo-17",
      kind: "text",
      content: "^(https?://|www\\.)[^\\s]+$",
      minutesAgo: 370,
      now,
    }),
    makeItem({
      id: "demo-18",
      kind: "image",
      content: "剪贴板图片 · 900 × 600",
      title: "剪贴板图片",
      minutesAgo: 422,
      now,
      favorite: true,
      favoriteName: "配色参考 · 柔和紫",
      imageData: lavenderPalette,
      imagePath: "clipboard-images/demo-18.png",
      imageWidth: 900,
      imageHeight: 600,
      fileSize: 214_016,
    }),
    makeItem({
      id: "demo-19",
      kind: "document",
      content: "/Users/yanjunjie/Documents/useless-tools/launch-checklist.md",
      title: "launch-checklist.md",
      minutesAgo: 495,
      now,
      favorite: true,
      favoriteName: "发布清单",
      fileCount: 1,
    }),
    makeItem({
      id: "demo-20",
      kind: "link",
      content: "https://developer.mozilla.org/zh-CN/docs/Web/API/Clipboard_API",
      minutesAgo: 1550,
      now,
    }),
    makeItem({
      id: "demo-21",
      kind: "text",
      content: "上海市徐汇区 · 周六 14:30 · 带上电脑和好心情",
      minutesAgo: 1680,
      now,
    }),
    makeItem({
      id: "demo-22",
      kind: "text",
      content: "const clips = [];\nconst category = 'all';\nconst pageSize = 6;",
      minutesAgo: 1805,
      now,
    }),
    makeItem({
      id: "demo-23",
      kind: "image",
      content: "剪贴板图片 · 900 × 600",
      title: "剪贴板图片",
      minutesAgo: 1920,
      now,
      imageData: toolboxStudy,
      imagePath: "clipboard-images/demo-23.png",
      imageWidth: 900,
      imageHeight: 600,
      fileSize: 180_224,
    }),
    makeItem({
      id: "demo-24",
      kind: "text",
      content: "Useless but useful. Small tools, small joys.",
      minutesAgo: 2100,
      now,
    }),
  ];
}
