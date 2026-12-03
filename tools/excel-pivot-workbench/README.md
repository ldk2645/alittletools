# Excel 透视工作台

Windows 本地工具。批量导入 .xlsx 后，各文件独立生成透视表，默认按商品与规格汇总数量。支持单表或多表商品筛选、筛选记忆、圆点登记和结果导出。

## 下载

在 [v1.3.0 发布页](https://github.com/ldk2645/alittletools/releases/tag/v1.3.0) 下载 Windows x64 EXE。双击启动，程序自带 Node.js，内置示例为合成数据。

## 从源码运行

需要 Node.js 20 或以上。在本工具目录 `tools/excel-pivot-workbench/` 下运行：

```sh
npm ci
npm start
```

打开终端显示的本机地址。源码版可直接上传自己的 .xlsx。源码版的「查看示例」读取本工具目录的上一级目录的 .xlsx，也可通过 JOURNAL_SAMPLE_DIR 指定样例目录。

无需业务样表即可运行：`node --test test/pivot.test.js test/filter-memory.test.js`。完整测试还需要原项目的四份业务样表，这些文件留在本地。

在 Windows 上可运行 `npm run build:exe` 打包。打包需要 Node.js 安装目录中的 LICENSE，以及 Windows .NET Framework x64 编译器。更多操作见 [使用说明](使用说明.txt)。
