import { describe, expect, it } from "vitest";
import {
  buildVaultTreeRows,
  estimateVaultArchiveBytes,
  formatVaultDiskBytes,
  vaultPasswordStrength,
} from "./vaultFormat";

describe("vault format helpers", () => {
  it("matches macOS Finder decimal file sizes", () => {
    expect(formatVaultDiskBytes(3_750_000)).toBe("3.8 MB");
    expect(formatVaultDiskBytes(112_000)).toBe("112 KB");
  });

  it("separates weak and strong passwords", () => {
    expect(vaultPasswordStrength("123456").score).toBe(1);
    expect(vaultPasswordStrength("correct horse battery staple 2026!").score).toBe(4);
  });

  it("builds directory-first preview trees", () => {
    const rows = buildVaultTreeRows([
      { path: "repo/readme.md", size: 10, isDir: false },
      { path: "repo/src/main.rs", size: 20, isDir: false },
      { path: "repo/src/", size: 0, isDir: true },
    ]);
    expect(rows.map((row) => [row.name, row.depth, row.isDir])).toEqual([
      ["repo", 0, true],
      ["src", 1, true],
      ["main.rs", 2, false],
      ["readme.md", 1, false],
    ]);
  });

  it("accounts for already-compressed document formats", () => {
    expect(estimateVaultArchiveBytes(28_000, "file", "lesson.docx")).toBe(27_720);
  });
});
