# 莓用良品 · uselessTools

> 没什么大用，但真的很好用（useless but useful）

一个基于 **Tauri 2 + React + TypeScript** 的跨平台桌面工具集。第一件认真做的小工具是「剪贴板历史」：把你复制过的文字、链接、图片和文档自动收好，分类整理、翻页查看、收藏命名，需要时一键送回剪贴板。

## 已实现

- **自动记录**：应用运行后持续监听系统剪贴板，自动记录文本、网页链接、图片与复制的文件列表。
- **分类整理**：全部、文本、链接、图片、文档、收藏，附带实时数量。
- **分页与搜索**：默认每页 6 条，可切换 6 / 10 / 15 条，支持页码跳转、上一页 / 下一页，以及按内容、标题、收藏名搜索（`⌘K` / `Ctrl K` 聚焦）。
- **图片预览**：列表展示缩略图，点击打开大图预览。
- **收藏命名**：星标收藏时可自定义名称，之后可以改名或取消收藏。
- **链接跳转**：链接在列表中可直接点击，右侧提供独立的跳转按钮，使用系统默认浏览器打开。
- **文档打开**：复制的本地文件在列表中显示为文档卡片，点击调用系统默认应用打开。
- **复制回来**：文本、链接、图片和仍存在的文件都可以从历史记录复制回系统剪贴板。
- **自动记录开关**：右上角可暂停 / 恢复监听，暂停期间不会记录新的剪贴板内容。
- **全局快捷唤起**：在任意应用按 `⌘ + ⇧ + V`（Windows / Linux 为 `Ctrl + Shift + V`）即可显示并聚焦剪贴板收集箱。
- **删除与清理**：单条删除前二次确认；「清空未收藏」只清理未收藏记录，收藏内容会完整保留。
- **自动去重**：相同内容再次复制时置顶复用原记录，并保留收藏状态与自定义名称。
- **本地优先**：历史索引与图片只保存在本机应用数据目录，不上传云端。
- **系统托盘**：关闭窗口时隐藏到托盘，单击托盘图标重新打开，托盘菜单支持退出。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面容器 | Tauri 2 |
| 前端 | React 19、TypeScript、Vite |
| 图标 | `react-icons`（Heroicons 2） |
| 剪贴板监听与写入 | `clipboard-rs` |
| 全局快捷键 | `tauri-plugin-global-shortcut` |
| 持久化 | 本地 JSON 索引 + PNG 图片文件 |

## 开始开发

环境要求：Node.js 20+、pnpm、Rust 1.94+，以及对应平台的 [Tauri 系统依赖](https://v2.tauri.app/start/prerequisites/)。

```bash
pnpm install
pnpm tauri dev
```

只预览前端界面（使用内置演示数据，不会访问系统剪贴板）：

```bash
pnpm dev
```

## 检查与构建

```bash
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build
```

界面交互冒烟测试（使用本机 Chrome 无头模式）：

```bash
# 终端 A
pnpm dev

# 终端 B
pnpm test:ui
```

测试会覆盖分类切换、图片预览、收藏命名、改名、复制、链接跳转、搜索、分页与每页条数、自动记录开关、删除和清空未收藏。

## 项目结构

```text
.
├── src/                         # React 界面
│   ├── components/              # 侧边栏、分类、卡片、弹窗、分页等
│   ├── data/mock.ts             # 仅浏览器预览使用的演示数据
│   ├── lib/backend.ts           # Tauri IPC 适配与浏览器回退
│   ├── lib/clipboard.ts         # 分类、分页、链接与展示工具函数
│   └── styles.css               # 视觉样式与响应式布局
├── src-tauri/
│   ├── src/lib.rs               # 剪贴板监听、存储、IPC 命令、托盘
│   ├── capabilities/            # Tauri 权限配置
│   ├── icons/                   # 应用图标、托盘图标
│   └── tauri.conf.json          # 窗口与打包配置
├── assets/app-icon-source.png   # 白底圆角应用图标源文件（供 tauri icon 使用）
├── scripts/ui-smoke.mjs         # 零依赖 Chrome DevTools 交互冒烟脚本
└── src-tauri/icons/             # 各平台应用图标与托盘图标 tray-icon.png
```

## 本地数据位置

数据目录使用 Tauri 的 `app_data_dir`，应用标识为 `com.superjunjie.uselesstools`：

- macOS：`~/Library/Application Support/com.superjunjie.uselesstools/`
- Windows：`%APPDATA%\com.superjunjie.uselesstools\`
- Linux：`~/.local/share/com.superjunjie.uselesstools/`

目录内包含 `clipboard_history.json` 与 `clipboard-images/`。历史最多保留 1000 条，收藏记录不会被自动清理。

## 品牌资源

- 应用内透明底 Logo：`src/assets/logo.png`
- 应用图标源文件：`assets/app-icon-source.png`
- 托盘图标：`src-tauri/icons/tray-icon.png`

调整应用图标后，可重新生成各平台图标：

```bash
pnpm tauri icon assets/app-icon-source.png
```

## License

[MIT](./LICENSE) © 2026 superjunjie
