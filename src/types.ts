export type ClipboardKind = "text" | "link" | "image" | "document";

export type CategoryKey = "all" | ClipboardKind | "favorite";

export interface ClipboardItem {
  id: string;
  kind: ClipboardKind;
  content: string;
  title: string | null;
  source: string;
  createdAt: number;
  favorite: boolean;
  favoriteName: string | null;
  imagePath: string | null;
  thumbnailData?: string | null;
  imageData?: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  fileSize: number | null;
  fileCount: number | null;
  contentHash: string;
}

export interface CategoryCounts {
  all: number;
  text: number;
  link: number;
  image: number;
  document: number;
  favorite: number;
}

export interface ClipboardPage {
  items: ClipboardItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: CategoryCounts;
}

export interface PageQuery {
  category: CategoryKey;
  query: string;
  page: number;
  pageSize: number;
}

export type ToastTone = "success" | "info" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export type ToolKey = "clipboard" | "vault";

export interface VaultCoverInfo {
  path: string;
  name: string;
  width: number;
  height: number;
  capacity1Bit: number;
  capacity2Bit: number;
}

export interface VaultCoverInspectResult {
  covers: VaultCoverInfo[];
  skippedCount: number;
}

export interface VaultSourceInfo {
  path: string;
  name: string;
  size: number;
  kind: "file" | "directory";
  fileCount: number;
}

export interface VaultHideRequest {
  sourcePath: string;
  coverPaths: string[];
  outputDir: string;
  password: string;
  bitsPerChannel: number;
  maxShardMb: number | null;
  kdfProfile: number;
  respectGitignore: boolean;
  includeGit: boolean;
  autoGenerateCovers: boolean;
}

export interface VaultShardOutput {
  path: string;
  fileName: string;
  width: number;
  height: number;
  payloadBytes: number;
  fileSizeBytes: number;
  embeddedBytes: number;
  capacityBytes: number;
  usagePercent: number;
  psnrDb: number;
  thumbnailDataUrl: string;
  generated: boolean;
}

export interface VaultHideResult {
  outputDir: string;
  outputImagesTotalBytes: number;
  archiveSize: number;
  sourceSize: number;
  uncompressedSize: number;
  compressionRatio: number;
  fileCount: number;
  dirCount: number;
  skippedSymlinks: number;
  shardCount: number;
  bitsPerChannel: number;
  averagePsnrDb: number;
  sha256: string;
  elapsedMs: number;
  shards: VaultShardOutput[];
}

export interface VaultShardGroupInfo {
  groupId: string;
  shortId: string;
  shardCount: number;
  foundCount: number;
  archiveSize: number;
  complete: boolean;
  foundIndices: number[];
  missingIndices: number[];
  paths: string[];
}

export interface VaultShardScanResult {
  groups: VaultShardGroupInfo[];
  scannedImages: number;
  ignoredImages: number;
  ignoredPaths: string[];
}

export interface VaultEntryPreview {
  path: string;
  size: number;
  isDir: boolean;
}

export interface VaultInspectResult {
  sessionId: string;
  rootName: string;
  archiveSize: number;
  uncompressedSize: number;
  fileCount: number;
  dirCount: number;
  skippedSymlinks: number;
  sha256: string;
  entries: VaultEntryPreview[];
  truncated: boolean;
  shardCount: number;
}

export interface VaultExtractResult {
  destination: string;
  extractedFiles: number;
  extractedDirs: number;
  uncompressedSize: number;
}

export interface VaultProgressEvent {
  stage: string;
  percent: number;
  message: string;
}
