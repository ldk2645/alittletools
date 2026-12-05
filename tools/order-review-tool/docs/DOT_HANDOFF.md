# Dot 接手指南
业务人员需要从本机工作簿中按补贴、平台和商品提取可直接粘贴的订单号及仓库备注。Windows 下载版 v0.1.1 已包含本次 ERP 适配；最大规模性能、第二台目标机验收和最终 v1.0 发布尚待完成。

## 从仓库运行
克隆 ldk2645/alittletools，进入 tools/order-review-tool。使用 Node.js 20+，依次运行 npm ci、npm test、npm start，打开终端地址。从 samples/synthetic-orders.xlsx 开始，或点击界面的模拟订单按钮。回归结果见 [测试记录](TEST_REPORT.md)。重新生成样例可运行 node tools/make-sample.mjs。

## 模块与配置
- server.js 管理回环 HTTP、上传令牌、工作簿会话和存储接口。
- src/workbooks.js 和 workbook-zip.js 校验 ZIP、检测前 30 行并映射 ExcelJS 列；可手选前 100 行表头。必需字段为标签、商品编码、商品名称、线上订单号和平台；「平台站点」可自动映射。config/column-aliases.json 与 platform-aliases.json 可以扩展。
- order-classifier.js 负责国补包含判定、去重和异常。详见 [需求口径](REQUIREMENTS.md)。未知平台按原文保留。已核对本次 ERP 的平台站点并保留其原名；不要仅根据店名猜平台，未核实的缩写不要映射。
- filter-engine.js 执行匹配。group-engine.js 建树并生成各节点输入与可见集合，子节点先继承再缩小。组按源顺序出现。
- remark-engine.js 按订单匹配启用规则，条件内 OR、条件间 AND。多个不同备注先确认；父级复制按当前分组和备注分块。临时编辑只关联当前可见订单。去重平台冲突按首行分组且给出异常，需业务核对。
- json-store.js 实现版本校验、修订号、串行写入、临时文件原子替换。remark-store.js、preset-store.js、view-preferences.js 各自验证结构。损坏文件会明确报错，保留原件；先备份再人工修复。程序仅用于单用户本地运行。
- public/app.js 接入导入、筛选、树、统计及复制。filter-panel.js、group-controls.js、remark-manager.js 分别负责筛选、分组和备注管理。

## 真实数据到达后
私下获取授权样表，勿提交任何客户数据或本机配置。核查表和表头选择、长号与前导零的真实单元格类型、标签包含的歧义、平台别名、订单跨平台冲突及 SKU 多名称。逐行比对原始数、有效数、去重数和各平台可见数，确认去重范围。核对同 SKU 跨仓备注及复制顺序。以最大常见文件检查内存、展开全部和复制性能。对比源文件哈希验证原件只读。变更语义需业务确认并补回归。

## 打包与发布
Windows x64 使用 npm run build:exe，脚本收集运行时、源代码、依赖及模拟数据，嵌入 WinForms 启动器。测试 EXE 使用 --smoke-test --data-dir 隔离目录。验证管理窗口启停、页面和真实浏览器剪贴板，以及重启后备注和方案恢复。最终验收还需第二台目标机验证。当前仓库为用户指定的公开多工具仓库，发布要求该仓库写权限，标签使用 order-review-tool-v版本，避免与其他工具重名。真实适配通过后再创建正式 v1.0 Release。

## v0.1.2 更新
第六个字段为异常类型。mappedRows 按行首先检查线上锁定，返回 lockedRows，后续引擎仅处理其余有效记录。检查页上原始行、首轮排除、有效行及去重数；可用带锁定行的内置模拟表重跑。

## v0.2.0
public/preset-controls.js 管理方案表单和选择状态；public/collection-panel.js 提供编码选择和汇集视图；src/collection.js 先取当前可见商品明细，再按最终备注分块并合并重复订单号。旧版方案缺少 collection 字段时按空选处理。缩放值由浏览器保存，独立于业务方案。

## v0.2.1 节点内编码汇集

`view.collections` 以分组引擎的稳定节点 ID 为键。分类键包含国补状态，分支键还包含分组方式和平台值。渲染商品行时显式传递直属父节点。选择器从节点的可见明细取候选，并保留该节点之前勾选但当前无匹配的编码，供用户移除。预览和复制从同一个 `collectOrders(node, view, …)` 结果读取。每次筛选或切换分组后重新计算。

读取旧视图和方案时保留可选的 `collection` 数组。选择器提供按当前节点匹配的导入按钮。保存、清空某个节点的清单只更新对应的 `collections` 键。回归入口为 `test/collection.test.js`。
