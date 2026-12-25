# 莓用良品 · uselessTools

> 没什么大用，但真的很好用（useless but useful）

一个基于 Tauri 2 + React 的跨平台桌面小工具集。第一件工具是「剪贴板历史」：自动收好你复制的文字、链接、图片和文件，需要时一键找回。

![莓用良品剪贴板历史界面](docs/images/app.jpg)

## 核心功能

- **自动记录与分类**：文本、链接、图片、文档自动归类，支持分页、搜索和暂停记录。
- **快速复制**：点击任意记录即可复制回剪贴板；按 `⌘⇧V`（Windows / Linux 为 `Ctrl+Shift+V`）从任意位置唤起应用。
- **链接与图片**：自动缓存网站图标并支持一键跳转；图片列表使用缩略图，点击预览原图与尺寸、文件大小。
- **收藏与整理**：收藏时可自定义名称并直接替换原标题，支持改名、取消收藏、删除和清空未收藏。
- **本地优先**：记录与缓存只保存在本机；关闭窗口后常驻系统托盘，不上传云端。

## 技术栈

Tauri 2 · React 19 · TypeScript · Vite · react-icons

## 开发与构建

环境要求：Node.js 20+、pnpm、Rust 1.94+。

```bash
pnpm install
pnpm tauri dev

pnpm test
pnpm tauri build
```

## 自动构建 Windows 应用

推送到 GitHub 后，GitHub Actions 会自动构建 Windows x64 安装包和免安装版，并上传到本次运行的 Artifacts。推送 `v*` 标签时会自动创建 GitHub Release 并附上产物。

仅修改 README、docs 文档/截图或工作流配置不会触发构建；也可以在 Actions 页面手动运行 `Build Windows App`。

## License

[MIT](./LICENSE) © 2026 superjunjie
