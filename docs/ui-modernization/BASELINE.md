# 基线 dbe7b38
|工具|入口与主要操作|数据及生命周期|修改前测试|
|---|---|---|---|
|透视|server.js / public/index.html，WinForms ManagerForm，127.0.0.1:4177 起，批量导入、独立透视、登记、导出|JournalPivotWorkbench 数据目录；产品筛选/条件由 preferences API 保存。按源站的 localStorage 保存 journal-file-marks-v2 和旧 journal-marks-v1 登记/备注。启动器持有子进程并核对 PID 和实例标识。|npm test，12/19；7 项依赖未跟踪的四份旧业务样表|
|审单|server.js / public/index.html，ManagerForm，4197 起，导入映射、树筛选、备注与复制|OrderReviewTool 或既有便携目录；规则、视图、汇集、方案通过服务端 JSON 持久化。order-review.zoom 在浏览器。|npm test，21/21|
|淘宝|server.js / public/index.html，windows/Launcher.cs，回环随机端口，导入解密、两维筛选、型号汇总、CSV|内置文件缓存 TbPerf，工作簿和备注只在会话内。关闭启动器释放持有的 Node 进程；无旧业务配置同步。|npm test，3/3|
|聚水潭|Desktop.cs / stock-query.user.js，WebView2 和独立油猴脚本，粘贴编码、查询所有授权仓、复制|JstStockQuery 或便携目录；browser 子目录为登录配置文件；不读取浏览器内部数据库。|node --test stock-query.test.js，4/4|

三个 Node 工具均可 npm start。启动器内嵌 Node 和压缩包；透视和审单用现有 --smoke-test / --window-test / --no-browser。淘宝另有 --ready-file。聚水潭采用 Microsoft.Web.WebView2 1.0.2903.40，net462 托管库和 win-x64 loader，系统需要已有 WebView2 Runtime。旧版三个 Node 工具使用外部浏览器。管理窗口和浏览器的缩放、存储、退出行为并不等价。
