import type {
  CategoryCounts,
  CategoryKey,
  ClipboardItem,
  ClipboardKind,
  ClipboardPage,
  PageQuery,
} from "../types";

export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
export const DEFAULT_PAGE_SIZE: number = PAGE_SIZE_OPTIONS[0];

export function emptyCounts(): CategoryCounts {
  return { all: 0, text: 0, link: 0, image: 0, document: 0, favorite: 0 };
}

export function buildCounts(items: ClipboardItem[]): CategoryCounts {
  const counts = emptyCounts();
  counts.all = items.length;
  for (const item of items) {
    counts[item.kind] += 1;
    if (item.favorite) counts.favorite += 1;
  }
  return counts;
}

export function matchesCategory(item: ClipboardItem, category: CategoryKey): boolean {
  if (category === "all") return true;
  if (category === "favorite") return item.favorite;
  return item.kind === category;
}

function matchesQuery(item: ClipboardItem, query: string): boolean {
  if (!query) return true;
  const haystack = [item.content, item.title ?? "", item.favoriteName ?? ""]
    .join("\n")
    .toLocaleLowerCase();
  return haystack.includes(query);
}

export function buildPage(items: ClipboardItem[], queryParams: PageQuery): ClipboardPage {
  const counts = buildCounts(items);
  const normalizedQuery = queryParams.query.trim().toLocaleLowerCase();
  const filtered = items.filter(
    (item) =>
      matchesCategory(item, queryParams.category) && matchesQuery(item, normalizedQuery),
  );
  const pageSize = Math.max(1, queryParams.pageSize);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, queryParams.page), totalPages);
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize).map((item) => ({ ...item })),
    total,
    page,
    pageSize,
    totalPages,
    counts,
  };
}

export function buildPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  const sorted = [...pages]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
  const result: Array<number | "ellipsis"> = [];

  for (const page of sorted) {
    const previous = result[result.length - 1];
    if (typeof previous === "number" && page - previous > 1) {
      result.push("ellipsis");
    }
    result.push(page);
  }
  return result;
}

export function normalizeLink(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  const lower = value.toLocaleLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) return value;
  if (lower.startsWith("www.") && value.length > 4) return `https://${value}`;
  return null;
}

export function getLinkOrigin(raw: string): string | null {
  const href = normalizeLink(raw);
  if (!href) return null;
  try {
    const url = new URL(href);
    return url.origin === "null" ? null : url.origin;
  } catch {
    return null;
  }
}

export function getLinkDomain(raw: string): string | null {
  const href = normalizeLink(raw);
  if (!href) return null;
  try {
    const hostname = new URL(href).hostname.toLocaleLowerCase().replace(/^www\./i, "");
    return hostname || null;
  } catch {
    return null;
  }
}

export function isPdfLink(raw: string): boolean {
  const href = normalizeLink(raw);
  if (!href) return false;
  try {
    return /\.pdf$/i.test(new URL(href).pathname);
  } catch {
    return false;
  }
}

export interface LinkInfo {
  href: string;
  host: string;
  pathLabel: string;
}

export function getLinkInfo(raw: string): LinkInfo | null {
  const href = normalizeLink(raw);
  if (!href) return null;
  try {
    const url = new URL(href);
    let pathLabel = `${url.pathname}${url.search}`;
    if (pathLabel === "/") pathLabel = "";
    try {
      pathLabel = decodeURIComponent(pathLabel);
    } catch {
      // Keep the encoded path if it contains a malformed escape sequence.
    }
    return {
      href,
      host: url.hostname.replace(/^www\./i, ""),
      pathLabel: pathLabel.replace(/\/$/, ""),
    };
  } catch {
    return null;
  }
}

export function fileNameFromPath(path: string): string {
  const normalized = path.trim().replace(/[\\/]+$/, "");
  const chunks = normalized.split(/[\\/]/);
  return chunks[chunks.length - 1] || normalized;
}

export function folderFromPath(path: string): string {
  const normalized = path.trim().replace(/[\\/]+$/, "");
  const index = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  if (index <= 0) return "";
  return normalized.slice(0, index);
}

export function getDocumentPaths(item: ClipboardItem): string[] {
  if (item.kind !== "document") return [];
  return item.content
    .split(/\r?\n/)
    .map((path) => path.trim())
    .filter(Boolean);
}

export type DocumentCategory =
  | "pdf"
  | "word"
  | "spreadsheet"
  | "presentation"
  | "text"
  | "archive"
  | "executable"
  | "code"
  | "image"
  | "design"
  | "video"
  | "audio"
  | "ebook"
  | "database"
  | "font"
  | "generic";

