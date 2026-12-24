import { describe, expect, it } from "vitest";
import { createMockItems } from "../data/mock";
import {
  buildCounts,
  buildPage,
  buildPageNumbers,
  deriveFavoriteName,
  fileNameFromPath,
  formatFileSize,
  getLinkInfo,
  normalizeLink,
  relativeTime,
} from "./clipboard";

describe("clipboard helpers", () => {
  it("normalizes web links and rejects unsupported schemes", () => {
    expect(normalizeLink("https://tauri.app/start/")).toBe("https://tauri.app/start/");
    expect(normalizeLink(" www.example.com/a ")).toBe("https://www.example.com/a");
    expect(normalizeLink("javascript:alert(1)")).toBeNull();
    expect(normalizeLink("https://example.com/has space")).toBeNull();
  });

  it("builds link information for card display", () => {
    expect(getLinkInfo("https://www.figma.com/community/file/123")).toEqual({
      href: "https://www.figma.com/community/file/123",
      host: "figma.com",
      pathLabel: "/community/file/123",
    });
    expect(getLinkInfo("not-a-link")).toBeNull();
  });

  it("extracts file names on POSIX and Windows paths", () => {
    expect(fileNameFromPath("/Users/demo/Documents/路线图.pdf")).toBe("路线图.pdf");
    expect(fileNameFromPath("C:\\Users\\demo\\合同.docx")).toBe("合同.docx");
  });

  it("derives readable default favorite names", () => {
    const items = createMockItems(1_800_000_000_000);
    expect(deriveFavoriteName(items[0])).toBe("github.com");
    expect(deriveFavoriteName({ ...items[1], favoriteName: null })).toBe("图片 · 900 × 600");
    expect(deriveFavoriteName(items[2])).toBe("没什么大用，但真的很好用。");
    expect(deriveFavoriteName({ ...items[3], favoriteName: null })).toBe("Q4 产品路线图.pdf");
  });

  it("formats relative times in Chinese", () => {
    const now = new Date(2026, 11, 23, 15, 30, 0).getTime();
    expect(relativeTime(now - 20_000, now)).toBe("刚刚");
    expect(relativeTime(now - 12 * 60_000, now)).toBe("12 分钟前");
    expect(relativeTime(new Date(2026, 11, 23, 9, 5, 0).getTime(), now)).toBe("今天 09:05");
    expect(relativeTime(new Date(2026, 11, 22, 21, 8, 0).getTime(), now)).toBe("昨天 21:08");
    expect(relativeTime(new Date(2026, 10, 2, 10, 0, 0).getTime(), now)).toBe("11月2日");
  });

  it("formats image file sizes without px labels", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(196_608)).toBe("192 KB");
    expect(formatFileSize(251_904)).toBe("246 KB");
    expect(formatFileSize(2_516_582)).toBe("2.4 MB");
    expect(formatFileSize(15_728_640)).toBe("15 MB");
    expect(formatFileSize(null)).toBe("");
  });
});

describe("clipboard pagination", () => {
  const items = createMockItems(1_800_000_000_000);

  it("counts every category and favorites", () => {
    const counts = buildCounts(items);
    expect(counts).toEqual({
      all: 24,
      text: 9,
      link: 6,
      image: 5,
      document: 4,
      favorite: 4,
    });
  });

  it("filters, searches and paginates records", () => {
    const page = buildPage(items, {
      category: "all",
      query: "",
      page: 2,
      pageSize: 6,
    });
    expect(page.total).toBe(24);
    expect(page.totalPages).toBe(4);
    expect(page.items).toHaveLength(6);
    expect(page.items[0].id).toBe("demo-07");

    const favorites = buildPage(items, {
      category: "favorite",
      query: "",
      page: 1,
      pageSize: 6,
    });
    expect(favorites.total).toBe(4);
    expect(favorites.items.every((item) => item.favorite)).toBe(true);

    const links = buildPage(items, {
      category: "link",
      query: "TAURI",
      page: 1,
      pageSize: 6,
    });
    expect(links.total).toBe(1);
    expect(links.items[0].id).toBe("demo-13");
  });

  it("clamps an out-of-range page", () => {
    const page = buildPage(items, {
      category: "text",
      query: "",
      page: 99,
      pageSize: 6,
    });
    expect(page.totalPages).toBe(2);
    expect(page.page).toBe(2);
    expect(page.items).toHaveLength(3);
  });

  it("builds compact page numbers with ellipses", () => {
    expect(buildPageNumbers(1, 4)).toEqual([1, 2, 3, 4]);
    expect(buildPageNumbers(1, 12)).toEqual([1, 2, "ellipsis", 12]);
    expect(buildPageNumbers(6, 12)).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 12]);
    expect(buildPageNumbers(12, 12)).toEqual([1, "ellipsis", 11, 12]);
  });
});
