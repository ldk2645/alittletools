# 测试与交付报告

## 回归与构建

|工具|本机 Windows x64 结果|验证内容|
|---|---|---|
|透视 1.4.0|19/19；EXE 构建通过|多文件独立透视、筛选、登记、备注、导出、HTTP 错误处理。原先依赖工作区外文件的 7 个用例改用可复现的合成工作簿。|
|审单 0.3.0|21/21；EXE 构建通过|过滤与分类顺序、去重、节点范围、冲突、汇集与复制。浏览器另测三栏与原树切换。|
|淘宝 1.2.0|12/12；EXE 构建通过|普通及加密工作簿、错误密码、缺表头、净进销、旧表头、未知成本、利息与扣罚冲回、部门调节、订单关联及长标识。|
|聚水潭 1.1.0|4/4；EXE 与油猴脚本构建通过|编码拆分、批次限制、零/负库存、无匹配及错误数据；另外在拦截网络的模拟库存页验证脚本面板与重复提示。|

在每个 Node 工具目录分别执行 `npm test` 和 `npm run build:exe`。聚水潭执行 `node --test stock-query.test.js` 和 `.\build.ps1`。根目录执行 `node shared-ui/sync.mjs --check`，并用四个独立 Windows CI 作业验证干净检出构建。现有基线见 [BASELINE](BASELINE.md)。

## 浏览器与真实桌面检查

从仓库根目录运行 `node docs/ui-modernization/verify-browser.cjs`。环境变量 JOURNAL_PLAYWRIGHT 指向已安装的 playwright-core，CHROME_PATH 指向本机 Chromium/Chrome；三个工具的 npm 依赖需已安装。测试通过。覆盖损坏输入、合成工作簿导入、型号详情、实际剪贴板单格/矩形/列/行、原值与百分比显示值、原样长订单号、手工原因、同名型号跨工作簿隔离、编辑框原文复制、CSV 与 TSV 公式转义、深色净销量卡片文字对比度至少 4.5:1、完整范围 CSV 下载、树与三栏、透视登记导入/重复/撤回和聚水潭模拟页。浏览器场景未产生未捕获的页面脚本错误。

把三个本地业务 EXE 分别复制到源码目录以外，再逐一运行以下命令。测试实际启动 WinForms/WebView2，检查仅有一个可见窗体、DOM 已完成并含业务页 main 和显示设置按钮，发起最大化及恢复操作，然后关闭业务窗口并检查启动器退出。三个均通过。JST 未进行真实登录测试。

```powershell
$env:JOURNAL_QA_DIR = Join-Path $PWD 'test-output'
node docs/ui-modernization/verify-native.cjs '<EXE 的绝对路径>' --data-dir '<独立的测试数据目录>'
node docs/ui-modernization/verify-native.cjs '<EXE 的绝对路径>' --default-data
```

另在实际交付目录无参数直接启动三个 EXE。每个实例均只显示一个顶层窗口，启动一个 Node 子进程。最小化后再次启动，第二进程正常退出，第一窗口恢复。关闭主窗口后确认原 Node 子进程已退出。审单既有预设与视图文件的 SHA-256 保持不变。系统外壳启动曾显示 Windows 文件安全提示，此处无参数测试使用直接进程启动，不覆盖系统提示。

测试宿主使用上述可写探针目录。初次使用系统临时目录的探针未取得就绪记录；单凭 UI Automation 读取状态栏文本也不能验证页面已经加载。最终结果取自实际 WebView2 DOM。浏览器截图不用于证明原生剪贴板、DPI 或窗口边界。

本机用原样表只读比较了旧版和新版各经营范围的既有汇总字段。保留六个指标、退货、金额精度及既有亏损口径。新字段的覆盖情况与原因见 [字段核查](TAOBAO_FIELD_AUDIT.md)。

### 日报核对

使用本机打包的淘宝 1.2.0 导入两份用户指定的加密明细，复核文件名取密、筛选范围、按元显示、两种毛利率、扣罚说明、退货、日报标签、费用合计、人工批注恢复及 CSV 列宽。两份日报共 18 行，销售额为零时统一显示横线。人工批注保存在本机，CI 构建使用通用分析逻辑。相关测试用例见 tools/taobao-performance/test/daily.test.js。

## 截图索引

|浏览器状态|视口或条件|截图|
|---|---|---|
|旧版淘宝空状态、审单树|改版前留存的合成输入|[淘宝](screenshots/baseline-taobao-import.png)、[审单](screenshots/baseline-review-tree.png)|
|淘宝导入、文件错误|1280×800 浅色|[空状态](screenshots/taobao-import.png)、[损坏文件](screenshots/taobao-error.png)|
|淘宝型号详情、设置|1280×800，人工原因与原始号均为模拟数据|[详情](screenshots/taobao-detail.png)、[深色设置](screenshots/taobao-dark-settings.png)|
|淘宝放大|125% 切换后再切到 150% 截图|[150% 深色](screenshots/taobao-dark-150.png)|
|透视结果|1280×800，合成批量工作簿|[透视](screenshots/pivot-results.png)|
|审单三栏、窄屏|1920×1080 与 800×600、175%|[三栏](screenshots/review-columns.png)、[窄屏](screenshots/review-narrow.png)|
|聚水潭面板|1280×800，模拟库存页|[仓储面板](screenshots/stock-mock.png)|

## 本机交付物完整性

以下是本机交付副本的**文件**摘要。编译器、构建时间、内置 Node 版本和打包环境可影响 CI 文件摘要。

|文件|字节数|SHA-256|
|---|---:|---|
|Excel透视工作台_v1.4.0.exe|46604288|E0CE4A65D19304CE0CE624A203C0333275750DA83D1570C873A7E20626874D54|
|Excel审单工作台_v0.3.0.exe|46585856|65E25B48109A1E7EC6A1F38E412E5850A6DC4E6759EF0092E647540ACE7C5BBB|
|淘宝经营汇总_v1.2.0.exe|49634816|6EF5EC36D2F74375AAF0C0210EADE8036CBC805F3B24B8F46CB335C6EDE49164|
|JstStockQuery-v1.1.0.exe|890368|388AB43E0D76EB5C0F5BF32A4988EFDB560C3A95014E3A7D9D53154D8EF4E6D8|
|stock-query.user.js|23249|8FF775574E4A8ADB0AE13CC98CE87F86714CF64B2AD1CA5A432CA569FA0FA801|

## 尚未实测

真实聚水潭账号、仓储授权与全量分页；不同物理屏幕和 Windows DPI；缺失 Runtime 的电脑；运行中服务崩溃及端口被其他程序占用；原生文件选择、拖放、剪贴板权限拒绝和下载对话框；所有界面的 WCAG AA 对比度与屏幕阅读器；在其他 Excel 版本粘贴复杂 TSV；旧用户电脑上的实际配置回退。以上场景保留为 [发布检查项](RELEASE_CHECKLIST.md)。
