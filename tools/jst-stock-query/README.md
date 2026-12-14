# 聚水潭分仓库存查询

## Journal Workspace 1.1.0

双击 Windows x64 EXE 打开原有聚水潭 WebView2。外部浏览器需要单独安装随包提供的油猴脚本。 内置窗口需要 Microsoft Edge WebView2 Runtime。库存页右侧面板可折叠和调宽。输入多个编码后以 Ctrl+Enter 查询，结果可复制为 TSV。在外部浏览器使用独立的 stock-query.user.js，登录状态取自该浏览器。

在「显示设置」选择主题、行密度和缩放。聚水潭在查询面板内提供这些选项。窗口正常位置与最大化状态分别保存。Windows 构建页提供独立下载，选择成功运行中的 jst-stock-query-win-x64 工件。[Windows 构建](https://github.com/ldk2645/alittletools/actions/workflows/journal-windows.yml) · [迁移与回退](../../docs/ui-modernization/MIGRATION.md) · [测试报告](../../docs/ui-modernization/TEST_REPORT.md)

批量查询聚水潭「商品库存（分仓）」，按输入顺序显示商品名称、仓库名称和可用数。可用数为 0 的仓储记录不显示，负数保留。结果沿用聚水潭页面的可用数口径与当前账号的仓储权限。

[旧版 Windows EXE 和篡改猴脚本](https://github.com/ldk2645/alittletools/releases/tag/jst-stock-query-v1.0.0)

## Windows EXE

1. 在带有 Microsoft Edge WebView2 运行时的 64 位 Windows 上双击 `JstStockQuery-v1.1.0.exe`。
2. EXE 会在相邻目录及桌面的 `NL` 文件夹查找礼赠登记工作台，也可以点「选择礼赠工作台目录」手动定位。工具优先复用浏览器已保存的会话及礼赠工作台快照，必要时填入当前 Windows 用户可解密的聚水潭账号。首次登录如需确认协议、填写验证码或完成二次验证，请在聚水潭页面处理。
3. 登录后打开「库存 → 商品库存（分仓）」。如果左侧显示公司名或单个仓储方，点击左侧仓储选择器，在右栏的「搜索仓储」中输入 `所有仓储` 并选择对应项目。EXE 会在库存页打开查询面板。

## 篡改猴 v1.2.0

- 聚水潭原表应显示「商品名称」。缺少名称时暂用编码并提示。鼠标悬停在商品名上可查看编码。
- 展开「仓库筛选」，取消勾选即可隐藏。搜索后可批量隐藏或全选匹配项。「恢复全部」清除仓库隐藏设置。
- 点击商品旁的星号标记或取消，按商品编码与仓库名称区分。仓库隐藏与标记在当前浏览器、当前站点保存，同站点切换账号也沿用。
- 「只看标记」可与仓库筛选叠加。复制和 CSV 导出仅含可见非零库存，附带标记列。零库存、未查到和失败信息单独提示。
- 已发布的 v1.1.0 EXE 保持原样。

1. 在已经安装篡改猴的浏览器中打开构建产物中的 `stock-query.user.js` 并安装，也可将文件拖入篡改猴管理页或复制到新建脚本中保存。
2. 使用原浏览器会话登录聚水潭并打开「库存 → 商品库存（分仓）」。安装后已经打开的页面需要刷新一次，在页面右下角点「库存查询」。

## 查询

- 支持从 Excel 粘贴一列或多列商品编码，也支持用换行、制表符、空格、逗号、分号或顿号分隔。重复编码按首次出现的位置处理。
- 使用「所有仓储」视图，展开原生筛选区，并保留表格中的「序号」「商品编码」「可用数」「仓储方」列。查询会使用原生「重置」清除先前的筛选条件，再读取新搜索的结果。
- 没有库存记录、各仓储方可用数全为 0、查询失败，分别有对应状态。浏览器关闭库存页、会话到期或表格没能读全时，可重新打开页面后再试。
- EXE 的浏览器会话由 WebView2 管理，默认位于 `%LOCALAPPDATA%\JstStockQuery`。如果该目录不可写，工具使用 EXE 同目录的 `JstStockQuery-data`。分发文件和仓库里不含账号、密码、Cookie 或真实库存数据。

## 构建

在本目录运行 `node --test stock-query.test.js`，然后执行 `pwsh -File build.ps1`。构建需要 Windows 自带的 .NET Framework C# 编译器。脚本会从 NuGet 获取指定版本的微软 WebView2 SDK，也可用 `-SdkPackage` 指定本地的官方 SDK 包。交付文件生成于 `dist`。

[Microsoft WebView2 SDK 许可证与第三方声明](WebView2-LICENSE.txt)
