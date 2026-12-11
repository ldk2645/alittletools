# 实现与维护入口

|工作台|主要改动|代码入口|
|---|---|---|
|透视|可收起文件导航、固定查找工具栏与透视设置侧栏。独立文件统计、登记、备注、导出仍调用原逻辑。登记增加源站之间的显式迁移。|tools/excel-pivot-workbench/public/app.js、migration.js|
|审单|默认树视图，增加分类、分组、订单三级浏览。两种视图使用同一批订单、节点筛选、冲突检查和复制函数。可记住视图模式。|tools/order-review-tool/public/app.js|
|聚水潭|可收起和调宽的侧面板、重复提示、批量查询状态与 TSV。页面仍负责权限、登录和仓储范围。|tools/jst-stock-query/stock-query.user.js、Desktop.cs|
|淘宝|保留原汇总，按型号追加进销差额、毛利调节和订单追溯。表格搜索仅影响可见行；CSV 维持经营者＋平台范围。|tools/taobao-performance/src/{report,loss-analysis,reconciliation,order-trace}.js、public/{analysis-ui,grid}.js|

三个本地工具各有自己的 Node 服务、端口和进程。启动器准备资源并检查就绪，再由 WinForms 创建带原生标题栏的业务窗口。BusinessWindow.cs 使用嵌入的托管 DLL 及 x64 loader；导航仅允许当前回环源，拒绝新窗口，未开启网页调用宿主对象的能力。业务窗口关闭会通知原管理器结束自己的服务。从状态栏切到浏览器时，管理器继续持有服务。启动失败可重试、查看诊断或使用浏览器。聚水潭保留独立在线 WebView2 和原登录实现。

WindowState.cs 保存正常边界和最大化标记，恢复时根据可用显示器工作区约束位置。管理器沿用原来的生命周期与界面，初始化阶段和业务页面分属两个窗体。显示偏好和登记迁移见 [迁移说明](MIGRATION.md)。各项目独立编译，CI 在四个独立 Windows 作业上传包。
