using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("聚水潭分仓库存查询")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Program
{
    internal static string DataDirectory { get; private set; }

    [STAThread]
    private static void Main()
    {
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
                DataDirectory = PrepareDataDirectory();
                RunWindow(LoadWebView());
            }
            catch (Exception error)
            {
                MessageBox.Show("无法启动库存查询。请检查本机的 WebView2 运行时和当前用户目录的访问权限。\n" + ErrorCode(error),
                    "聚水潭分仓库存", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally { instance.ReleaseMutex(); }
        }
    }

    internal static string ErrorCode(Exception error)
    {
        return error.GetType().Name + " (0x" + error.HResult.ToString("X8") + ")";
    }

    private static string PrepareDataDirectory()
    {
        var defaultDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JstStockQuery");
        var portableDirectory = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "JstStockQuery-data");
        foreach (var candidate in new[] { defaultDirectory, portableDirectory })
        {
            try
            {
                Directory.CreateDirectory(candidate);
                var probe = Path.Combine(candidate, Path.GetRandomFileName());
                using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.DeleteOnClose)) { }
                return candidate;
            }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
        }
        throw new UnauthorizedAccessException();
    }

    private static byte[] ResourceBytes(string name)
    {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var data = new MemoryStream())
        {
            resource.CopyTo(data);
            return data.ToArray();
        }
    }

    private static string LoadWebView()
    {
        var sdk = Path.Combine(DataDirectory, "webview2-1.0.2903.40");
        Directory.CreateDirectory(sdk);
        var loader = Path.Combine(sdk, "WebView2Loader.dll");
        var bytes = ResourceBytes("WebView2Loader.dll");
        if (!File.Exists(loader) || !bytes.SequenceEqual(File.ReadAllBytes(loader))) File.WriteAllBytes(loader, bytes);
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) =>
        {
            var name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.Load(ResourceBytes(name + ".dll"));
        };
        return sdk;
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void RunWindow(string sdk)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
        Application.Run(new StockWindow());
    }
}

internal sealed class StockWindow : Form
{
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
        JournalWindowState.Attach(this,Program.DataDirectory,Screen.PrimaryScreen);
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode=AutoScaleMode.Dpi;
        var bar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, WrapContents = true, Padding = new Padding(7, 3, 0, 0), BackColor = Color.FromArgb(234, 243, 238) };
        var fallback=new Button {Text="浏览器脚本模式",AutoSize=true};
        fallback.Click+=(s,e)=>{
            if(MessageBox.Show(this,"外部浏览器需安装本工具的油猴脚本并使用自己的登录会话。打开聚水潭？","浏览器模式",MessageBoxButtons.YesNo)==DialogResult.Yes)
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(ErpEntry){UseShellExecute=true});
        };
        var retry=new Button {Text="重试初始化",AutoSize=true};
        retry.Click+=(s,e)=>{if(view.CoreWebView2==null)Initialize(s,e);else view.CoreWebView2.Reload();};
        bar.Controls.AddRange(new Control[] { home, select, retry, fallback, status });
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
                await browser.AddScriptToExecuteOnDocumentCreatedAsync("window.__jstStockDesktop=true;\n" + await script.ReadToEndAsync());
            }
            workbench = WorkbenchLogin.Find(configuredPath);
            await OpenWorkbench();
            home.Enabled = select.Enabled = true;
        }
        catch (Exception error)
        {
            status.Text = "浏览器启动失败，请检查 Microsoft Edge WebView2 运行时。" + Program.ErrorCode(error);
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
        view.CoreWebView2.Navigate(ErpEntry);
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
        if (workbench == null || !WorkbenchLogin.IsLoginAddress(uri)) return;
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
                var result = await local.SignIn(browser);
                if (result == "\"submitted\"") status.Text = "已提交礼赠工作台保存的聚水潭账号。";
                if (result == "\"prepared\"") status.Text = "已填入礼赠工作台账号，请在聚水潭登录页确认后登录。";
            }
            if (loginAttempted && !noticeAttempted)
            {
                noticeAttempted = await local.WaitForPasswordNotice(browser);
            }
        }
        catch (Exception) { status.Text = "无法使用本机账号配置，请在页面登录。"; }
    }
}
