import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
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
import { WindowControls } from "./components/WindowControls";
import { PixelVaultPage } from "./components/vault/PixelVaultPage";
import {
  captureMobileClipboard,
  clearUnfavorited,
  copyClipboardItem,
  deleteClipboardItem,
  errorMessage,
  getClipboardPage,
  getImagePreview,
  isAndroidRuntime,
  openPdfInBrowser,
  openLink,
  setFavorite,
  setMonitoring,
  subscribeClipboardUpdates,
} from "./lib/backend";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  emptyCounts,
  truncateText,
} from "./lib/clipboard";
import type {
  CategoryKey,
  ClipboardItem,
  ClipboardPage,
  ToastMessage,
  ToastTone,
  ToolKey,
} from "./types";

type ListMotion = "fade" | "next" | "prev";
type ListPhase = "idle" | "exiting" | "waiting" | "entering";

const CATEGORY_ORDER: CategoryKey[] = [
  "all",
  "favorite",
  "text",
  "link",
  "image",
  "document",
];
const FILTER_EXIT_MS = 170;
const FILTER_ENTER_LOCK_MS = 360;
const MOBILE_FETCH_SIZE = 5000;
const MOBILE_CARD_HEIGHT = 148;
const MOBILE_CARD_GAP = 10;
const MOBILE_VIRTUAL_OVERSCAN = 4;
const MOBILE_MEDIA_QUERY = "(max-width: 760px)";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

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
  const [activeTool, setActiveTool] = useState<ToolKey>("clipboard");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [tabSelection, setTabSelection] = useState<CategoryKey>("all");
  const [listPhase, setListPhase] = useState<ListPhase>("idle");
  const [exitMotion, setExitMotion] = useState<"next" | "prev">("next");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [reloadToken, setReloadToken] = useState(0);
  const [data, setData] = useState<ClipboardPage | null>(null);
  const [dataKey, setDataKey] = useState("");
  const [listMotion, setListMotion] = useState<ListMotion>("fade");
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
  const [mobileSyncing, setMobileSyncing] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [listViewportHeight, setListViewportHeight] = useState(600);
  const androidRuntime = isAndroidRuntime();
  const narrowViewport = useMediaQuery(MOBILE_MEDIA_QUERY);
  const mobileList = androidRuntime || narrowViewport;

  const searchInputRef = useRef<HTMLInputElement>(null);
  const listViewportRef = useRef<HTMLDivElement>(null);
  const pendingMotionRef = useRef<ListMotion>("fade");
  const pendingCategoryRef = useRef<CategoryKey | null>(null);
  const previousCategoryRef = useRef<CategoryKey>("all");
  const listPhaseRef = useRef<ListPhase>("idle");
  const transitionTimerRef = useRef<number | null>(null);
  const requestSequence = useRef(0);
  const previewRequest = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const mobileSyncBusy = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const swipeSuppressClickRef = useRef(false);
  const swipeGuardTimer = useRef<number | null>(null);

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

  const handleMobileClipboardSync = useCallback(
    async (manual = false) => {
      if (!androidRuntime || mobileSyncBusy.current) return;
      mobileSyncBusy.current = true;
      if (manual) setMobileSyncing(true);
      try {
        const captured = await captureMobileClipboard();
        if (captured) refresh();
        if (manual) {
          showToast(
            captured ? "已读取系统剪贴板并收录" : "剪贴板没有新的内容",
            captured ? "success" : "info",
          );
        }
      } catch (error) {
        if (manual) showToast(errorMessage(error), "error");
      } finally {
        mobileSyncBusy.current = false;
        if (manual) setMobileSyncing(false);
      }
    },
    [androidRuntime, refresh, showToast],
  );

  useEffect(() => {
    if (!androidRuntime) return;
    void handleMobileClipboardSync();
    const handleResume = () => {
      if (document.visibilityState === "visible") {
        void handleMobileClipboardSync();
      }
    };
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    return () => {
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
    };
  }, [androidRuntime, handleMobileClipboardSync]);

  function handleSyncClipboardRequest() {
    if (!monitoring) {
      showToast("自动记录已暂停，开启后再读取剪贴板", "info");
      return;
    }
    void handleMobileClipboardSync(true);
  }

  useEffect(() => {
    const element = listViewportRef.current;
    if (!element) return;
    const update = () => {
      setListViewportHeight(element.clientHeight || window.innerHeight);
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mobileList]);

  function updateListPhase(nextPhase: ListPhase) {
    listPhaseRef.current = nextPhase;
    setListPhase(nextPhase);
  }

  useEffect(() => {
    if (query === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      pendingMotionRef.current = "fade";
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
      page: mobileList ? 1 : page,
      pageSize: mobileList ? MOBILE_FETCH_SIZE : pageSize,
    })
      .then((result) => {
        if (cancelled || sequence !== requestSequence.current) return;
        setData(result);
        setDataKey(JSON.stringify([category, debouncedQuery, result.pageSize, result.page]));
        setListMotion(pendingMotionRef.current);
        if (listPhaseRef.current === "waiting") {
          updateListPhase("entering");
          if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
          transitionTimerRef.current = window.setTimeout(() => {
            if (listPhaseRef.current === "entering") updateListPhase("idle");
          }, FILTER_ENTER_LOCK_MS);
        }
        if (!mobileList && result.page !== page) setPage(result.page);
      })
      .catch((error) => {
        if (cancelled || sequence !== requestSequence.current) return;
        if (listPhaseRef.current === "waiting") {
          pendingCategoryRef.current = null;
          setTabSelection(previousCategoryRef.current);
          updateListPhase("idle");
        }
        showToast(errorMessage(error), "error");
      })
      .finally(() => {
        if (!cancelled && sequence === requestSequence.current) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [category, debouncedQuery, mobileList, page, pageSize, reloadToken, showToast]);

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
      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
      if (swipeGuardTimer.current) window.clearTimeout(swipeGuardTimer.current);
    },
    [],
  );

  const scrollListToTop = (instant = false) => {
    setScrollTop(0);
    listViewportRef.current?.scrollTo({
      top: 0,
      behavior: instant ? "auto" : "smooth",
    });
  };

  function handleCategoryChange(nextCategory: CategoryKey) {
    if (listPhaseRef.current === "exiting" || listPhaseRef.current === "waiting") return;
    if (nextCategory === tabSelection) return;

    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }

    const fromIndex = CATEGORY_ORDER.indexOf(category);
    const toIndex = CATEGORY_ORDER.indexOf(nextCategory);
    const direction = toIndex >= fromIndex ? "next" : "prev";
    pendingMotionRef.current = direction;
    setExitMotion(direction);
    previousCategoryRef.current = category;
    pendingCategoryRef.current = nextCategory;
    setTabSelection(nextCategory);

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      pendingCategoryRef.current = null;
      updateListPhase("idle");
      setCategory(nextCategory);
      setPage(1);
      scrollListToTop(true);
      return;
    }

    updateListPhase("exiting");
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null;
      const targetCategory = pendingCategoryRef.current;
      pendingCategoryRef.current = null;
      if (!targetCategory) {
        updateListPhase("idle");
        return;
      }
      updateListPhase("waiting");
      setCategory(targetCategory);
      setPage(1);
      scrollListToTop(true);
    }, FILTER_EXIT_MS);
  }

  function handlePageChange(nextPage: number) {
    pendingMotionRef.current = nextPage > page ? "next" : nextPage < page ? "prev" : "fade";
    setPage(nextPage);
    scrollListToTop();
  }

  function handlePageSizeChange(nextPageSize: number) {
    pendingMotionRef.current = "fade";
    setPageSize(nextPageSize);
    setPage(1);
    scrollListToTop();
  }

  function handleResetFilters() {
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    pendingCategoryRef.current = null;
    updateListPhase("idle");
    pendingMotionRef.current = "fade";
    setQuery("");
    setDebouncedQuery("");
    setTabSelection("all");
    setCategory("all");
    setPage(1);
    scrollListToTop();
  }

  async function handleToggleMonitoring() {
    if (monitoringBusy) return;
    const next = !monitoring;
    setMonitoringBusy(true);
    try {
      const saved = await setMonitoring(next);
      setMonitoringState(saved);
      showToast(saved ? "已恢复自动记录" : "已暂停自动记录", saved ? "success" : "info");
      if (saved && androidRuntime) void handleMobileClipboardSync();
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

  async function handleOpenPdf(path: string) {
    try {
      await openPdfInBrowser(path);
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }

  function handleContentTouchStart(event: ReactTouchEvent<HTMLElement>) {
    if (event.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        ".toolbar-row, .pagination-dock, .category-tabs, .modal-backdrop, .page-size-menu, .page-size-backdrop, input, textarea, select, button",
      )
    ) {
      swipeStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY, at: Date.now() };
  }

  function handleContentTouchEnd(event: ReactTouchEvent<HTMLElement>) {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const elapsed = Date.now() - start.at;
    if (elapsed > 700 || Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;

    const currentIndex = CATEGORY_ORDER.indexOf(tabSelection);
    const nextIndex = currentIndex + (dx < 0 ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= CATEGORY_ORDER.length) return;

    swipeSuppressClickRef.current = true;
    if (swipeGuardTimer.current) window.clearTimeout(swipeGuardTimer.current);
    swipeGuardTimer.current = window.setTimeout(() => {
      swipeSuppressClickRef.current = false;
      swipeGuardTimer.current = null;
    }, 450);
    handleCategoryChange(CATEGORY_ORDER[nextIndex]);
  }

  function handleContentClickCapture(event: ReactMouseEvent<HTMLElement>) {
    if (!swipeSuppressClickRef.current) return;
    swipeSuppressClickRef.current = false;
    if (swipeGuardTimer.current) {
      window.clearTimeout(swipeGuardTimer.current);
      swipeGuardTimer.current = null;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  const counts = data?.counts ?? emptyCounts();
  const items = data?.items ?? [];
  const isRefreshing = loading && data !== null;
  const hasQuery = debouncedQuery.trim().length > 0;
  const unfavoritedCount = Math.max(0, counts.all - counts.favorite);
  const listPeriod = getListPeriodLabel(items);

  const virtualStride = MOBILE_CARD_HEIGHT + MOBILE_CARD_GAP;
  const virtualTotalHeight =
    items.length > 0
      ? items.length * MOBILE_CARD_HEIGHT + (items.length - 1) * MOBILE_CARD_GAP
      : 0;
  const maxScrollTop = Math.max(0, virtualTotalHeight - listViewportHeight);
  const clampedScrollTop = Math.min(Math.max(scrollTop, 0), maxScrollTop);
  const virtualStart = Math.max(
    0,
    Math.floor(clampedScrollTop / virtualStride) - MOBILE_VIRTUAL_OVERSCAN,
  );
  const virtualEnd = Math.min(
    items.length,
    Math.ceil((clampedScrollTop + Math.max(listViewportHeight, 1)) / virtualStride) +
      MOBILE_VIRTUAL_OVERSCAN,
  );
  const virtualItems = items.slice(virtualStart, virtualEnd);

  function renderClipboardCard(item: ClipboardItem) {
    return (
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
        onOpenPdf={handleOpenPdf}
      />
    );
  }

  return (
    <div className="app-shell">
      <WindowControls />
      <Sidebar
        total={counts.all}
        mobile={androidRuntime}
        activeTool={activeTool}
        onSelectTool={setActiveTool}
      />

      <main className="workspace">
        {activeTool !== "vault" || androidRuntime ? (
          <>
        <Topbar
          monitoring={monitoring}
          monitoringBusy={monitoringBusy}
          onToggleMonitoring={handleToggleMonitoring}
          mobile={androidRuntime}
          syncing={mobileSyncing}
          onSyncClipboard={handleSyncClipboardRequest}
        />

        <section
          className="content-panel"
          aria-label="剪贴板历史列表"
          onTouchStart={handleContentTouchStart}
          onTouchEnd={handleContentTouchEnd}
          onTouchCancel={() => {
            swipeStartRef.current = null;
          }}
          onClickCapture={handleContentClickCapture}
        >
          <div className="toolbar-row">
            <CategoryTabs
              active={tabSelection}
              counts={counts}
              onChange={handleCategoryChange}
            />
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
                  autoCapitalize="off"
                  autoCorrect="off"
                  enterKeyHint="search"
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
                aria-disabled={unfavoritedCount <= 0}
                onClick={() => {
                  if (unfavoritedCount <= 0) {
                    showToast("没有可清理的未收藏记录", "info");
                    return;
                  }
                  setClearDialogOpen(true);
                }}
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
                {mobileList ? (
                  <>
                    共 <strong>{data?.total ?? 0}</strong> 条
                  </>
                ) : (
                  <>
                    本页 <strong>{items.length}</strong> 条 <i aria-hidden="true">/</i> 共{" "}
                    <strong>{data?.total ?? 0}</strong> 条
                  </>
                )}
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

          <div
            className={`clipboard-content ${isRefreshing ? "is-refreshing" : ""}`}
            ref={listViewportRef}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            {!data ? (
              loading ? (
                <SkeletonList />
              ) : (
                <EmptyState
                  category={category}
                  query={debouncedQuery}
                  onReset={handleResetFilters}
                  mobile={mobileList}
                  onSyncClipboard={androidRuntime ? handleSyncClipboardRequest : undefined}
                />
              )
            ) : items.length === 0 ? (
              <EmptyState
                category={category}
                query={debouncedQuery}
                onReset={handleResetFilters}
                mobile={mobileList}
                onSyncClipboard={androidRuntime ? handleSyncClipboardRequest : undefined}
              />
            ) : mobileList ? (
              <div
                className={`clip-list clip-list--virtual ${
                  listPhase === "exiting" || listPhase === "waiting"
                    ? `clip-list--exit-${exitMotion}`
                    : `clip-list--enter-${listMotion}`
                }`}
                key={dataKey}
                style={{ height: `${virtualTotalHeight}px` }}
              >
                {virtualItems.map((item, index) => (
                  <div
                    className="clip-virtual-row"
                    key={item.id}
                    style={{
                      transform: `translateY(${(virtualStart + index) * virtualStride}px)`,
                    }}
                  >
                    {renderClipboardCard(item)}
                  </div>
                ))}
              </div>
            ) : (
              <div
                className={`clip-list ${
                  listPhase === "exiting" || listPhase === "waiting"
                    ? `clip-list--exit-${exitMotion}`
                    : `clip-list--enter-${listMotion}`
                }`}
                key={dataKey}
              >
                {items.map(renderClipboardCard)}
              </div>
            )}
          </div>

          {!mobileList && data && data.total > 0 && (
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
          </>
        ) : (
          <PixelVaultPage onNotify={showToast} />
        )}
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
