# 莓用良品 · uselessTools

> 没什么大用，但真的很好用（useless but useful）

一个基于 Tauri 2 + React 的跨平台小工具集，支持 Windows / macOS / Linux 桌面端与 Android 移动端。包含「剪贴板历史」和「像素密匣」（桌面端）两件工具：一个收好你复制过的内容，一个把文档或代码仓库加密藏进图片。

![莓用良品剪贴板历史界面](docs/images/app.jpg)

## 核心功能

- **自动记录与分类**：文本、链接、图片、文档自动归类，支持分页、搜索和暂停记录。
- **快速复制**：点击任意记录即可复制回剪贴板；按 `⌘⇧V`（Windows / Linux 为 `Ctrl+Shift+V`）从任意位置唤起应用。
- **链接与图片**：自动缓存网站图标并支持一键跳转；图片列表使用缩略图，点击预览原图与尺寸、文件大小。
- **收藏与整理**：收藏时可自定义名称并直接替换原标题，支持改名、取消收藏、删除和清空未收藏。
- **本地优先**：记录与缓存只保存在本机；关闭窗口后常驻系统托盘，不上传云端。

## 安卓端（APK）

同一套界面和本地存储逻辑已适配 Android 手机：

- 响应式移动端布局：沉浸式状态栏、顶部品牌栏、横向分类标签、卡片操作栏、安全区（刘海 / 手势条）适配。
- 移动端列表使用虚拟滚动，不再显示分页和每页条数设置；左右滑动列表可切换分类 Tab。
- 受 Android 系统限制，应用无法在后台监听剪贴板；改为**回到应用时自动读取**当前剪贴板，也可以在顶部点击「读取剪贴板」手动收录。
- 支持文字 / 链接记录、收藏与改名、搜索、分页、删除、清空未收藏，以及调用系统浏览器打开链接。
- 复制记录会写回系统剪贴板（仅文字）；受 Android 剪贴板接口限制，暂不支持图片和文件记录。

### 像素密匣（图片加密藏图 / 还原）

![像素密匣加密藏入界面](docs/images/vault-encrypt.png)

像素密匣面向桌面端（Windows / macOS / Linux）提供本地文件与目录打包能力；Android 端保留精简的剪贴板体验，不编译该模块。在桌面端左侧切换到「像素密匣」后，**加密和解密在同一个页面，通过右上角「加密藏入 / 解密还原」按钮切换**，切换时表单与结果不会丢失：

- **加密藏入**：支持单个文档或整个代码仓库，默认遵循 `.gitignore` 并排除 `.git`；ZIP 压缩后经 **Argon2id + XChaCha20-Poly1305** 认证加密，再以 1-bit / 2-bit LSB 写进无损 PNG。
- **一键生成密钥**：密码卡片右上角「生成密钥」按钮在 Rust 端生成 24 位高强度随机密码（大小写/数字/符号均衡、去除易混淆字符），自动填入并确认两栏、复制到系统剪贴板；写入时会更新剪贴板监听签名，**不会把刚生成的密钥记录进剪贴板历史**。
- **多图分片与自适应补图**：可挑选一张或多张载体原图（不修改原图），容量不足时自动补图；小文件和尾片自动匹配小尺寸画布，满藏 PNG 使用紧凑 RGB + Sub 滤波编码。
- **清晰体积口径**：结果同时展示 ZIP 归档大小、每张图藏入载荷、每张 PNG 磁盘文件大小以及全部 PNG 总大小（十进制 MB，与 macOS 访达一致）。
- **解密还原**：可多选或选整个目录，自动忽略普通图片并按随机组 ID 分组、提示缺少编号；先解密到内存展示认证状态、文件树和 SHA-256，确认后再安全导出。
- **互通与安全**：分片容器格式与独立版 PixelVault（`PXVLT01!`）兼容，但已完整内置于本应用，不依赖外部程序。解压防 Zip Slip、防符号链接重定向并在写入前预检同名冲突。

> 使用提示：传输藏图时务必通过“文件 / 原图附件”发送 PNG，压缩图、截图或转 JPG 都会破坏像素低位。密码不保存，忘记密码无法恢复内容。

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

### 构建 Android APK

额外需要：JDK 17+、Android SDK（API 37 平台与 build-tools）、Android NDK（r29）。首次在本地构建前确认 `ANDROID_HOME` / `NDK_HOME` 已配置。

```bash
# 真机 / 模拟器调试
pnpm android:dev

# 按 ABI 拆分构建 APK（体积更小，推荐手机安装 arm64-v8a）
pnpm android:build
```

APK 产物按 ABI 分别位于 `src-tauri/gen/android/app/build/outputs/apk/<arch>/release/`：

- `arm64/release/app-arm64-release.apk`（arm64-v8a，绝大多数手机推荐）
- `arm/release/app-arm-release.apk`（armeabi-v7a，32 位旧设备）
- `x86/release/app-x86-release.apk`、`x86_64/release/app-x86_64-release.apk`（模拟器 / x86 设备）

体积优化：release 构建开启 Rust LTO、`opt-level = "s"`、单 codegen unit、去符号（strip）与 `panic = "abort"`，并在 Android 打包时压缩原生库（`useLegacyPackaging = true`），同时按 ABI 拆分避免单个安装包携带四套 CPU 架构动态库。

发布签名可通过 `src-tauri/gen/android/keystore.properties` 配置（`storeFile`、`storePassword`、`keyAlias`、`keyPassword`）；未配置时会回退到 debug 签名。注意：CI 每次运行自动生成的 debug 签名并不相同，新包会因签名不一致而无法覆盖安装旧包；需要持续升级时请配置固定的发布 keystore（见下方 Secrets），已安装旧 debug 签名版本的用户需先卸载一次再安装稳定签名版本。

## 自动构建

推送到 GitHub 后，GitHub Actions（`Build Apps`）会同时构建 Windows x64 安装包 / 免安装版，以及 Android 通用 APK，并上传到本次运行的 Artifacts。推送 `v*` 标签时会自动创建 GitHub Release 并附上全部产物：

- `uselessTools_<version>_x64-setup.exe`
- `uselessTools_<version>_x64-portable.exe`
- `uselessTools_<version>_android-arm64-v8a.apk`（推荐）
- `uselessTools_<version>_android-armeabi-v7a.apk`
- `uselessTools_<version>_android-x86.apk`
- `uselessTools_<version>_android-x86_64.apk`

如需为 APK 配置正式发布签名，可在仓库 Secrets 中添加 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；未配置时使用 debug 签名。

仅修改 README、docs 文档/截图或工作流配置不会触发构建；也可以在 Actions 页面手动运行 `Build Apps`。

## License

[MIT](./LICENSE) © 2026 superjunjie
