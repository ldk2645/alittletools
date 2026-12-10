using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("聚水潭分仓库存查询")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Program
{
    internal static readonly string DataDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JstStockQuery");

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibrary(string fileName);

    [STAThread]
    private static void Main()
    {
        if (Environment.GetCommandLineArgs().Contains("--version")) return;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var instance = new Mutex(false, @"Local\Alittletools.JstStockQuery"))
        {
            bool ownsMutex;
            try { ownsMutex = instance.WaitOne(0); }
            catch (AbandonedMutexException) { ownsMutex = true; }
            if (!ownsMutex)
            {
                MessageBox.Show("库存查询窗口已打开。", "聚水潭分仓库存");
                return;
            }
            try
            {
                LoadWebView();
                RunWindow();
            }
            catch (Exception)
            {
                MessageBox.Show("无法启动库存查询。请检查本机的 WebView2 运行时和当前用户目录的访问权限。",
                    "聚水潭分仓库存", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally { instance.ReleaseMutex(); }
        }
    }

    private static void LoadWebView()
    {
        var sdk = Path.Combine(DataDirectory, "webview2-1.0.2903.40");
        Directory.CreateDirectory(sdk);
        foreach (var name in new[] { "WebView2Loader.dll", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll" })
        {
            var path = Path.Combine(sdk, name);
            using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var data = new MemoryStream())
            {
                resource.CopyTo(data);
                var bytes = data.ToArray();
                if (!File.Exists(path) || !bytes.SequenceEqual(File.ReadAllBytes(path)))
                    File.WriteAllBytes(path, bytes);
            }
        }
        if (LoadLibrary(Path.Combine(sdk, "WebView2Loader.dll")) == IntPtr.Zero)
            throw new InvalidOperationException("WebView2Loader");
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) =>
        {
            var name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.LoadFrom(Path.Combine(sdk, name + ".dll"));
        };
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void RunWindow() { Application.Run(new StockWindow()); }
}

internal sealed class StockWindow : Form
{
    private const string LoginEntry = "https://dopre.jushuitan.com/";
    private const string ErpEntry = "https://www.erp321.com/epaas";
    private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    private readonly Label status = new Label { AutoSize = true, Margin = new Padding(12, 10, 0, 0) };
    private readonly Button home = new Button { Text = "打开聚水潭", AutoSize = true, Enabled = false };
    private readonly Button select = new Button { Text = "选择礼赠工作台目录", AutoSize = true, Enabled = false };
    private readonly string configuredPath = Path.Combine(Program.DataDirectory, "workbench-path.txt");
    private string workbench;
    private string restoreScript;
    private bool loginAttempted;
    private bool noticeAttempted;

    internal StockWindow()
    {
        Text = "聚水潭分仓库存查询";
        Font = new Font("Microsoft YaHei UI", 9F);
        ClientSize = new Size(1180, 800);
        MinimumSize = new Size(650, 480);
        StartPosition = FormStartPosition.CenterScreen;
        var bar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 39, WrapContents = false, Padding = new Padding(7, 3, 0, 0), BackColor = Color.FromArgb(234, 243, 238) };
        bar.Controls.AddRange(new Control[] { home, select, status });
        Controls.Add(view);
        Controls.Add(bar);
        status.Text = "正在启动浏览器…";
        home.Click += (sender, args) => view.CoreWebView2.Navigate(ErpEntry);
        select.Click += SelectWorkbench;
        Shown += Initialize;
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.DataDirectory, "browser"));
            await view.EnsureCoreWebView2Async(environment);
            var browser = view.CoreWebView2;
            browser.Settings.IsPasswordAutosaveEnabled = false;
            browser.Settings.IsGeneralAutofillEnabled = false;
            browser.Settings.IsWebMessageEnabled = false;
            browser.NewWindowRequested += (s, request) =>
            {
                Uri address;
                if (Uri.TryCreate(request.Uri, UriKind.Absolute, out address) && WorkbenchLogin.IsErpAddress(address))
                    browser.Navigate(address.AbsoluteUri);
                request.Handled = true;
            };
            browser.NavigationCompleted += Navigated;
            using (var script = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("stock-query.user.js")))
            {
                await browser.AddScriptToExecuteOnDocumentCreatedAsync("window.__jstStockDesktop=true;");
                await browser.AddScriptToExecuteOnDocumentCreatedAsync(await script.ReadToEndAsync());
            }
            workbench = WorkbenchLogin.Find(configuredPath);
            await OpenWorkbench();
            home.Enabled = select.Enabled = true;
        }
        catch (Exception)
        {
            status.Text = "浏览器启动失败，请检查 Microsoft Edge WebView2 运行时。";
        }
    }

    private async System.Threading.Tasks.Task OpenWorkbench()
    {
        if (restoreScript != null)
        {
            view.CoreWebView2.RemoveScriptToExecuteOnDocumentCreated(restoreScript);
            restoreScript = null;
        }
        var local = String.IsNullOrEmpty(workbench) ? null : new WorkbenchLogin(workbench);
        try
        {
            if (local != null) restoreScript = await local.Restore(view.CoreWebView2);
            status.Text = local == null ? "请登录聚水潭。" : "已找到礼赠工作台配置，正在检查会话…";
        }
        catch (Exception) { status.Text = "旧会话无法读取，正在打开聚水潭…"; }
        view.CoreWebView2.Navigate(local == null ? ErpEntry : LoginEntry);
    }

    private async void SelectWorkbench(object sender, EventArgs args)
    {
        using (var picker = new FolderBrowserDialog { Description = "选择包含 config 或 data 的礼赠登记工作台目录", ShowNewFolderButton = false })
        {
            if (workbench != null) picker.SelectedPath = workbench;
            if (picker.ShowDialog(this) != DialogResult.OK) return;
            if (!WorkbenchLogin.Exists(picker.SelectedPath))
            {
                status.Text = "这个目录里未找到聚水潭账号配置或会话快照。";
                return;
            }
            select.Enabled = false;
            try
            {
                workbench = picker.SelectedPath;
                File.WriteAllText(configuredPath, workbench);
                loginAttempted = noticeAttempted = false;
                await OpenWorkbench();
            }
            catch (Exception) { status.Text = "工作台目录无法保存，请检查本机文件权限。"; }
            finally { select.Enabled = true; }
        }
    }

    private async void Navigated(object sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        if (!args.IsSuccess)
        {
            if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                status.Text = "聚水潭页面未加载，请检查网络后重试。";
            return;
        }
        var browser = view.CoreWebView2;
        Uri uri;
        if (!Uri.TryCreate(browser.Source, UriKind.Absolute, out uri) || !WorkbenchLogin.IsErpAddress(uri)) return;
        if (uri.AbsolutePath != "/login.aspx")
        {
            status.Text = "在商品库存（分仓）页面打开库存查询。";
            return;
        }
        status.Text = "请在页面完成聚水潭登录或验证。";
        if (workbench == null || uri.Host != "dopre.jushuitan.com") return;
        var local = new WorkbenchLogin(workbench);
        try
        {
            if (!loginAttempted && await local.CanSignIn(browser))
            {
                loginAttempted = true;
                if (restoreScript != null)
                {
                    browser.RemoveScriptToExecuteOnDocumentCreated(restoreScript);
                    restoreScript = null;
                }
                if (await local.SignIn(browser)) status.Text = "已提交礼赠工作台保存的聚水潭账号。";
            }
            if (loginAttempted && !noticeAttempted)
            {
                noticeAttempted = await local.WaitForPasswordNotice(browser);
            }
        }
        catch (Exception) { status.Text = "无法使用本机账号配置，请在页面登录。"; }
    }
}
