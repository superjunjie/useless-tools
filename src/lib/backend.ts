import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createMockItems } from "../data/mock";
import type { ClipboardItem, ClipboardPage, PageQuery } from "../types";
import { buildPage, deriveFavoriteName, normalizeLink } from "./clipboard";

const demoItems = createMockItems();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "操作失败，请稍后再试";
}

export async function getClipboardPage(query: PageQuery): Promise<ClipboardPage> {
  if (!isTauriRuntime()) {
    await delay(140);
    return buildPage(demoItems, query);
  }
  return invoke<ClipboardPage>("get_clipboard_page", {
    category: query.category,
    query: query.query,
    page: query.page,
    pageSize: query.pageSize,
  });
}

export async function setFavorite(
  id: string,
  favorite: boolean,
  name: string | null,
): Promise<ClipboardItem> {
  if (!isTauriRuntime()) {
    await delay(80);
    const item = demoItems.find((entry) => entry.id === id);
    if (!item) throw new Error("这条记录已经不存在了");
    item.favorite = favorite;
    item.favoriteName = favorite ? (name?.trim() || deriveFavoriteName(item)) : null;
    return { ...item };
  }
  return invoke<ClipboardItem>("set_favorite", {
    id,
    favorite,
    name: favorite ? (name?.trim() || null) : null,
  });
}

export async function deleteClipboardItem(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    await delay(80);
    const index = demoItems.findIndex((entry) => entry.id === id);
    if (index >= 0) demoItems.splice(index, 1);
    return;
  }
  await invoke("delete_clipboard_item", { id });
}

export async function copyClipboardItem(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    await delay(60);
    if (!demoItems.some((entry) => entry.id === id)) {
      throw new Error("这条记录已经不存在了");
    }
    return;
  }
  await invoke("copy_clipboard_item", { id });
}

export async function setMonitoring(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    await delay(70);
    return enabled;
  }
  return invoke<boolean>("set_monitoring", { enabled });
}

export async function clearUnfavorited(): Promise<number> {
  if (!isTauriRuntime()) {
    await delay(90);
    const removed = demoItems.filter((item) => !item.favorite);
    for (const item of removed) {
      const index = demoItems.indexOf(item);
      if (index >= 0) demoItems.splice(index, 1);
    }
    return removed.length;
  }
  return invoke<number>("clear_unfavorited");
}

export async function openLink(url: string): Promise<void> {
  const href = normalizeLink(url);
  if (!href) throw new Error("这个链接格式不太对");
  if (!isTauriRuntime()) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }
  await invoke("open_link", { url: href });
}

export async function openDocument(path: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("浏览器预览无法打开本地文件，请在桌面端使用");
  }
  await invoke("open_document", { path });
}

export async function subscribeClipboardUpdates(onUpdate: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => undefined;
  const unlisten = await listen("clipboard-updated", () => onUpdate());
  return unlisten;
}
