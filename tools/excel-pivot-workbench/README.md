# Excel 透视工作台

## Journal Workspace 1.4.0

双击 Windows x64 EXE 只打开一个业务窗口。再次启动可唤回已打开的窗口。点击状态栏「在浏览器打开」会最小化业务窗口，关闭业务窗口会停止本机服务。EXE 内含 Node.js，内置页面需要 Microsoft Edge WebView2 Runtime。

如已有 EXE 同目录的「透视工作台数据」文件夹，程序会继续使用它。否则优先使用本机 AppData，无法写入时会查找上一级已有的便携配置（适用于 Journal Workspace V2 目录），或在 EXE 旁创建「透视工作台数据」。请保留数据文件夹。

展开左侧文件导航选择工作簿，右侧设置调整行、列和筛选。跨浏览器搬迁登记时先从原地址导出，再在内置窗口导入。

在「显示设置」选择主题、行密度和缩放。窗口正常位置与最大化状态分别保存。Windows 构建页提供独立下载，选择成功运行中的 excel-pivot-workbench-win-x64 工件。[Windows 构建](https://github.com/ldk2645/alittletools/actions/workflows/journal-windows.yml) · [迁移与回退](../../docs/ui-modernization/MIGRATION.md) · [测试报告](../../docs/ui-modernization/TEST_REPORT.md)

Windows 本地工具。批量导入 .xlsx 后，各文件独立生成透视表，默认按商品与规格汇总数量。支持单表或多表商品筛选、筛选记忆、圆点登记和结果导出。

## 下载

旧版可在 [v1.3.0 发布页](https://github.com/ldk2645/alittletools/releases/tag/v1.3.0) 下载 Windows x64 EXE。双击启动，程序自带 Node.js，内置示例为合成数据。

## 从源码运行

需要 Node.js 20 或以上。在本工具目录 `tools/excel-pivot-workbench/` 下运行：

```sh
npm ci
npm start
```

打开终端显示的本机地址。源码版可直接上传自己的 .xlsx。源码版的「查看示例」读取本工具目录的上一级目录的 .xlsx，也可通过 JOURNAL_SAMPLE_DIR 指定样例目录。

无需业务样表即可运行：`node --test test/pivot.test.js test/filter-memory.test.js`。完整测试还需要原项目的四份业务样表，这些文件留在本地。

在 Windows 上可运行 `npm run build:exe` 打包。打包需要 Node.js 安装目录中的 LICENSE，以及 Windows .NET Framework x64 编译器。更多操作见 [使用说明](使用说明.txt)。
