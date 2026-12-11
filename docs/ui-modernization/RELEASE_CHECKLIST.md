# 独立打包与 Windows 验收

## 从干净检出构建

1. 使用 Windows x64、Node.js（CI 为 24.x）、PowerShell、.NET Framework C# 编译器。在仓库根目录运行 `node shared-ui/sync.mjs --check`。修改过共享样式时先运行同步命令。
2. 分别进入三个 Node 工具目录，依次运行 `npm ci`、`npm test`、`npm run build:exe`。输出在各自 .runtime/。打包含 Node、业务依赖、页面、图标和对应 WebView2 SDK 文件。
3. 进入 tools/jst-stock-query，运行 `node --test stock-query.test.js` 和 `.\build.ps1`。取 dist/ 中当前版本 EXE 及 stock-query.user.js。已有匹配的本地 SDK 时可用 JOURNAL_WEBVIEW2_SDK_DIR 指向包含 Core、WinForms、x64 loader 的目录。
4. 分开复制到仓库之外的目录，按 [测试报告](TEST_REPORT.md) 验证。交付清单不应含用户文件、测试缓存、浏览器配置和旧版 EXE。CI 产物保存在每个作业的 Artifacts 中；其保留期由 GitHub 管理。
5. 使用已有 WebView2 Runtime 的 Windows 电脑打开。独立 EXE 无需安装 Node。另用独立浏览器检查回退入口。打开聚水潭库存页验证由用户完成的登录、选仓和授权库存可见性。

## 需要目标机人工完成

- 在 100% 和高 DPI 显示器之间移动窗口，测试贴靠、恢复、任务栏、多显示器拔出及负坐标。
- 使用真实文件选择器和拖放、原生下载和剪贴板，验证普通与受限 Windows 账户的权限反馈。
- 在独立测试环境验证缺失 WebView2 Runtime、端口占用、服务中途退出、重试与正常退出后的资源。
- 用自有配置核对旧版和新版的规则、登记、备注与回退。先保留本地备份。
- 由登录用户在聚水潭比较授权仓范围、分页与源页面可用数。复核表格主题对比度、键盘焦点和窄屏下的操作入口。
- 正式发布时核对对应提交、四个独立构建、版本、校验值及更新说明。