const DOCUMENT_EXTENSIONS: Array<[Exclude<DocumentCategory, "generic">, readonly string[]]> = [
  ["pdf", ["pdf"]],
  ["word", ["doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "pages", "wps"]],
  ["spreadsheet", ["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "csv", "tsv", "ods", "numbers", "et"]],
  ["presentation", ["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "key", "dps"]],
  ["text", ["txt", "text", "md", "markdown", "mdx", "log", "rst", "adoc", "asciidoc", "tex"]],
  ["archive", ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "tbz2", "xz", "txz", "zst", "lz", "lz4", "cab", "arj", "iso", "dmg"]],
  [
    "executable",
    ["exe", "msi", "msix", "msixbundle", "appx", "appxbundle", "com", "bat", "cmd", "scr", "dll", "sys", "ps1", "sh", "bash", "zsh", "fish", "appimage", "apk", "deb", "rpm"],
  ],
  [
    "code",
    [
      "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "pyw", "rb", "php", "java", "kt", "kts", "swift", "go",
      "rs", "c", "h", "cc", "cpp", "cxx", "hpp", "hh", "cs", "fs", "fsx", "vb", "html", "htm", "xhtml", "css",
      "scss", "sass", "less", "styl", "vue", "svelte", "astro", "json", "jsonc", "json5", "yaml", "yml", "toml",
      "xml", "xsd", "xsl", "xslt", "ini", "cfg", "conf", "env", "sql", "graphql", "gql", "proto", "dockerfile",
      "makefile", "cmake", "gradle", "lock",
    ],
  ],
  [
    "image",
    ["png", "jpg", "jpeg", "jfif", "gif", "webp", "bmp", "svg", "ico", "tif", "tiff", "heic", "heif", "avif", "raw", "cr2", "cr3", "nef", "arw", "dng", "orf", "rw2"],
  ],
  ["design", ["psd", "psb", "ai", "eps", "xd", "sketch", "fig", "indd", "indt", "cdr", "afdesign", "afphoto"]],
  ["video", ["mp4", "m4v", "mkv", "mov", "avi", "wmv", "webm", "flv", "f4v", "mpg", "mpeg", "mpe", "3gp", "3g2", "ts", "mts", "m2ts", "vob", "ogv", "rm", "rmvb"]],
  ["audio", ["mp3", "wav", "wave", "flac", "aac", "ogg", "oga", "m4a", "m4b", "wma", "opus", "aiff", "aif", "alac", "mid", "midi", "amr", "ape"]],
  ["ebook", ["epub", "mobi", "azw", "azw3", "fb2", "djvu", "cbz", "cbr"]],
  ["database", ["db", "db3", "sqlite", "sqlite3", "mdb", "accdb", "parquet", "feather", "arrow", "avro"]],
  ["font", ["ttf", "otf", "woff", "woff2", "eot", "fon"]],
];

const DOCUMENT_CATEGORY_BY_EXTENSION = new Map<string, DocumentCategory>(
  DOCUMENT_EXTENSIONS.flatMap(([category, extensions]) =>
    extensions.map((extension) => [extension, category] as const),
  ),
);

export function getDocumentExtension(path: string): string {
  const name = fileNameFromPath(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function getDocumentCategory(path: string): DocumentCategory {
  return DOCUMENT_CATEGORY_BY_EXTENSION.get(getDocumentExtension(path)) ?? "generic";
}

export function truncateText(value: string, maxLength: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function deriveFavoriteName(item: ClipboardItem): string {
  if (item.favoriteName?.trim()) return item.favoriteName.trim();

  switch (item.kind) {
    case "link": {
      const info = getLinkInfo(item.content);
      return info ? truncateText(info.host, 24) : truncateText(item.content, 20);
    }
    case "image": {
      if (item.imageWidth && item.imageHeight) {
        return `图片 · ${item.imageWidth} × ${item.imageHeight}`;
      }
      return "剪贴板图片";
    }
    case "document": {
      const paths = getDocumentPaths(item);
      if (paths.length > 1) return `${truncateText(fileNameFromPath(paths[0]), 18)} 等 ${paths.length} 个文件`;
      return truncateText(fileNameFromPath(paths[0] ?? item.title ?? "文档"), 26);
    }
    default:
      return truncateText(item.content.split(/\r?\n/).find((line) => line.trim()) ?? "", 17) || "未命名收藏";
  }
}

export function excerptForItem(item: ClipboardItem): string {
  if (item.kind === "link") {
    const info = getLinkInfo(item.content);
    return info ? `${info.host}${info.pathLabel}` : item.content;
  }
  if (item.kind === "image") {
    if (item.imageWidth && item.imageHeight) {
      return `图片 · ${item.imageWidth} × ${item.imageHeight}`;
    }
    return "剪贴板图片";
  }
  if (item.kind === "document") {
    return getDocumentPaths(item).map(fileNameFromPath).join("、");
  }
  return truncateText(item.content, 42);
}

export function padNumber(value: number): string {
  return value.toString().padStart(2, "0");
}

export function formatClock(timestamp: number): string {
  const date = new Date(timestamp);
  return `${padNumber(date.getHours())}:${padNumber(date.getMinutes())}`;
}

export function relativeTime(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const current = new Date(now);
  const diff = Math.max(0, now - timestamp);
  if (diff < 45_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))} 分钟前`;

  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);

  if (dayDiff === 0) return `今天 ${formatClock(timestamp)}`;
  if (dayDiff === 1) return `昨天 ${formatClock(timestamp)}`;
  if (date.getFullYear() === current.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function fullTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${formatClock(timestamp)}`;
}

export function formatFileSize(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes < 10 ? kilobytes.toFixed(1) : Math.round(kilobytes)} KB`;
  }
  const megabytes = kilobytes / 1024;
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;
}

export const KIND_LABELS: Record<ClipboardKind, string> = {
  text: "文本",
  link: "链接",
  image: "图片",
  document: "文档",
};
