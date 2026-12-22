# Excel 串码核验工作台

在 Windows 上离线核对多份 Excel 中的 SN。可用扫码枪或键盘输入，匹配后显示文件名、工作表和行号，也可开启中文语音播报。支持查看待录入商品、处理重复码、导出日志以及按来源追加 SN。

[下载 Windows x64 v1.3.0](https://github.com/ldk2645/alittletools/releases/tag/excel-sn-workbench-v1.3.0) · [使用说明](使用说明.md)

下载发布页中的 EXE 后直接运行。需要 Windows 10 或 11 x64、.NET Framework 和 Edge WebView2 运行时。使用程序无需安装 Node.js 或 Office。

![多文件匹配示例](screenshots/match.png)

## 保存核验结果

关闭窗口前，请用「导出日志」保存进度。选择「另存 Excel 副本」可保留原表。只有确认「写回原表并备份」才会修改源文件。

![导出日志和追加 SN](screenshots/export.png)

## 本地构建和测试

Node.js 负责读取 Excel、建立 SN 索引和返回来源。Windows Forms 托管 WebView2 界面，文件选择由宿主处理。宿主通过 UTF-8 标准输入输出与 Node.js 传递 JSON，不启动网络服务。ExcelJS 4.4.0 与 WebView2 SDK 1.0.2903.40 随源码提供，许可文件在 vendor 目录。

在 Windows x64 上使用官方 Node.js 24 x64 发行包和 .NET Framework 4.x 编译器。从本目录运行以下命令。

- `node test.js` 测试模拟数据。
- `node build.js` 生成相邻交付目录内的 EXE 和 SHA256.txt。打包脚本从当前 Node.js 目录读取 node.exe 及 LICENSE。
- `node build.js --stage` 将待验收文件生成到 build/release，不替换当前交付版。
- EXE 的 `--self-test` 参数用模拟数据启动隐藏窗口，检查输入、连续扫描、两种颜色状态、多文件归属和移除操作，在当前工作目录生成 SNCheck- 开头的自测目录。通过时写入 passed.txt 并返回 0。

build 目录是可再生的本地编译缓存。交付文件无需依赖源码目录。

## 1.3.0 日志与追加

engine.js 独立保留成功核验事件和每个 SN 的来源列。export.js 通过 ExcelJS 生成日志与已录入清单，并按文件、工作表和列整理追加任务。历史事件保留匹配时的来源，追加与清单使用当前导入表格的匹配关系。重置进度会清除历史事件。

build.js 同时编译并嵌入 AppendSN.cs。它通过标准输入接收任务，使用 .NET ZIP 和 XML 接口局部更新目标工作表，重新读取追加内容进行校验。原表模式校验源文件摘要，通过 File.Replace 在同目录写回并备份。工作台按路径和摘要记录本会话已写回的 SN。另存副本不会消耗原表的写回进度。

先运行 `node build.js --stage`，再执行 `node export.test.js` 验证多表多列、同名文件、日志、备份、重新导入和失败处理。EXE 自测会在测试目录创建模拟文件，检查日志导出、另存副本、包含标记的写回和再次写回。测试不使用用户表格。

## 1.2.1 内置中文语音

Node.js 生成每次匹配的播报文案。VoiceQueue.cs 启动独立的 offline-voice.js 进程，使用随 EXE 打包的 sherpa-onnx、ONNX Runtime 和超文中文语音合成单声道 PCM。语音进程通过标准输入接收文案，标准输出依次返回长度和 WAV 字节，零长度表示该条结束。启动时会预热合成器，正式运行时最多在内存缓存 32 个语音片段。音频按顺序交给 Windows 默认播放设备。关闭开关会停止播放并结束语音进程。偏好保存在运行目录的 voice-enabled.txt。

完整自测 --self-test 和 --ui-test 都会通过窗口打开真实语音引擎，模拟扫码、连续匹配、试听、关闭和静音核验。检查测试目录内的 passed.txt、voice-1.wav 至 voice-4.wav 和 audio-device.txt。音频设备检测使用 100 毫秒的数字静音，不调整音量。从自测目录执行 --voice-test 可单独复测三条匹配文案的合成。离线依赖和来源说明位于 vendor/voice。

## 1.1 录入进度

engine.js 按规范化后的 SN 建立索引，保留每个工作表中的商品字段和来源行。同一 SN 出现在至少两个来源行时算重复。实际匹配和批量标记使用两个互斥集合，模式切换仅重算批量标记。移除最后一个来源后，清除该 SN 的实际进度。历史核验次数由前端单独维护，不参与去重计数。
