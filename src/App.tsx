import { useCallback, useEffect, useRef, useState } from "react";
import {
  HiOutlineArrowPath,
  HiOutlineLockClosed,
  HiOutlineMagnifyingGlass,
  HiOutlineTrash,
} from "react-icons/hi2";
import { CategoryTabs } from "./components/CategoryTabs";
import { ClearDialog } from "./components/ClearDialog";
import { ClipboardCard } from "./components/ClipboardCard";
import { DeleteDialog } from "./components/DeleteDialog";
import { EmptyState } from "./components/EmptyState";
import { FavoriteDialog } from "./components/FavoriteDialog";
import { ImagePreviewModal } from "./components/ImagePreviewModal";
import { Pagination } from "./components/Pagination";
import { Sidebar } from "./components/Sidebar";
import { SkeletonList } from "./components/SkeletonList";
import { Toast } from "./components/Toast";
import { Topbar } from "./components/Topbar";
import {
  clearUnfavorited,
  copyClipboardItem,
  deleteClipboardItem,
  errorMessage,
  getClipboardPage,
  getImagePreview,
  openLink,
  setFavorite,
  setMonitoring,
  subscribeClipboardUpdates,
} from "./lib/backend";
import { emptyCounts, truncateText } from "./lib/clipboard";
import type {
  CategoryKey,
  ClipboardItem,
  ClipboardPage,
  ToastMessage,
  ToastTone,
} from "./types";

const PAGE_SIZE_OPTIONS = [6, 10, 15];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

interface FavoriteDialogState {
  item: ClipboardItem;
  mode: "add" | "rename";
}

