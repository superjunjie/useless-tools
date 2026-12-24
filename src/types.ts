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
