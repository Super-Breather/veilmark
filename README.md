# 轻印 (VeilMark)

本地离线照片防盗用水印桌面小工具，基于 Go + Wails v2 构建。**全程不联网、不上传原图、不留缓存、不覆盖原图**，双击即用。

## 普通用户直接下载（无需懂代码 / 无需安装 Go）

> ⚠️ **注意：不要点绿色「Code / 下载源码 ZIP」**，那是给开发者看的源代码！请按下面步骤直接下载现成软件：

1. 打开 **[GitHub Releases 发行版页面](https://github.com/Super-Breather/veilmark/releases)** 或 **[国内 Gitee 镜像发行版页面](https://gitee.com/yan-weiyun888/veilmark/releases)**（或仓库主页右侧的 **「Releases / 发行版」**）。
2. 在最新版本（如 `v1.0.0`）底部的 **Assets / 附件** 中按系统选择下载：
   - **Windows 用户**：下载 `veilmark-windows-amd64.exe`（独立单文件，无需安装，下载后**直接双击即可弹出小窗口**；依赖 Windows 10/11 系统内置 Edge WebView2）。
   - **macOS（Apple Silicon）用户**：下载 `veilmark-macos-arm64.zip`，双击解压后将 `轻印.app` 拖入「应用程序（Applications）」文件夹，**双击即可打开**。
     - *首次启动若提示「无法验证开发者 / 未签名」：右键点击 `轻印.app` → 选择「打开」，或在终端执行 `xattr -cr /Applications/轻印.app`。*

> 所有图片均在本地电脑内存中原分辨率处理，并在原图同目录生成 `原文件名_水印.ext`，**绝不覆盖原图**，也不上传任何数据。
>
> **支持格式**：JPG / JPEG / PNG / WebP / BMP / GIF / TIFF（暂不支持 HEIC/HEIF）。JPEG、PNG 保持原格式输出；WebP、BMP、GIF、TIFF 含透明通道时保存为 `.png`，否则保存为 `.jpg`。

## 主要特性

- **拖入即铺满**：默认 9% 透明度浅灰斜向满铺水印，清晰防盗用且不遮挡关键信息
- **一键换图 / 批量处理**：支持右上角 `⇄` 互换当前照片，支持拖入多张照片或整个文件夹批量加水印
- **快捷短语与细节微调**：内置常用防盗用短语与 `+ 今日日期`，支持满铺防盗 / 角落角标切换、4 种配色及透明度 / 字号 / 间距 / 倾斜角度自由微调
- **一键定位新图**：生成后点击「打开所在文件夹」，系统文件管理器自动选中新生成的水印图片

## 开发者本地构建

需提前安装 Go（1.23+）与 Wails v2 CLI：

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.10.1
```

构建命令：

```bash
# macOS 原生 .app（默认 darwin/arm64，可用 MAC_PLATFORM=darwin/universal）
make build-mac

# 安装到本机 /Applications/轻印.app 并完成签名
make install-mac

# Windows 单文件 .exe（支持在 macOS 上纯 Go 交叉编译）
make build-win

# Linux amd64（Ubuntu 22.04 需 libgtk-3-dev、libwebkit2gtk-4.0-dev；Ubuntu 24.04+ 需 libwebkit2gtk-4.1-dev 并附加 -tags webkit2_41）
make build-linux

# 同时构建 macOS 与 Windows
make all
```

构建产物位于 `build/bin/`。推送 `v*` 标签将触发 `.github/workflows/release.yml` 自动构建 macOS（Universal）、Windows（amd64）与 Linux（amd64）发行包。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
