using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class BusinessWindow {
    private static readonly string ProbeFile = ProbePath();

    private static string ProbePath() {
        string[] args = Environment.GetCommandLineArgs();
        int i = Array.IndexOf(args, "--native-result");
        return i >= 0 && i + 1 < args.Length ? Path.GetFullPath(args[i + 1]) : null;
    }

    private static void Probe(string stage) {
        if (ProbeFile != null) File.AppendAllText(ProbeFile, stage + Environment.NewLine);
    }

    internal static bool ActivateExisting(string key) {
        EventWaitHandle signal;
        for (int i = 0; i < 12; i++) {
            if (EventWaitHandle.TryOpenExisting(key + "-activate", out signal)) {
                using (signal) return signal.Set();
            }
            Thread.Sleep(80);
        }
        return false;
    }

    private static byte[] Bytes(string name) {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var buffer = new MemoryStream()) {
            stream.CopyTo(buffer);
            return buffer.ToArray();
        }
    }

    private static Assembly ResolveSdk(object sender, ResolveEventArgs e) {
        string name = new AssemblyName(e.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        return Assembly.Load(Bytes(name + ".dll"));
    }

    internal static void Run(string title, string directory, string key, Func<CancellationToken, string> startServer) {
        AppDomain.CurrentDomain.AssemblyResolve += ResolveSdk;
        try {
            using (var window = new Form { Text = title, AutoScaleMode = AutoScaleMode.Dpi })
            using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, key + "-activate"))
            using (var timer = new System.Windows.Forms.Timer { Interval = 200 })
            using (var cancellation = new CancellationTokenSource()) {
                window.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                JournalWindowState.Attach(window, directory, Screen.FromPoint(Cursor.Position));
                timer.Tick += (s, e) => {
                    if (!signal.WaitOne(0)) return;
                    if (window.WindowState == FormWindowState.Minimized) window.WindowState = FormWindowState.Normal;
                    window.Activate();
                };
                timer.Start();
                var strip = new StatusStrip();
                var status = new ToolStripStatusLabel { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
                var version = new ToolStripStatusLabel("v" + Assembly.GetExecutingAssembly().GetName().Version.ToString(3));
                var retry = new ToolStripButton("重试") { Enabled = false };
                var fallback = new ToolStripButton("在浏览器打开") { Enabled = false };
                var diagnostics = new ToolStripButton("诊断信息");
                var progress = new ToolStripProgressBar { Style = ProgressBarStyle.Marquee };
                strip.Items.AddRange(new ToolStripItem[] { status, progress, version, retry, diagnostics, fallback });
                var message = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
                    Font = new Font("Microsoft YaHei UI", 13), ForeColor = Color.FromArgb(24, 92, 55),
                    BackColor = Color.FromArgb(245, 247, 246), Padding = new Padding(24) };
                window.Controls.Add(message);
                window.Controls.Add(strip);

                Uri origin = null;
                Task<string> startup = null;
                Control browser = null;
                Action<string> error = description => {
                    if (window.IsDisposed || cancellation.IsCancellationRequested) return;
                    message.Text = description;
                    message.BringToFront();
                    status.Text = "启动失败";
                    progress.Visible = false;
                    retry.Enabled = true;
                    if (ProbeFile != null) {
                        Probe("FAIL startup");
                        window.BeginInvoke(new Action(window.Close));
                    }
                };
                fallback.Click += (s, e) => {
                    try {
                        Process.Start(new ProcessStartInfo(origin.AbsoluteUri) { UseShellExecute = true });
                        status.Text = "浏览器模式 · 关闭本窗口会结束服务";
                        window.WindowState = FormWindowState.Minimized;
                    } catch (Exception ex) { status.Text = "浏览器打开失败：" + ex.Message; }
                };
                diagnostics.Click += (s, e) => {
                    string logs = Path.Combine(directory, "logs");
                    try {
                        if (Directory.Exists(logs)) Process.Start(new ProcessStartInfo(logs) { UseShellExecute = true });
                        else MessageBox.Show(window, status.Text + "\n" + directory, "启动状态");
                    } catch (Exception ex) { MessageBox.Show(window, ex.Message, title); }
                };
                Func<Task> start = async () => {
                    retry.Enabled = false;
                    progress.Visible = true;
                    if (browser != null) { browser.Dispose(); browser = null; }
                    if (origin == null) {
                        message.Text = status.Text = "正在准备运行环境并启动本机服务…";
                        try {
                            startup = Task.Run(() => startServer(cancellation.Token));
                            string url = await startup;
                            if (cancellation.IsCancellationRequested) return;
                            var address = new Uri(url);
                            if (address.Scheme != "http" || address.Host != "127.0.0.1") throw new IOException("无效的本机地址。");
                            origin = address;
                            fallback.Enabled = true;
                            Probe("service-ready");
                        } catch (Exception ex) {
                            error("无法启动本机服务。\n" + ex.Message);
                            return;
                        }
                    }
                    message.Text = status.Text = "正在初始化 WebView2…";
                    try {
                        string sdk = Path.Combine(directory, "wv2-sdk-1.0.2903.40");
                        Directory.CreateDirectory(sdk);
                        string loader = Path.Combine(sdk, "WebView2Loader.dll");
                        byte[] bytes = Bytes("WebView2Loader.dll");
                        if (!File.Exists(loader) || !File.ReadAllBytes(loader).SequenceEqual(bytes)) File.WriteAllBytes(loader, bytes);
                        browser = await LoadPage(window, origin, directory, sdk, status, progress, error);
                    } catch (Exception ex) {
                        error("内置页面启动失败，请重试或点击下方的「在浏览器打开」。\n" + ex.Message);
                    }
                };
                window.FormClosing += (s, e) => cancellation.Cancel();
                retry.Click += async (s, e) => await start();
                window.Shown += async (s, e) => await start();
                Application.Run(window);
                // Wait for extraction or child creation to finish before the launcher's finally stops it.
                if (startup != null && !startup.IsCompleted) {
                    try { startup.Wait(); } catch (AggregateException) { }
                }
            }
        } finally {
            AppDomain.CurrentDomain.AssemblyResolve -= ResolveSdk;
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static async Task<Control> LoadPage(Form window, Uri origin, string directory, string sdk,
            ToolStripStatusLabel status, ToolStripProgressBar progress, Action<string> error) {
        CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(directory, "browser-v1"));
        if (window.IsDisposed) return null;
        var view = new WebView2 { Dock = DockStyle.Fill };
        window.Controls.Add(view);
        // Keep the status strip outside the fill area, even when it is the only available fallback.
        window.Controls.SetChildIndex(view, 0);
        try {
            await view.EnsureCoreWebView2Async(env);
            if (window.IsDisposed) return null;
            var core = view.CoreWebView2;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.NewWindowRequested += (s, e) => e.Handled = true;
            core.NavigationStarting += (s, e) => {
                Uri target;
                e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out target)
                    || target.GetLeftPart(UriPartial.Authority) != origin.GetLeftPart(UriPartial.Authority);
            };
            core.NavigationCompleted += async (s, e) => {
                if (view.IsDisposed) return;
                if (!e.IsSuccess) { error("页面加载失败，请重试。\n" + e.WebErrorStatus); return; }
                progress.Visible = false;
                status.Text = "就绪 · 本机工作区";
                view.BringToFront();
                view.Focus();
                if (ProbeFile == null) return;
                try {
                    string ready = await core.ExecuteScriptAsync("document.readyState");
                    string workspace = await core.ExecuteScriptAsync("Boolean(document.querySelector('main') && document.querySelector('.jw-settings'))");
                    Probe(workspace == "true" ? "PASS business DOM " + ready : "FAIL business DOM");
                    Probe("visible-forms " + Application.OpenForms.Cast<Form>().Count(f => f.Visible));
                    window.WindowState = FormWindowState.Maximized;
                    window.WindowState = FormWindowState.Normal;
                } catch (Exception ex) { Probe("probe-failed " + ex.GetType().Name); }
                if (!window.IsDisposed) window.BeginInvoke(new Action(window.Close));
            };
            Probe("webview-initialized");
            status.Text = "正在加载本机页面…";
            core.Navigate(origin.AbsoluteUri);
            return view;
        } catch {
            view.Dispose();
            throw;
        }
    }
}
