# SN 串码录入工作台

打开后即可连续录入 SN 码，无需先导入表格。每次录入都保留本地日期和时间，精确到毫秒。重复扫码会提示并保留记录，可将当前批次或全部批次导出为 Excel。

[下载 Windows x64 v1.0.2](https://github.com/ldk2645/alittletools/releases/tag/sn-collector-v1.0.2) · [使用说明](使用说明.md)

将 EXE 放入可写的本地文件夹，双击运行。需要 Windows 10 或 11 x64、.NET Framework 和 Edge WebView2 运行时。无需另装 Node.js 或 Office。扫码枪建议使用美式英文键盘模式并设置回车或 Tab 结束符。

**保留数据**　扫码记录保存在 EXE 旁的「SN录入运行数据」文件夹。迁移时先关闭程序，再将文件夹连同 EXE 一起复制。分享空白程序时只需发送 EXE。

![使用模拟数据录入 SN 码](screenshots/recorded.png)

## 导出 Excel

选择当前批次或全部批次。可以浏览文件夹、粘贴完整路径，或点击「桌面」「程序目录」。确认文件名后点击「保存 Excel」。本次运行期间，工作台会记住上次成功保存的位置。

如果 Windows 拒绝写入，工作台会保留导出设置。可以改选可写目录，也可以点击「复制 Excel 文件」，在资源管理器中打开有写入权限的文件夹，按 Ctrl+V 粘贴。复制操作会替换剪贴板内容，并在 EXE 旁的「Excel导出」文件夹保留一份表格。

## 程序结构

- `Desktop.cs` 启动独立 Node.js 进程，通过 UTF-8 标准输入输出传递 JSON。只允许内嵌的工作台页面。原生窗口负责选择保存路径和阻止重复运行。
- `index.html`、`style.css`、`app.js` 负责界面和按键处理。提交时采集时间，收到数据库写入成功的回执再更新记录。
- `engine.js` 使用 Node.js 内置 SQLite 模块。SQLite 启用 WAL 和 FULL 同步。每次扫描存一行，按录入 ID 排序。按批次和 SN 区分大小写判重。数据库保存本地日期时间，恢复记录时不会再按时区转换。
- `export.js` 在独立工作线程按导出时的最大记录 ID 读取数据，在运行目录中生成临时 xlsx。Windows 宿主将表格写入新文件，拒绝覆盖已有文件，随后清理临时文件。导出期间新增的记录留待下次导出。
- `vendor` 包含项目已有的 ExcelJS 4.4.0、WebView2 SDK 及其许可文件。1.0.1 将组件、WebView2 缓存、临时文件和数据库放在 EXE 旁的「SN录入运行数据」中。TEMP 和 TMP 仅对本程序和子进程生效。

## 构建和验证

使用 Windows x64、Node.js 24 x64 官方包和 .NET Framework 4.x 编译器。无需 npm install。

1. 在本目录执行 `node test.js`，检查 1005 条模拟记录、分页、跨月时间、重复、恢复、文本格式、跨目录导出、权限错误和重名保护。
2. 执行 `node build.js` 生成相邻 EXE 交付目录。附加 `--stage` 仅输出到 build/release。
3. 在测试目录执行打包后的 EXE 并传入 `--self-test`，使用隔离目录测试隐藏窗口、模拟输入和实际导出。退出码 0 且 SNCollect- 开头的目录内存在 passed.txt 表示通过。此模式不访问正式记录。验收截图使用模拟数据。
4. 使用 `--startup-test` 隐藏启动并等待正式数据目录的扫码框可用，自动退出。该模式使用真实启动路径，不录入测试串码，首次运行会初始化空数据库。

build 是构建缓存和隔离测试输出，不属于交付内容。
