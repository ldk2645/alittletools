# SN 多枪查重工作台 1.0.2

[下载 Windows x64 版](https://github.com/ldk2645/alittletools/releases/download/sn-multiscan-v1.0.2/SNMultiScan_v1.0.2.exe)

可同时连接多把 USB 键盘模式的扫码枪。首次扫到表内 SN 时静音，表外码播报“表中未找到”。同一轮内再次扫到同一码时，跨设备也会播报“重复扫码”。

使用方式见 [使用说明](使用说明.md)。源码目录内带有运行依赖和预先生成的两条提示音，安装官方 Node.js 24 x64（含 LICENSE）、.NET Framework 4.x 编译器及 WebView2 运行时后即可离线构建。

## 构建和验证

在本目录运行 `node test.js` 检查导入、跨设备判重、权限回退、导出回读、追加表格和并发顺序。测试表位于 build/qa。测试用数据由脚本生成。

运行 `node build.js` 在上级目录生成交付文件夹。另可运行 `node build.js --stage` 写入 build/release。运行时会校验解包组件的 SHA-256 摘要。交付版只需 EXE。

执行自测时先运行上述测试和构建，再以 build/qa 为工作目录，用 --self-test 参数启动 EXE。自测使用独立的 SNMultiScan- 随机目录，先模拟默认位置无法创建目录，检查切换目录后 WebView2 文件拖放、双路交错按键、筛选、导出、换轮、静音和播报队列。通过后生成 passed.txt，device.txt 为静音音频设备测试结果。自测不会访问真实扫码设备进行扫码。

## 代码说明

- Desktop.cs 负责 Windows 窗口、WebView2、本地文件对话框及 Node 子进程通信。Scanner.cs 只在前台录入时解读 Raw Input 键盘消息，按设备句柄维护独立缓冲、修饰键和超时。键盘模拟模式要求美式键位。无全局键盘钩子。
- workbook.js 使用 ExcelJS 在工作线程中解析工作簿，最多四份并行。lookup.js 将合并后的 SN 索引分给 2 至 4 个工作线程。engine.js 按接收顺序提交查询结果，所有来源共享本轮已扫集合。重置、添加和导出操作先等已提交的查询完成。
- journal.js 按日追加 JSON Lines 日志。逐条刷新，主目录不可写时切换到同级 logs-backup。运行目录默认在 EXE 同级的 NL-SNMultiScan，写入失败再尝试 %LOCALAPPDATA% 下的同名目录。两处均失败才提示选择其他位置。日志中的 batch 用于区分轮次，voice 记录请求的播报内容。未写入的记录可在未退出、未换轮时手动导出。
- Player.cs 将 WAV 依次交给默认音频设备。两条 WAV 由 NL 既有离线引擎生成。如需重新生成，保留同仓库的 ../excel-sn-workbench 目录及其语音依赖，运行 `node make-prompts.js`。相关说明见 vendor/Voice-NOTICE.txt。
- 使用 NL 既有工具的 ExcelJS、WebView2 依赖、桌面封装与界面样式。应用不启动 HTTP 服务，不向外发送表格和扫码内容。
