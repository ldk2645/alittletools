using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Excel 审单工作台")]
[assembly: AssemblyProduct("Excel 审单工作台")]
[assembly: AssemblyVersion("0.3.0.0")]
[assembly: AssemblyFileVersion("0.3.0.0")]

internal static class Program {
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
    internal static readonly object JsonGate = new object();
    internal static string Serialize(object value) { lock (JsonGate) return Json.Serialize(value); }
    internal static Dictionary<string, object> Parse(string value) { lock (JsonGate) return Json.Deserialize<Dictionary<string, object>>(value); }
    internal static void Open(string value) { Process.Start(new ProcessStartInfo(value) { UseShellExecute = true }); }
    [STAThread]
    private static int Main(string[] args) {
        bool smoke = Array.IndexOf(args, "--smoke-test") >= 0;
        bool noBrowser = Array.IndexOf(args, "--no-browser") >= 0;
        bool windowTest = Array.IndexOf(args, "--window-test") >= 0;
        string dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OrderReviewTool");
        string portable = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "审单工作台数据");
        if (Directory.Exists(portable)) dataRoot = portable;
        int port = 4197;
        for (int i = 0; i + 1 < args.Length; i++) {
            if (args[i] == "--data-dir") dataRoot = Path.GetFullPath(args[++i]);
            else if (args[i] == "--port") port = int.Parse(args[++i]);
        }
        Directory.CreateDirectory(dataRoot);
        File.AppendAllText(Path.Combine(dataRoot, "launcher-stage.log"), DateTime.Now.ToString("s") + " main entered\r\n", Encoding.UTF8);
        bool first;
        using (var mutex = new Mutex(true, "Local\\OrderReviewTool-" + HashText(dataRoot.ToUpperInvariant()).Substring(0, 20), out first)) {
            if (!first) {
                if (!smoke) { try { var state = Parse(File.ReadAllText(Path.Combine(dataRoot, "instance.json"))); if ((string)state["buildId"] != BuildInfo.Id) MessageBox.Show("旧版工作台仍在运行，请先导出需要保存的结果并关闭旧版管理窗口，再打开此版本。", "切换工作台版本"); else Open((string)state["url"]); } catch { MessageBox.Show("工作台已在运行，请使用已打开的管理窗口。", "Excel 审单工作台"); } }
                return smoke ? 2 : 0;
            }
            var bundle = new Bundle(dataRoot, port);
            try {
                if (smoke) {
                    bundle.Start(CancellationToken.None);
                    var evidence = bundle.VerifyWorkflow();
                    evidence["passed"] = true;
                    File.WriteAllText(Path.Combine(dataRoot, "smoke-result.json"), Serialize(evidence), Encoding.UTF8);
                } else {
                    if (windowTest) {
                        Task.Delay(30000).ContinueWith(task => {
                            File.WriteAllText(Path.Combine(dataRoot, "window-test.json"), Serialize(new { passed = false, error = "Window startup timed out" }), Encoding.UTF8);
                            bundle.Stop(); Environment.Exit(1);
                        });
                    }
                    File.AppendAllText(Path.Combine(dataRoot, "launcher-stage.log"), "initializing windows forms\r\n", Encoding.UTF8);
                    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
                    var form = new ManagerForm(bundle, !noBrowser && !windowTest, windowTest);
                    File.AppendAllText(Path.Combine(dataRoot, "launcher-stage.log"), "manager created\r\n", Encoding.UTF8);
                    Application.Run(form);
                    if (windowTest && (!File.Exists(Path.Combine(dataRoot, "window-test.json")) || !(bool)Parse(File.ReadAllText(Path.Combine(dataRoot, "window-test.json")))["passed"])) throw new Exception("管理窗口启动验证失败。");
                }
                return 0;
            } catch (Exception ex) {
                File.WriteAllText(Path.Combine(dataRoot, "launcher-error.log"), ex.ToString(), Encoding.UTF8);
                if (smoke) File.WriteAllText(Path.Combine(dataRoot, "smoke-result.json"), Serialize(new { passed = false, error = ex.Message }), Encoding.UTF8);
                else MessageBox.Show(ex.Message + "\n\n日志位置：" + dataRoot, "工作台启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            } finally { bundle.Stop(); mutex.ReleaseMutex(); }
        }
    }
    internal static string HashText(string value) { using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-", "").ToLowerInvariant(); }
}

internal sealed class Bundle {
    internal readonly string DataRoot;
    internal readonly string Logs;
    internal string Url { get; private set; }
    private readonly int port;
    private readonly object gate = new object();
    private readonly object logGate = new object();
    private Process child;
    private string instanceId;
    private string appRoot;
    internal Bundle(string dataRoot, int port) { DataRoot = dataRoot; this.port = port; Logs = Path.Combine(DataRoot, "logs"); Directory.CreateDirectory(Logs); }
    internal bool Running { get { lock (gate) { try { return child != null && !child.HasExited; } catch { return false; } } } }
    private void Log(string filename, string value) { if (value == null) return; lock (logGate) File.AppendAllText(Path.Combine(Logs, filename), value + Environment.NewLine, Encoding.UTF8); }
    private void Extract(CancellationToken cancel) {
        string cache = Path.Combine(DataRoot, "releases"); Directory.CreateDirectory(cache);
        string release = Path.Combine(cache, "0.3.0-" + BuildInfo.Id);
        appRoot = Path.Combine(release, "app");
        if (File.Exists(Path.Combine(release, ".ready")) && File.Exists(Path.Combine(release, "node.exe"))) return;
        string staging = Path.Combine(cache, ".extract-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try {
            using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")) {
                if (payload == null) throw new Exception("内置运行文件缺失，请重新取得完整 EXE。");
                using (var sha = SHA256.Create()) {
                    string actual = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").ToLowerInvariant();
                    if (actual != BuildInfo.Sha256) throw new Exception("内置文件校验失败，请重新取得完整 EXE。");
                }
                payload.Position = 0;
                using (var zip = new ZipArchive(payload, ZipArchiveMode.Read)) {
                    foreach (var entry in zip.Entries) {
                        cancel.ThrowIfCancellationRequested();
                        string target = Path.GetFullPath(Path.Combine(staging, entry.FullName));
                        if (!target.StartsWith(Path.GetFullPath(staging) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new Exception("内置文件路径无效。");
                        if (entry.FullName.EndsWith("/")) Directory.CreateDirectory(target);
                        else { Directory.CreateDirectory(Path.GetDirectoryName(target)); using (var source = entry.Open()) using (var output = File.Create(target)) source.CopyTo(output); }
                    }
                }
            }
            cancel.ThrowIfCancellationRequested();
            File.WriteAllText(Path.Combine(staging, ".ready"), BuildInfo.Sha256);
            Directory.Move(staging, release);
        } catch {
            string absoluteStage = Path.GetFullPath(staging);
            if (absoluteStage.StartsWith(Path.GetFullPath(cache) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) && Directory.Exists(absoluteStage)) Directory.Delete(absoluteStage, true);
            throw;
        }
    }
    internal void Start(CancellationToken cancel) {
        if (Running) return;
        try {
            Extract(cancel); cancel.ThrowIfCancellationRequested();
            string release = Path.GetDirectoryName(appRoot);
            string runtimeFile = Path.Combine(appRoot, ".runtime", "server.json");
            if (File.Exists(runtimeFile)) File.Delete(runtimeFile);
            instanceId = Guid.NewGuid().ToString("N");
            var start = new ProcessStartInfo(Path.Combine(release, "node.exe"), "\"" + Path.Combine(appRoot, "server.js") + "\"") {
                WorkingDirectory = appRoot, UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            start.EnvironmentVariables["PORT"] = port.ToString();
            start.EnvironmentVariables["ORDER_REVIEW_DATA_DIR"] = DataRoot;
            start.EnvironmentVariables["ORDER_REVIEW_INSTANCE_ID"] = instanceId;
            start.EnvironmentVariables["ORDER_REVIEW_SAMPLE_DIR"] = Path.Combine(release, "examples");
            // The binary and dependencies are bundled; inherited NODE_OPTIONS must not alter them.
            start.EnvironmentVariables.Remove("NODE_OPTIONS"); start.EnvironmentVariables.Remove("NODE_PATH");
            var process = new Process { StartInfo = start };
            process.OutputDataReceived += (sender, e) => Log("server.log", e.Data);
            process.ErrorDataReceived += (sender, e) => Log("server-error.log", e.Data);
            lock (gate) { child = process; process.Start(); process.BeginOutputReadLine(); process.BeginErrorReadLine(); }
            for (int i = 0; i < 200; i++) {
                cancel.ThrowIfCancellationRequested();
                if (process.HasExited) throw new Exception("服务启动失败，请点击“查看日志”。");
                try {
                    if (File.Exists(runtimeFile)) {
                        var runtime = Program.Parse(File.ReadAllText(runtimeFile)); string url = (string)runtime["url"];
                        var health = Program.Parse(Encoding.UTF8.GetString(Http(url + "/api/health", null)));
                        if ((string)health["app"] == "order-review-tool" && Convert.ToInt32(health["pid"]) == process.Id && (string)health["instanceId"] == instanceId) {
                            Url = url;
                            File.WriteAllText(Path.Combine(DataRoot, "instance.json"), Program.Serialize(new { url = Url, managerPid = Process.GetCurrentProcess().Id, nodePid = process.Id, buildId = BuildInfo.Id }), Encoding.UTF8);
                            return;
                        }
                    }
                } catch (WebException) { } catch (ArgumentException) { } catch (InvalidOperationException) { } catch (IOException) { }
                Thread.Sleep(100);
            }
            throw new Exception("服务启动超时，请点击“查看日志”检查原因。");
        } catch { Stop(); throw; }
    }
    internal void Stop() {
        lock (gate) {
            if (child != null) { try { if (!child.HasExited) { child.Kill(); child.WaitForExit(3000); } } catch { } child.Dispose(); child = null; }
            Url = null;
            try { File.Delete(Path.Combine(DataRoot, "instance.json")); } catch { }
        }
    }
    private static byte[] Http(string url, object body) {
        var request = (HttpWebRequest)WebRequest.Create(url); request.Proxy = null; request.Timeout = 10000; request.ReadWriteTimeout = 10000;
        if (body != null) {
            request.Method = "POST"; request.ContentType = "application/json"; byte[] bytes = Encoding.UTF8.GetBytes(Program.Serialize(body)); request.ContentLength = bytes.Length;
            using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
        }
        using (var response = request.GetResponse()) using (var stream = response.GetResponseStream()) using (var data = new MemoryStream()) { stream.CopyTo(data); return data.ToArray(); }
    }
    private Dictionary<string, object> Api(string route, object body) { return Program.Parse(Encoding.UTF8.GetString(Http(Url + route, body))); }
    internal Dictionary<string, object> VerifyWorkflow() {
        foreach (string module in new string[] { "filter-engine", "group-engine", "remark-engine", "collection" }) Http(Url + "/engine/" + module + ".js", null);
        var sample = Api("/api/sample", new { });
        var orders = Api("/api/orders", new { token = sample["token"], sheet = 0, header = 1, mapping = new { tags = 0, productCode = 1, productName = 2, orderId = 3, platform = 4, exceptionType = 5 } });
        if (Convert.ToInt32(orders["lockedRows"]) != 1 || ((System.Collections.IList)orders["orders"]).Count != 8) throw new Exception("示例读取失败");
        return new Dictionary<string, object> { { "version", "0.3.0" }, { "sample", "passed" } };
    }
}

internal sealed class ManagerForm : Form {
    private readonly Bundle bundle;
    private readonly CancellationTokenSource cancellation = new CancellationTokenSource();
    private readonly Label status = new Label();
    private readonly LinkLabel address = new LinkLabel();
    private readonly Button browser = new Button();
    private readonly Button toggle = new Button();
    private readonly System.Windows.Forms.Timer monitor = new System.Windows.Forms.Timer { Interval = 1500 };
    private bool closing;
    private readonly bool windowTest;
    internal ManagerForm(Bundle bundle, bool autoOpen, bool windowTest = false) {
        this.windowTest = windowTest;
        this.bundle = bundle;
        Text = "Excel 审单工作台";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.Sizable;
        MaximizeBox = true;
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96F, 96F);
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        MinimumSize = new Size(Math.Min(440,screen.Width), Math.Min(300,screen.Height));
        ClientSize = new Size(Math.Min(920,screen.Width * 2 / 3), Math.Min(500,screen.Height * 2 / 3));
        Font = new Font("Microsoft YaHei UI", 12F);
        BackColor = Color.FromArgb(245, 249, 249);
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(24), ColumnCount = 1, RowCount = 6, AutoScroll = true };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100F));
        for (int i = 0; i < 4; i++) layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100F));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Controls.Add(layout);
        layout.Controls.Add(new Label { Text = Text, AutoSize = true, Font = new Font(Font.FontFamily,20F,FontStyle.Bold), ForeColor = Color.FromArgb(24,51,61) },0,0);
        layout.Controls.Add(new Label { Text = "订单筛选 · 动态分组 · 商品汇集", AutoSize = true, Margin = new Padding(3,6,3,18) },0,1);
        status.Text = "正在准备内置运行环境…"; status.AutoSize = true; status.Dock = DockStyle.Fill; layout.Controls.Add(status,0,2);
        address.AutoSize = true; address.LinkColor = Color.FromArgb(33,115,70);
        address.LinkClicked += (s,e) => OpenBrowser(); layout.Controls.Add(address,0,3);
        var buttons = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Top, WrapContents = true, Padding = new Padding(0,10,0,0) };
        layout.Controls.Add(buttons,0,4);
        browser.Text = "打开工作台"; browser.BackColor = Color.FromArgb(33,115,70); browser.ForeColor = Color.White; browser.FlatStyle = FlatStyle.Flat; browser.Enabled = false; browser.Click += (s,e) => OpenBrowser();
        toggle.Text = "启动中…"; toggle.Enabled = false; toggle.Click += (s,e) => { if (bundle.Running) { bundle.Stop(); SetStopped(); } else BeginStart(true); };
        var logs = new Button { Text = "查看日志" }; logs.Click += (s,e) => Program.Open(bundle.Logs);
        foreach (var button in new Button[] {browser,toggle,logs}) { button.AutoSize = true; button.Padding = new Padding(10,4,10,4); buttons.Controls.Add(button); }
        layout.Controls.Add(new Label { Text = "关闭此窗口会停止本机服务。", AutoSize = true, ForeColor = Color.FromArgb(82,100,93) },0,5);
        Shown += (s, e) => BeginStart(autoOpen);
        monitor.Tick += (s, e) => { if (browser.Enabled && !bundle.Running) SetStopped(); };
        monitor.Start();
        FormClosing += (s, e) => { closing = true; monitor.Stop(); monitor.Dispose(); cancellation.Cancel(); bundle.Stop(); };
    }
    private void OpenBrowser() { if (bundle.Running && bundle.Url != null) { try { Program.Open(bundle.Url); } catch (Exception ex) { MessageBox.Show("请在浏览器打开 " + bundle.Url + "\n" + ex.Message, "打开工作台"); } } }
    private void SetStopped() { status.Text = "服务已停止，可点击“启动服务”重新打开。"; status.ForeColor = Color.FromArgb(110, 124, 132); address.Text = ""; toggle.Text = "启动服务"; toggle.Enabled = true; browser.Enabled = false; }
    private async void BeginStart(bool autoOpen) {
        toggle.Enabled = false; browser.Enabled = false; status.Text = "正在准备内置环境并启动…"; status.ForeColor = Color.FromArgb(98, 121, 128); toggle.Text = "启动中…";
        try {
            await Task.Run(() => bundle.Start(cancellation.Token));
            if (closing) return;
            status.Text = "服务运行中 · v0.3.0"; status.ForeColor = Color.FromArgb(33, 115, 70); address.Text = bundle.Url;
            toggle.Text = "停止服务"; toggle.Enabled = true; browser.Enabled = true; if (autoOpen) BusinessWindow.Open(this, bundle.Url, bundle.DataRoot);
            if (windowTest) {
                int before = Controls[0].Width;
                Width = Width > MinimumSize.Width + 60 ? Width - 50 : Width + 50;
                PerformLayout();
                if (before == Controls[0].Width || !MaximizeBox || FormBorderStyle != FormBorderStyle.Sizable) throw new Exception("管理窗口自适应检查失败");
                File.WriteAllText(Path.Combine(bundle.DataRoot, "window-test.json"), Program.Serialize(new { passed = true, shown = Visible, handleCreated = IsHandleCreated, browserEnabled = browser.Enabled, stopEnabled = toggle.Enabled, url = bundle.Url }), Encoding.UTF8);
                Close();
            }
        } catch (OperationCanceledException) { } catch (Exception ex) { if (!closing) { SetStopped(); status.Text = "启动失败：" + ex.Message; status.ForeColor = Color.FromArgb(160, 46, 63); } }
    }
}