function getListPeriodLabel(items: ClipboardItem[], now = Date.now()): string {
  if (items.length === 0) return "今天";
  const first = new Date(items[0].createdAt);
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfFirst = new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime();
  const dayDifference = Math.round((startOfToday - startOfFirst) / 86_400_000);

  if (dayDifference <= 0) return "今天";
  if (dayDifference === 1) return "昨天";
  if (first.getFullYear() === today.getFullYear()) {
    return `${first.getMonth() + 1}月${first.getDate()}日`;
  }
  return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日`;
}

function App() {
  const [category, setCategory] = useState<CategoryKey>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [reloadToken, setReloadToken] = useState(0);
  const [data, setData] = useState<ClipboardPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [monitoring, setMonitoringState] = useState(true);
  const [monitoringBusy, setMonitoringBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<ClipboardItem | null>(null);
  const [previewImageData, setPreviewImageData] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [favoriteDialog, setFavoriteDialog] = useState<FavoriteDialogState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClipboardItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const requestSequence = useRef(0);
  const previewRequest = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const copiedTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: ToastTone = "success") => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    const nextToast: ToastMessage = { id: Date.now(), message, tone };
    setToast(nextToast);
    toastTimer.current = window.setTimeout(() => {
      setToast((current) => (current?.id === nextToast.id ? null : current));
    }, 2800);
  }, []);

  const refresh = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const closePreview = useCallback(() => {
    previewRequest.current += 1;
    setPreviewItem(null);
    setPreviewImageData(null);
    setPreviewLoading(false);
  }, []);

  useEffect(() => {
    if (query === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, debouncedQuery]);

  useEffect(() => {
    let cancelled = false;
    const sequence = ++requestSequence.current;
    setLoading(true);

    getClipboardPage({
      category,
      query: debouncedQuery,
      page,
      pageSize,
    })
      .then((result) => {
        if (cancelled || sequence !== requestSequence.current) return;
        setData(result);
        if (result.page !== page) setPage(result.page);
      })
      .catch((error) => {
        if (cancelled || sequence !== requestSequence.current) return;
        showToast(errorMessage(error), "error");
      })
      .finally(() => {
        if (!cancelled && sequence === requestSequence.current) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [category, debouncedQuery, page, pageSize, reloadToken, showToast]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    subscribeClipboardUpdates(() => {
      if (!disposed) refresh();
    })
      .then((cleanup) => {
        if (disposed) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const scrollWorkspaceTop = () => {
    workspaceRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  function handleCategoryChange(nextCategory: CategoryKey) {
    setCategory(nextCategory);
    setPage(1);
    scrollWorkspaceTop();
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollWorkspaceTop();
  }

  function handlePageSizeChange(nextPageSize: number) {
    setPageSize(nextPageSize);
    setPage(1);
    scrollWorkspaceTop();
  }

  function handleResetFilters() {
    setQuery("");
    setDebouncedQuery("");
    setCategory("all");
    setPage(1);
    scrollWorkspaceTop();
  }

  async function handleToggleMonitoring() {
    if (monitoringBusy) return;
    const next = !monitoring;
    setMonitoringBusy(true);
    try {
      const saved = await setMonitoring(next);
      setMonitoringState(saved);
      showToast(saved ? "已恢复自动记录" : "已暂停自动记录", saved ? "success" : "info");
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setMonitoringBusy(false);
    }
  }

  async function handleCopy(item: ClipboardItem) {
    try {
      await copyClipboardItem(item.id);
      setCopiedId(item.id);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopiedId(null), 1800);
      showToast(item.kind === "image" ? "图片已复制，可以直接粘贴" : "已复制回剪贴板");
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }

  const handlePreview = useCallback(
    async (item: ClipboardItem) => {
      const request = ++previewRequest.current;
      setPreviewItem(item);
      if (item.imageData) {
        setPreviewImageData(item.imageData);
        setPreviewLoading(false);
        return;
      }

      setPreviewImageData(null);
      setPreviewLoading(true);
      try {
        const imageData = await getImagePreview(item.id);
        if (request !== previewRequest.current) return;
        setPreviewImageData(imageData);
      } catch (error) {
        if (request !== previewRequest.current) return;
        showToast(errorMessage(error), "error");
      } finally {
        if (request === previewRequest.current) setPreviewLoading(false);
      }
    },
    [showToast],
  );

  async function handleFavoriteAction(item: ClipboardItem) {
    if (!item.favorite) {
      setFavoriteDialog({ item, mode: "add" });
      return;
    }
    try {
      await setFavorite(item.id, false, null);
      showToast("已取消收藏", "info");
      refresh();
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }

  function handleRename(item: ClipboardItem) {
    setFavoriteDialog({ item, mode: "rename" });
  }

  async function handleFavoriteSubmit(name: string) {
    if (!favoriteDialog) return;
    await setFavorite(favoriteDialog.item.id, true, name);
    const wasAdding = favoriteDialog.mode === "add";
    setFavoriteDialog(null);
    showToast(wasAdding ? `已收藏为「${name}」` : "收藏名称已更新");
    refresh();
  }

  async function deleteItem(item: ClipboardItem): Promise<boolean> {
    try {
      await deleteClipboardItem(item.id);
      if (previewItem?.id === item.id) closePreview();
      showToast("已删除这条记录", "info");
      refresh();
      return true;
    } catch (error) {
      showToast(errorMessage(error), "error");
      return false;
    }
  }

  async function handleDeleteRequest(item: ClipboardItem) {
    if (item.favorite) {
      setDeleteTarget(item);
      return;
    }
    await deleteItem(item);
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    const deleted = await deleteItem(deleteTarget);
    if (deleted) setDeleteTarget(null);
    setDeleting(false);
  }

  async function handleClearConfirm() {
    if (clearing) return;
    setClearing(true);
    try {
      const removed = await clearUnfavorited();
      setClearDialogOpen(false);
      if (previewItem && !previewItem.favorite) closePreview();
      showToast(removed > 0 ? `已清空 ${removed} 条未收藏记录` : "没有需要清理的记录", "info");
      refresh();
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setClearing(false);
    }
  }

  async function handleOpenLink(item: ClipboardItem) {
    try {
      await openLink(item.content);
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }

  const counts = data?.counts ?? emptyCounts();
  const items = data?.items ?? [];
  const isRefreshing = loading && data !== null;
  const hasQuery = debouncedQuery.trim().length > 0;
  const unfavoritedCount = Math.max(0, counts.all - counts.favorite);
  const listPeriod = getListPeriodLabel(items);
  return (
    <div className="app-shell">
      <Sidebar total={counts.all} />

      <main className="workspace" ref={workspaceRef}>
        <div className="window-drag-strip" data-tauri-drag-region aria-hidden="true" />
        <Topbar
          monitoring={monitoring}
          monitoringBusy={monitoringBusy}
          onToggleMonitoring={handleToggleMonitoring}
        />

        <section className="content-panel" aria-label="剪贴板历史列表">
          <div className="toolbar-row">
            <CategoryTabs active={category} counts={counts} onChange={handleCategoryChange} />
            <div className="toolbar-actions">
              <label className="search-box" htmlFor="clipboard-search">
                <HiOutlineMagnifyingGlass aria-hidden="true" />
                <input
                  id="clipboard-search"
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜文字、链接或「图片」…"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="搜索剪贴板历史"
                />
                {query && (
                  <button
                    className="search-clear"
                    type="button"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                    aria-label="清空搜索"
                  >
                    ×
                  </button>
                )}
              </label>
              <button
                className="clear-button"
                type="button"
                onClick={() => setClearDialogOpen(true)}
                disabled={unfavoritedCount <= 0}
                title={unfavoritedCount > 0 ? "删除全部未收藏记录" : "没有可清理的未收藏记录"}
              >
                <HiOutlineTrash aria-hidden="true" />
                清空未收藏
              </button>
            </div>
          </div>

          <div className="list-heading">
            <div className="list-heading-main">
              <h2>{hasQuery ? "搜索结果" : listPeriod}</h2>
              <p>
                本页 <strong>{items.length}</strong> 条 <i aria-hidden="true">/</i> 共{" "}
                <strong>{data?.total ?? 0}</strong> 条
                {hasQuery ? ` · “${truncateText(debouncedQuery.trim(), 18)}”` : ""}
              </p>
            </div>
            <div className="list-heading-status">
              <span className={`sync-indicator ${isRefreshing ? "is-syncing" : ""}`}>
                <HiOutlineArrowPath aria-hidden="true" />
                {isRefreshing ? "正在同步" : "已是最新"}
              </span>
              <span className="status-separator" aria-hidden="true" />
              <span>
                <HiOutlineLockClosed aria-hidden="true" />
                仅存本机
              </span>
            </div>
          </div>

          <div className={`clipboard-content ${isRefreshing ? "is-refreshing" : ""}`}>
            {!data ? (
              loading ? (
                <SkeletonList />
              ) : (
                <EmptyState
                  category={category}
                  query={debouncedQuery}
                  onReset={handleResetFilters}
                />
              )
            ) : items.length === 0 ? (
              <EmptyState
                category={category}
                query={debouncedQuery}
                onReset={handleResetFilters}
              />
            ) : (
              <div
                className="clip-list"
                key={`${category}-${debouncedQuery}-${pageSize}-${data.page}`}
              >
                {items.map((item) => (
                  <ClipboardCard
                    key={item.id}
                    item={item}
                    copied={copiedId === item.id}
                    onCopy={handleCopy}
                    onFavorite={handleFavoriteAction}
                    onRename={handleRename}
                    onDelete={handleDeleteRequest}
                    onPreview={handlePreview}
                    onOpenLink={handleOpenLink}
                  />
                ))}
              </div>
            )}
          </div>

          {data && data.total > 0 && (
            <div className="pagination-dock">
              <Pagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                pageSize={data.pageSize}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                onChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
              />
            </div>
          )}
        </section>
      </main>

      {favoriteDialog && (
        <FavoriteDialog
          key={`${favoriteDialog.mode}-${favoriteDialog.item.id}`}
          item={favoriteDialog.item}
          mode={favoriteDialog.mode}
          onCancel={() => setFavoriteDialog(null)}
          onSubmit={handleFavoriteSubmit}
        />
      )}

      {deleteTarget && (
        <DeleteDialog
          item={deleteTarget}
          deleting={deleting}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null);
          }}
          onConfirm={handleDeleteConfirm}
        />
      )}

      {clearDialogOpen && (
        <ClearDialog
          count={unfavoritedCount}
          favoriteCount={counts.favorite}
          clearing={clearing}
          onCancel={() => {
            if (!clearing) setClearDialogOpen(false);
          }}
          onConfirm={handleClearConfirm}
        />
      )}

      {previewItem && (
        <ImagePreviewModal
          item={previewItem}
          imageData={previewImageData}
          loading={previewLoading}
          copied={copiedId === previewItem.id}
          onClose={closePreview}
          onCopy={handleCopy}
        />
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default App;
