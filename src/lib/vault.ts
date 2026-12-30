import { Channel, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  VaultCoverInspectResult,
  VaultExtractResult,
  VaultHideRequest,
  VaultHideResult,
  VaultInspectResult,
  VaultProgressEvent,
  VaultShardScanResult,
  VaultSourceInfo,
} from "../types";
import { errorMessage, isTauriRuntime } from "./backend";
import { vaultBasename } from "./vaultFormat";

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "bmp", "webp"];
const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export function isVaultImageName(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.includes(ext);
}

export function vaultError(error: unknown): string {
  return errorMessage(error);
}

export async function pickVaultSource(kind: "file" | "directory"): Promise<string | null> {
  if (!isTauriRuntime()) {
    return kind === "directory"
      ? "/Users/demo/Projects/nebula-web"
      : "/Users/demo/Documents/第15周 营养的食物 教学活动.docx";
  }
  const selected = await open({
    multiple: false,
    directory: kind === "directory",
    title: kind === "directory" ? "选择要藏入的文件夹或代码仓库" : "选择要藏入的文档",
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickVaultImages(
  title = "选择一张或多张载体图片",
): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [
      "/Users/demo/Pictures/春日海岸.png",
      "/Users/demo/Pictures/花园午后.png",
      "/Users/demo/Pictures/暖色建筑.png",
    ];
  }
  const selected = await open({
    multiple: true,
    directory: false,
    title,
    filters: [{ name: "图片", extensions: IMAGE_EXTENSIONS }],
  });
  return Array.isArray(selected) ? selected : selected ? [selected] : [];
}

export async function pickVaultImageFolder(
  title = "选择图片所在文件夹",
): Promise<string | null> {
  if (!isTauriRuntime()) return "/Users/demo/Pictures/藏图素材";
  const selected = await open({ multiple: false, directory: true, title });
  return typeof selected === "string" ? selected : null;
}

export async function pickVaultDirectory(title: string): Promise<string | null> {
  if (!isTauriRuntime()) return "/Users/demo/Desktop/像素藏图输出";
  const selected = await open({ multiple: false, directory: true, title });
  return typeof selected === "string" ? selected : null;
}

export async function vaultInspectSource(
  path: string,
  respectGitignore: boolean,
  includeGit: boolean,
): Promise<VaultSourceInfo> {
  if (isTauriRuntime()) {
    return invoke<VaultSourceInfo>("vault_inspect_source", {
      path,
      respectGitignore,
      includeGit,
    });
  }
  const isDirectory = !vaultBasename(path).includes(".");
  const size = isDirectory ? 3_320_000 : path.includes("28") || path.includes("教学") ? 28_672 : 2_480_000;
  return {
    path,
    name: vaultBasename(path),
    size: isDirectory ? (respectGitignore && !includeGit ? size : size * 3) : size,
    kind: isDirectory ? "directory" : "file",
    fileCount: isDirectory ? (respectGitignore && !includeGit ? 186 : 2100) : 1,
  };
}

function mockCover(path: string, index: number) {
  const dims: [number, number][] = [
    [1920, 1080],
    [2048, 1024],
    [1920, 1080],
  ];
  const [width, height] = dims[index % dims.length];
  return {
    path,
    name: vaultBasename(path),
    width,
    height,
    capacity1Bit: Math.floor((width * height * 3) / 8) - 112,
    capacity2Bit: Math.floor((width * height * 3 * 2) / 8) - 112,
  };
}

export async function vaultInspectCovers(paths: string[]): Promise<VaultCoverInspectResult> {
  if (isTauriRuntime()) return invoke("vault_inspect_covers", { paths });
  const expanded = paths.flatMap((path) =>
    isVaultImageName(path)
      ? [path]
      : [
          "/Users/demo/Pictures/藏图素材/春日海岸.png",
          "/Users/demo/Pictures/藏图素材/花园午后.png",
          "/Users/demo/Pictures/藏图素材/暖色建筑.png",
        ],
  );
  return {
    covers: [...new Set(expanded)].map((path, index) => mockCover(path, index)),
    skippedCount: 0,
  };
}

export async function vaultGenerateDemoCovers(count = 4): Promise<VaultCoverInspectResult> {
  if (isTauriRuntime()) return invoke("vault_generate_demo_covers", { count });
  return {
    covers: Array.from({ length: count }, (_, i) =>
      mockCover(`/demo-covers/pixel-cover-${String(i + 1).padStart(2, "0")}.png`, i),
    ),
    skippedCount: 0,
  };
}

export function vaultMockArtwork(seed: number): string {
  const palettes = [
    ["#3d222a", "#c94d62", "#f3b7aa", "#fff1e8"],
    ["#532b37", "#d8757c", "#f4cc98", "#fff4ea"],
    ["#2e283b", "#9d6b87", "#eeb0a6", "#fff1e8"],
  ];
  const p = palettes[seed % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="${420 - seed * 30}" cy="128" r="108" fill="${p[2]}" opacity=".9"/><path d="M0 276 Q170 ${120 + seed * 24} 360 250 T640 205 V360 H0Z" fill="${p[0]}" opacity=".68"/><path d="M0 316 Q220 212 640 296 V360 H0Z" fill="${p[3]}" opacity=".24"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function vaultHidePayload(
  request: VaultHideRequest,
  onProgress: (event: VaultProgressEvent) => void,
): Promise<VaultHideResult> {
  if (isTauriRuntime()) {
    const channel = new Channel<VaultProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<VaultHideResult>("vault_hide_payload", { request, onProgress: channel });
  }
  onProgress({ stage: "archive", percent: 24, message: "正在压缩归档…" });
  await sleep(180);
  onProgress({ stage: "crypto", percent: 46, message: "正在派生密钥并加密分片…" });
  await sleep(180);
  onProgress({ stage: "embed", percent: 78, message: "正在嵌入像素并保存无损 PNG…" });
  await sleep(200);
  onProgress({ stage: "done", percent: 100, message: "完成" });

  const smallDocument = request.sourcePath.toLowerCase().endsWith(".docx");
  const count = smallDocument ? 1 : 3;
  const shardSpec = smallDocument
    ? [{ w: 384, h: 256, payload: 28_840, fileSize: 108_420, usage: 78.6 }]
    : [
        { w: 1920, h: 1080, payload: 620_000, fileSize: 1_120_000, usage: 79.7 },
        { w: 1920, h: 1080, payload: 580_000, fileSize: 1_080_000, usage: 74.6 },
        { w: 1024, h: 768, payload: 310_000, fileSize: 520_000, usage: 76.9 },
      ];
  const shards = shardSpec.map((item, i) => ({
    path: `/Users/demo/Desktop/像素藏图输出/nebula-pxvault/藏图_${String(i + 1).padStart(3, "0")}of00${count}.png`,
    fileName: `藏图_${String(i + 1).padStart(3, "0")}of00${count}.png`,
    width: item.w,
    height: item.h,
    payloadBytes: item.payload,
    fileSizeBytes: item.fileSize,
    embeddedBytes: item.payload + 112,
    capacityBytes: Math.floor((item.w * item.h * 3 * request.bitsPerChannel) / 8) - 112,
    usagePercent: item.usage,
    psnrDb: 58.4 + i * 0.7,
    thumbnailDataUrl: vaultMockArtwork(i),
    generated: true,
  }));
  const archiveSize = smallDocument ? 28_888 : 1_510_112;
  return {
    outputDir: "/Users/demo/Desktop/像素藏图输出/nebula-pxvault",
    outputImagesTotalBytes: shards.reduce((sum, s) => sum + s.fileSizeBytes, 0),
    archiveSize,
    sourceSize: smallDocument ? 28_672 : 3_320_000,
    uncompressedSize: smallDocument ? 28_672 : 3_320_000,
    compressionRatio: archiveSize / (smallDocument ? 28_672 : 3_320_000),
    fileCount: smallDocument ? 1 : 186,
    dirCount: smallDocument ? 0 : 36,
    skippedSymlinks: 0,
    shardCount: count,
    bitsPerChannel: request.bitsPerChannel,
    averagePsnrDb: 59.1,
    sha256: "6e7a91f3c4d8b02a9e5f174c2d6a803b41e95c10d7f4b628a3c19d50e8b27a6c",
    elapsedMs: 860,
    shards,
  };
}

export async function vaultScanShards(paths: string[]): Promise<VaultShardScanResult> {
  if (isTauriRuntime()) return invoke<VaultShardScanResult>("vault_scan_shards", { paths });
  const shardPaths = Array.from(
    { length: 3 },
    (_, i) =>
      `/Users/demo/Downloads/nebula-pxvault/nebula_pxvault_${String(i + 1).padStart(3, "0")}of003.png`,
  );
  return {
    groups: [
      {
        groupId: "6e7a91f3c4d8b02a9e5f174c2d6a803b",
        shortId: "6e7a91f3",
        shardCount: 3,
        foundCount: 3,
        archiveSize: 1_510_112,
        complete: true,
        foundIndices: [0, 1, 2],
        missingIndices: [],
        paths: shardPaths,
      },
    ],
    scannedImages: paths.length || 3,
    ignoredImages: 0,
    ignoredPaths: [],
  };
}

export async function vaultInspectShards(
  paths: string[],
  password: string,
  onProgress: (event: VaultProgressEvent) => void,
): Promise<VaultInspectResult> {
  if (isTauriRuntime()) {
    const channel = new Channel<VaultProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<VaultInspectResult>("vault_inspect_shards", {
      request: { paths, password },
      onProgress: channel,
    });
  }
  onProgress({ stage: "crypto", percent: 42, message: "正在校验密码并解密分片…" });
  await sleep(260);
  onProgress({ stage: "verify", percent: 94, message: "认证通过，正在读取文件目录…" });
  await sleep(100);
  return {
    sessionId: "vault-preview-session",
    rootName: "nebula-web",
    archiveSize: 1_510_112,
    uncompressedSize: 3_320_000,
    fileCount: 186,
    dirCount: 36,
    skippedSymlinks: 1,
    sha256: "6e7a91f3c4d8b02a9e5f174c2d6a803b41e95c10d7f4b628a3c19d50e8b27a6c",
    entries: [
      { path: "nebula-web/", size: 0, isDir: true },
      { path: "nebula-web/package.json", size: 1240, isDir: false },
      { path: "nebula-web/README.md", size: 4820, isDir: false },
      { path: "nebula-web/.env.example", size: 312, isDir: false },
      { path: "nebula-web/src/main.tsx", size: 820, isDir: false },
      { path: "nebula-web/src/App.tsx", size: 12480, isDir: false },
      { path: "nebula-web/src/lib/crypto.ts", size: 3920, isDir: false },
      { path: "nebula-web/docs/架构说明.md", size: 9400, isDir: false },
    ],
    truncated: true,
    shardCount: 3,
  };
}

export async function vaultExportSession(
  sessionId: string,
  destination: string,
  overwrite: boolean,
): Promise<VaultExtractResult> {
  if (isTauriRuntime()) {
    return invoke<VaultExtractResult>("vault_export_session", {
      sessionId,
      destination,
      overwrite,
    });
  }
  await sleep(180);
  return {
    destination,
    extractedFiles: 186,
    extractedDirs: 36,
    uncompressedSize: 3_320_000,
  };
}

export async function vaultOpenPath(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("vault_open_path", { path });
}

export async function vaultGeneratePassword(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("vault_generate_password");
  }
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%^&*-_=+?",
  ];
  const randomIndex = (max: number) => {
    const limit = Math.floor(4_294_967_296 / max) * max;
    const buffer = new Uint32Array(1);
    do {
      crypto.getRandomValues(buffer);
    } while (buffer[0] >= limit);
    return buffer[0] % max;
  };
  const chars: string[] = [];
  for (const set of sets) {
    for (let i = 0; i < 6; i++) chars.push(set[randomIndex(set.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  const password = chars.join("");
  try {
    await navigator.clipboard.writeText(password);
  } catch {
    // Browser preview still returns the generated password for form autofill.
  }
  return password;
}
