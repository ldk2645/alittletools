# 聚水潭分仓库存查询

批量查询聚水潭「商品库存（分仓）」，按输入顺序显示商品编码、仓储方和可用数。可用数为 0 的仓储记录不显示，负数保留。结果沿用聚水潭页面的可用数口径与当前账号的仓储权限。

[下载 Windows EXE 和篡改猴脚本](https://github.com/ldk2645/alittletools/releases/tag/jst-stock-query-v1.0.0)

## Windows EXE

1. 在带有 Microsoft Edge WebView2 运行时的 64 位 Windows 上双击 `JstStockQuery-v1.0.0.exe`。
2. EXE 会在相邻目录及桌面的 `NL` 文件夹查找礼赠登记工作台，也可以点「选择礼赠工作台目录」手动定位。工具优先复用浏览器已保存的会话及礼赠工作台快照，必要时填入当前 Windows 用户可解密的聚水潭账号。首次登录如需确认协议、填写验证码或完成二次验证，请在聚水潭页面处理。
3. 登录后打开「库存 → 商品库存（分仓）」，检查左侧仓储范围。EXE 在库存页打开查询面板。

## 篡改猴

1. 在已经安装篡改猴的浏览器中打开 Release 里的 `stock-query.user.js` 并安装，也可将文件拖入篡改猴管理页或复制到新建脚本中保存。
2. 使用原浏览器会话登录聚水潭并打开「库存 → 商品库存（分仓）」。安装后已经打开的页面需要刷新一次，在页面右下角点「库存查询」。

## 查询

- 支持从 Excel 粘贴一列或多列商品编码，也支持用换行、制表符、空格、逗号、分号或顿号分隔。重复编码按首次出现的位置处理。
- 展开原生筛选区，并保留表格中的「序号」「商品编码」「可用数」「仓储方」列。查询会使用原生「重置」清除先前的筛选条件，再读取新搜索的结果。
- 没有库存记录、各仓储方可用数全为 0、查询失败，分别有对应状态。浏览器关闭库存页、会话到期或表格没能读全时，可重新打开页面后再试。
- EXE 的浏览器会话由 WebView2 管理，默认位于 `%LOCALAPPDATA%\JstStockQuery`。如果该目录不可写，工具使用 EXE 同目录的 `JstStockQuery-data`。分发文件和仓库里不含账号、密码、Cookie 或真实库存数据。

## 构建

在本目录运行 `node --test stock-query.test.js`，然后执行 `pwsh -File build.ps1`。构建需要 Windows 自带的 .NET Framework C# 编译器。脚本会从 NuGet 获取指定版本的微软 WebView2 SDK，也可用 `-SdkPackage` 指定本地的官方 SDK 包。交付文件生成于 `dist`。

[Microsoft WebView2 SDK 许可证与第三方声明](WebView2-LICENSE.txt)
