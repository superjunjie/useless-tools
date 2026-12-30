#!/usr/bin/env node
/**
 * Dependency-free UI smoke test using Chrome DevTools Protocol.
 * Start `pnpm dev` first, then run `node scripts/ui-smoke.mjs`.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP_URL = process.env.APP_URL ?? "http://127.0.0.1:1420/";
const CHROME =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEBUG_PORT = 9333;
const PROFILE_DIR = join(tmpdir(), `useless-tools-ui-smoke-${process.pid}`);
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? tmpdir();

if (!existsSync(CHROME)) {
  throw new Error(`Chrome was not found at ${CHROME}. Set CHROME_PATH to run the smoke test.`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(PROFILE_DIR, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    "--window-size=1360,880",
    "--force-device-scale-factor=1",
    "about:blank",
  ],
  { stdio: "ignore" },
);

let socket;
let nextId = 1;
const pending = new Map();
const runtimeErrors = [];

async function getTarget() {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      // Chrome is still starting.
    }
    await sleep(120);
  }
  throw new Error("Chrome DevTools endpoint did not become ready");
}

function cdp(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, method });
  });
}

async function evaluate(expression) {
  const response = await cdp("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (response.exceptionDetails) {
    const description =
      response.exceptionDetails.exception?.description ??
      response.exceptionDetails.text ??
      "Unknown evaluation error";
    throw new Error(`Evaluation failed: ${description}\n${expression}`);
  }
  return response.result?.value;
}

async function waitFor(expression, description, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ok = await evaluate(`Boolean(${expression})`);
    if (ok) return;
    await sleep(70);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function setInput(selector, value) {
  const missingMessage = JSON.stringify(`Input not found: ${selector}`);
  return evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error(${missingMessage});
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return element.value;
  })()`);
}

function clickByText(selector, text) {
  const missingMessage = JSON.stringify(`Element not found: ${selector} / ${text}`);
  return evaluate(`(() => {
    const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((candidate) => candidate.textContent.replace(/\\s+/g, " ").trim().includes(${JSON.stringify(text)}));
    if (!element) throw new Error(${missingMessage});
    element.click();
    return true;
  })()`);
}

function click(selector) {
  const missingMessage = JSON.stringify(`Element not found: ${selector}`);
  return evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error(${missingMessage});
    element.click();
    return true;
  })()`);
}

async function choosePageSize(value) {
  await click(".page-size-trigger");
  await waitFor(
    `Boolean(document.querySelector('.page-size-option[data-value="${value}"]'))`,
    `page size option ${value}`,
  );
  await click(`.page-size-option[data-value="${value}"]`);
  await waitFor(`!document.querySelector(".page-size-menu")`, "page size menu to close");
}

async function screenshot(fileName) {
  const result = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });
  const path = join(SCREENSHOT_DIR, fileName);
  writeFileSync(path, Buffer.from(result.data, "base64"));
  return path;
}

async function repoScreenshot(fileName, format = "png") {
  const result = await cdp("Page.captureScreenshot", {
    format,
    captureBeyondViewport: false,
  });
  const path = join("docs", "images", fileName);
  writeFileSync(path, Buffer.from(result.data, "base64"));
  console.log("Feature screenshot:", path);
}

function count(selector) {
  return evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
}

function text(selector) {
  return evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, " ").trim() ?? ""`);
}

async function main() {
  const target = await getTarget();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("DevTools WebSocket failed")), {
      once: true,
    });
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) {
        entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      } else {
        entry.resolve(message.result);
      }
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      runtimeErrors.push(message.params.exceptionDetails.text ?? "Uncaught exception");
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      runtimeErrors.push(
        message.params.args.map((argument) => argument.value ?? argument.description).join(" "),
      );
    }
  });

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1360,
    height: 880,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", { url: APP_URL });

  await waitFor(
    `document.querySelectorAll(".clip-card").length === 10 &&
     document.querySelector(".pagination-summary")?.textContent.includes("1–10")`,
    "initial clipboard page",
  );
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterFade",
    "initial list should use the fade-in motion",
  );
  assert(
    (await text(".topbar h1")) === "你复制过的，都在这儿。",
    "hero heading should match the reference",
  );
  assert((await count(".category-tab")) === 6, "should render six category tabs");
  assert((await text(".sidebar .brand-name")) === "莓用良品", "brand name should be visible");
  assert((await text(".sidebar .sidebar-nav")).includes("剪贴板"), "clipboard nav should exist");
  assert(
    !((await text(".sidebar")).includes("首页") || (await text(".sidebar")).includes("钉钉")),
    "sidebar should not include 首页 or 钉钉弹幕",
  );
  assert(
    !(await text(".sidebar")).includes("更多顺手的小工具"),
    "sidebar note should be removed",
  );
  const shortcutKeys = await evaluate(
    `[...document.querySelectorAll(".shortcut-keys kbd")].map((key) => key.textContent.trim()).join(" ")`,
  );
  assert(
    shortcutKeys === (process.platform === "darwin" ? "⌘ ⇧ V" : "Ctrl Shift V"),
    `shortcut hint should be updated, got ${shortcutKeys}`,
  );
  const logoBackground = await evaluate(
    `getComputedStyle(document.querySelector(".brand-logo-wrap")).backgroundColor`,
  );
  assert(
    logoBackground === "rgba(0, 0, 0, 0)" || logoBackground === "transparent",
    `brand logo wrapper should be transparent, got ${logoBackground}`,
  );
  assert(
    (await count('.clip-card--document button[aria-label="在浏览器中打开 PDF"]')) > 0,
    "PDF document cards should expose an open-in-browser action",
  );
  await sleep(650);
  console.log("Screenshots:", await screenshot("useless-tools-home.png"));
  await repoScreenshot("app.jpg", "jpeg");

  // Image category + preview dialog.
  await clickByText(".category-tab", "图片");
  assert(
    (await evaluate(
      `document.querySelector(".clip-list")?.classList.contains("clip-list--exit-next") &&
       getComputedStyle(document.querySelector(".clip-list")).animationName === "listExitNext"`,
    )) === true,
    "switching to a later tab should move the old list out to the left first",
  );
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 5 &&
     document.querySelector(".toolbar-count, .list-heading-main p")?.textContent.includes("共 5 条")`,
    "image category",
  );
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterNext",
    "category switch should move the next filtered list in from the right",
  );
  await click(".clip-card .clip-media-button");
  await waitFor(`Boolean(document.querySelector(".image-preview-dialog"))`, "image preview modal");
  await waitFor(
    `document.querySelector(".image-preview-stage img")?.naturalWidth === 900`,
    "preview image to load",
  );
  const previewMeta = await text(".image-preview-meta");
  assert(previewMeta.includes("900 × 600"), `preview should show dimensions, got ${previewMeta}`);
  assert(previewMeta.includes("246 KB"), `preview should show file size, got ${previewMeta}`);
  assert(!previewMeta.includes("px"), `preview should not contain px, got ${previewMeta}`);
  await sleep(320);
  console.log("Screenshots:", await screenshot("useless-tools-image-preview.png"));
  await click(".preview-close");
  await waitFor(`!document.querySelector(".image-preview-dialog")`, "preview modal to close");

  // Favorites tab and back to all.
  await clickByText(".category-tab", "收藏");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 4 &&
     document.querySelector(".list-heading-main p")?.textContent.includes("共 4 条")`,
    "favorite category",
  );
  assert(
    (await evaluate(
      `[...document.querySelectorAll(".clip-card")].every((card) =>
         card.querySelector(".favorite-title-star") && card.querySelector(".clip-title--favorite"))`,
    )) === true,
    "favorite names should replace original titles in favorites tab",
  );
  await clickByText(".category-tab", "全部");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 10 &&
     document.querySelector(".category-tab.is-active")?.textContent.includes("全部") &&
     Boolean(document.querySelector('.clip-card button[aria-label="收藏"]'))`,
    "all category",
  );
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterPrev",
    "switching back to an earlier tab should move the filtered list in from the left",
  );

  // Favorite with custom name.
  await click('.clip-card button[aria-label="收藏"]');
  await waitFor(`Boolean(document.querySelector(".favorite-dialog"))`, "favorite dialog");
  await setInput("#favorite-name", "项目主页");
  await sleep(280);
  console.log("Screenshots:", await screenshot("useless-tools-favorite-dialog.png"));
  await click(".favorite-dialog button[type=submit]");
  await waitFor(
    `!document.querySelector(".favorite-dialog") &&
     document.querySelector(".clip-card .clip-title--favorite")?.textContent.includes("项目主页") &&
     !document.querySelector(".favorite-pill")`,
    "favorite to be saved",
  );
  assert(
    (await evaluate(`document.querySelector(".clip-card .clip-title")?.textContent`)) === "项目主页",
    "favorite name should replace the original card title",
  );
  assert(
    (await text('.category-tab[aria-selected="true"] .category-count')) === "24",
    "all count stays 24",
  );
  const favoriteCount = await evaluate(
    `[...document.querySelectorAll(".category-tab")].find((tab) => tab.textContent.includes("收藏"))?.querySelector(".category-count")?.textContent.trim()`,
  );
  assert(favoriteCount === "5", `favorite count should be 5, got ${favoriteCount}`);
  const categoryLabels = await evaluate(
    `[...document.querySelectorAll(".category-tab")].map((tab) => tab.querySelector("span")?.textContent.trim())`,
  );
  assert(
    JSON.stringify(categoryLabels) ===
      JSON.stringify(["全部", "收藏", "文本", "链接", "图片", "文档"]),
    `favorite tab should follow the all tab, got ${JSON.stringify(categoryLabels)}`,
  );

  // Rename favorite from the action button.
  await click('.clip-card button[aria-label="修改收藏名称"]');
  await waitFor(`Boolean(document.querySelector(".favorite-dialog"))`, "rename dialog");
  assert(
    (await evaluate(`document.querySelector("#favorite-name").value`)) === "项目主页",
    "rename dialog should be prefilled",
  );
  await setInput("#favorite-name", "uselessTools 仓库");
  await click(".favorite-dialog button[type=submit]");
  await waitFor(
    `document.querySelector(".clip-card .clip-title--favorite")?.textContent.includes("uselessTools 仓库") &&
     !document.querySelector(".favorite-pill")`,
    "favorite rename",
  );

  // Clicking the card itself copies, with the toast centered at the top.
  await click(".clip-card .clip-main");
  await waitFor(`document.querySelector(".toast")?.textContent.includes("已复制回剪贴板")`, "copy toast");
  await sleep(320);
  const toastPosition = await evaluate(`(() => {
    const rect = document.querySelector(".toast").getBoundingClientRect();
    return { top: rect.top, center: rect.left + rect.width / 2, viewport: window.innerWidth };
  })()`);
  assert(
    toastPosition.top < 60 && Math.abs(toastPosition.center - toastPosition.viewport / 2) < 2,
    `toast should be centered at the top, got ${JSON.stringify(toastPosition)}`,
  );
  assert((await count(".clip-card .action-btn.is-copied")) === 1, "copy button should show success state");
  await evaluate(`window.__openedLinks = []; window.open = (url) => { window.__openedLinks.push(url); return null; };`);
  await click(".clip-card .action-btn--jump");
  await waitFor(`window.__openedLinks?.length === 1`, "link jump call");
  assert(
    (await evaluate(`window.__openedLinks[0]`)) ===
      "https://github.com/superjunjie/useless-tools",
    "jump button should open the original link",
  );

  // Search with debounce.
  await setInput("#clipboard-search", "tauri");
  await waitFor(
    `document.querySelector(".list-heading-main h2")?.textContent === "搜索结果" &&
     document.querySelectorAll(".clip-card").length === 2 &&
     document.querySelector(".list-heading-main p")?.textContent.includes("共 2 条")`,
    "search results",
  );
  await click(".search-clear");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 10 &&
     document.querySelector(".pagination-summary")?.textContent.includes("共 24 条") &&
     document.querySelector(".list-heading-main h2")?.textContent === "今天"`,
    "search to be cleared",
  );

  // Pagination.
  await click(".page-size-trigger");
  await waitFor(
    `document.querySelectorAll(".page-size-option").length === 3`,
    "page size menu",
  );
  const pageSizeOptions = await evaluate(
    `[...document.querySelectorAll(".page-size-option")].map((option) => option.dataset.value)`,
  );
  assert(
    JSON.stringify(pageSizeOptions) === JSON.stringify(["10", "20", "50"]),
    `page size options should be 10 / 20 / 50, got ${JSON.stringify(pageSizeOptions)}`,
  );
  assert(
    (await evaluate(
      `document.querySelector('.page-size-option[data-value="10"]')?.getAttribute("aria-selected")`,
    )) === "true",
    "current page size should be selected in the menu",
  );
  await click('.page-size-option[data-value="20"]');
  await waitFor(`!document.querySelector(".page-size-menu")`, "page size menu to close");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 20 &&
     document.querySelector(".pagination-summary")?.textContent.includes("第 1–20 条")`,
    "page size change to 20",
  );
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterFade",
    "page size change should use the fade-in motion",
  );
  await choosePageSize("50");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 24 &&
     document.querySelector(".pagination-summary")?.textContent.includes("第 1–24 条")`,
    "page size change to 50",
  );
  await choosePageSize("10");
  await waitFor(
    `document.querySelectorAll(".clip-card").length === 10 &&
     document.querySelector(".pagination-summary")?.textContent.includes("第 1–10 条")`,
    "page size change back to 10",
  );
  await click('button[aria-label="第 2 页"]');
  await waitFor(
    `document.querySelector(".pagination-summary")?.textContent.includes("第 11–20 条")`,
    "second page",
  );
  assert((await count(".clip-card")) === 10, "second page should contain ten cards");
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterNext",
    "next page should slide in from the right",
  );
  await click('button[aria-label="第 1 页"]');
  await waitFor(
    `document.querySelector(".pagination-summary")?.textContent.includes("第 1–10 条")`,
    "back to first page",
  );
  assert(
    (await evaluate(`getComputedStyle(document.querySelector(".clip-list")).animationName`)) ===
      "listEnterPrev",
    "previous page should slide in from the left",
  );
  // Pause / resume recording switch.
  assert(
    (await evaluate(`document.querySelector(".recording-control").getAttribute("aria-checked")`)) ===
      "true",
    "recording should start enabled",
  );
  await click(".recording-control");
  await waitFor(
    `document.querySelector(".recording-control")?.getAttribute("aria-checked") === "false" &&
     document.querySelector(".recording-control")?.textContent.includes("已暂停记录")`,
    "recording pause",
  );
  await click(".recording-control");
  await waitFor(
    `document.querySelector(".recording-control")?.getAttribute("aria-checked") === "true" &&
     document.querySelector(".recording-control")?.textContent.includes("自动记录中")`,
    "recording resume",
  );

  // Normal delete is immediate without a confirmation dialog.
  await click(".clip-card:not(.is-favorite) .action-btn--danger");
  await waitFor(
    `!document.querySelector(".delete-dialog") &&
     document.querySelector(".toast")?.textContent.includes("已删除这条记录") &&
     document.querySelector(".pagination-summary")?.textContent.includes("共 23 条")`,
    "normal record deletion without dialog",
  );
  assert(
    (await count(".delete-dialog")) === 0,
    "normal deletion should not open a confirmation dialog",
  );

  // Deleting a favorite still requires confirmation.
  await click('.clip-card.is-favorite button[aria-label="删除收藏"]');
  await waitFor(`Boolean(document.querySelector(".delete-dialog"))`, "delete confirmation dialog");
  assert(
    (await text(".delete-dialog")).includes("删除收藏"),
    "favorite deletion dialog should mention deleting a favorite",
  );
  await click(".delete-dialog .button--danger");
  await waitFor(
    `!document.querySelector(".delete-dialog") &&
     document.querySelectorAll(".clip-card").length === 10 &&
     document.querySelector(".pagination-summary")?.textContent.includes("共 22 条")`,
    "favorite deletion with confirmation",
  );

  // Clear all unfavorited records while preserving favorites.
  await click(".clear-button");
  await waitFor(`Boolean(document.querySelector(".clear-dialog"))`, "clear unfavorited dialog");
  assert(
    (await text(".clear-stats")).includes("18") && (await text(".clear-stats")).includes("4"),
    "clear dialog should show 18 removable and 4 kept records",
  );
  await click(".clear-dialog .button--danger");
  await waitFor(
    `!document.querySelector(".clear-dialog") &&
     document.querySelectorAll(".clip-card").length === 4 &&
     document.querySelector(".pagination-summary")?.textContent.includes("共 4 条")`,
    "unfavorited records cleared",
  );
  assert(
    (await evaluate(
      `[...document.querySelectorAll(".clip-card")].every((card) =>
         card.classList.contains("is-favorite") && card.querySelector(".favorite-title-star"))`,
    )) === true,
    "only favorite records should remain after clearing",
  );

  // PixelVault migration: same-page encrypt/decrypt mode switch and preserved form state.
  await click('[data-testid="nav-vault"]');
  await waitFor(`Boolean(document.querySelector('[data-testid="vault-page"]'))`, "vault page visible");
  assert(
    (await evaluate(`document.querySelector('[data-testid="vault-tab-encrypt"]').getAttribute("aria-selected")`)) === "true",
    "encrypt tab starts selected",
  );
  const switchRect = await evaluate(`(() => {
    const r = document.querySelector('.vault-mode-switch').getBoundingClientRect();
    return { width: r.width, height: r.height };
  })()`);
  assert(switchRect.height < 44 && switchRect.width < 320, `mode switch should be compact, got ${JSON.stringify(switchRect)}`);
  assert(
    (await count('[data-testid="vault-dir-options"]')) === 0,
    "gitignore and .git options hidden for single-file mode",
  );
  await click('[data-testid="vault-fill-encrypt-demo"]');
  await waitFor(
    `document.querySelector('[data-testid="vault-source-card"]') && !document.querySelector('[data-testid="vault-hide-submit"]').disabled`,
    "encrypt demo populated",
  );
  await sleep(350);
  await evaluate(`document.querySelector(".toast-close")?.click()`);
  await sleep(80);
  await repoScreenshot("vault-encrypt.png");

  // Generate a random key: fills both fields, copies to clipboard, and can be regenerated.
  await evaluate(`(() => {
    window.__lastVaultKey = null;
    navigator.clipboard.writeText = async (value) => { window.__lastVaultKey = value; };
  })()`);
  await click('[data-testid="vault-generate-password"]');
  await waitFor(
    `document.querySelector('[data-testid="vault-key-notice"]') &&
     document.querySelector('[data-testid="vault-hide-password"]').value.length === 24`,
    "generated key fills password fields",
  );
  const keyMatch = await evaluate(`(() => {
    const first = document.querySelector('[data-testid="vault-hide-password"]').value;
    const second = document.querySelector('[data-testid="vault-hide-confirm"]').value;
    return first === second && first === window.__lastVaultKey && first.length === 24;
  })()`);
  assert(keyMatch, "generated key is copied to clipboard and fills both fields identically");
  await evaluate(`document.querySelector('.vault-gen-key-btn').closest('.vault-card').scrollIntoView({ block: 'center' })`);
  await sleep(120);
  await evaluate(`document.querySelector('.toast-close')?.click()`);
  await sleep(60);
  await repoScreenshot("vault-generate-key.png");
  await click('[data-testid="vault-generate-password"]');
  await waitFor(`window.__lastVaultKey && document.querySelector('[data-testid="vault-hide-password"]').value === window.__lastVaultKey`, "second generated key updated");
  await setInput('[data-testid="vault-hide-password"]', "berry vault · aurora 2026");
  await setInput('[data-testid="vault-hide-confirm"]', "berry vault · aurora 2026");

  await click('[data-testid="vault-hide-submit"]');
  await waitFor(`Boolean(document.querySelector('[data-testid="vault-hide-result"]'))`, "multi-shard result");
  const multiResultText = await text('[data-testid="vault-hide-result"]');
  assert(multiResultText.includes("PNG 文件总计") && multiResultText.includes("藏入"), "result distinguishes PNG disk size and payload");

  // Also exercise a 28 KB .docx into small adaptive auto-cover flow in browser preview.
  await clickByText(".vault-chip-tabs button", "单个文档");
  assert(
    (await count('[data-testid="vault-dir-options"]')) === 0,
    "switching to single-file mode hides directory-only options",
  );
  await evaluate(`document.querySelector('.vault-card')?.scrollIntoView({ block: "start" })`);
  await sleep(120);
  await repoScreenshot("vault-single-file.png");
  await clickByText(".vault-card-action button", "清空");
  await click('[data-testid="vault-source-drop"]');
  await waitFor(`document.querySelector('[data-testid="vault-source-card"]')?.textContent.includes(".docx")`, "small docx selected");
  await click('[data-testid="vault-hide-submit"]');
  await waitFor(`document.querySelector('[data-testid="vault-hide-result"]')?.textContent.includes("已生成 1 张藏图")`, "small doc single shard result");

  // Switch to decrypt with the top button and verify encrypt result stays mounted.
  await click('[data-testid="vault-tab-decrypt"]');
  await waitFor(
    `document.querySelector('[data-testid="vault-tab-decrypt"]').getAttribute("aria-selected") === "true" &&
     document.querySelector('[data-testid="vault-decrypt-pane"]')?.offsetParent !== null`,
    "decrypt mode selected on same page",
  );
  await click('[data-testid="vault-tab-encrypt"]');
  await waitFor(`document.querySelector('[data-testid="vault-hide-result"]')?.textContent.includes("已生成 1 张藏图")`, "encrypt result preserved across switch");
  await click('[data-testid="vault-tab-decrypt"]');

  await click('[data-testid="vault-fill-decrypt-demo"]');
  await waitFor(`!document.querySelector('[data-testid="vault-decrypt-submit"]').disabled`, "decrypt group ready");
  await click('[data-testid="vault-decrypt-submit"]');
  await waitFor(`Boolean(document.querySelector('[data-testid="vault-inspect-result"]'))`, "decrypt preview loaded");
  assert((await text(".vault-preview")).includes("AEAD 认证通过"), "decrypt preview shows AEAD verification");
  await evaluate(`document.querySelector('[data-testid="vault-inspect-result"]').scrollIntoView({ block: "center" })`);
  await sleep(180);
  await evaluate(`document.querySelector(".toast-close")?.click()`);
  await sleep(80);
  await repoScreenshot("vault-decrypt.png");
  await click('[data-testid="vault-export-submit"]');
  await waitFor(`Boolean(document.querySelector('[data-testid="vault-export-result"]'))`, "export completed");

  await click('[data-testid="nav-clipboard"]');
  await waitFor(
    `document.querySelector(".topbar h1")?.textContent.includes("都在这儿") && document.querySelectorAll(".clip-card").length > 0`,
    "back to clipboard tool with state intact",
  );

  assert(runtimeErrors.length === 0, `runtime errors: ${runtimeErrors.join(" | ")}`);
  console.log(
    "UI smoke test passed: clipboard flows plus PixelVault encrypt/decrypt toggle, state preservation, small-doc shard, preview and export.",
  );
}

try {
  await main();
} finally {
  try {
    socket?.close();
  } catch {
    // Ignore socket cleanup errors.
  }
  chrome.kill("SIGTERM");
  await sleep(250);
  rmSync(PROFILE_DIR, { recursive: true, force: true });
}
