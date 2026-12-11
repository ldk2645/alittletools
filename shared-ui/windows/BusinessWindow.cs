using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class BusinessWindow {
    private static string ProbePath() {
        string[] args=Environment.GetCommandLineArgs();
        int i=Array.IndexOf(args,"--native-result");
        return i>=0 && i+1<args.Length?Path.GetFullPath(args[i+1]):null;
    }
    private static void Probe(string stage) {
        string file=ProbePath();
        if(file!=null)File.AppendAllText(file,stage+Environment.NewLine);
    }
    internal static void Open(Form owner, string url, string dataRoot) {
        Probe("service-ready");
        Uri origin = new Uri(url);
        if (origin.Scheme != "http" || origin.Host != "127.0.0.1") throw new ArgumentException("无效的本机地址");
        ResolveEventHandler resolver = (s, e) => {
            string name = new AssemblyName(e.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.Load(Bytes(name + ".dll"));
        };
        AppDomain.CurrentDomain.AssemblyResolve += resolver;
        try {
            string sdk = Path.Combine(dataRoot, "wv2-sdk-1.0.2903.40");
            Directory.CreateDirectory(sdk);
            string loader = Path.Combine(sdk, "WebView2Loader.dll");
            var bytes = Bytes("WebView2Loader.dll");
            if (!File.Exists(loader) || !File.ReadAllBytes(loader).SequenceEqual(bytes)) File.WriteAllBytes(loader, bytes);
            // Keeping the manager alive preserves its owned server and its fallback controls.
            if (Show(owner, origin, dataRoot, sdk)) owner.BeginInvoke(new Action(owner.Close));
        } catch (Exception e) {
            Probe("shell-failed "+e.GetType().Name+" "+e.HResult);
            if(ProbePath()!=null){owner.BeginInvoke(new Action(owner.Close));return;}
            if (MessageBox.Show(owner, "内置窗口启动失败。使用本机浏览器打开？\n" + e.GetType().Name, owner.Text, MessageBoxButtons.YesNo) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        } finally { AppDomain.CurrentDomain.AssemblyResolve -= resolver; }
    }

    private static byte[] Bytes(string name) {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var buffer = new MemoryStream()) { stream.CopyTo(buffer); return buffer.ToArray(); }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static bool Show(Form owner, Uri origin, string dir, string sdk) {
        CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
        using (var window = new Form { Text = owner.Text, StartPosition = FormStartPosition.Manual, AutoScaleMode = AutoScaleMode.Dpi })
        using (var view = new WebView2 { Dock = DockStyle.Fill }) {
            window.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            JournalWindowState.Attach(window,dir,Screen.FromControl(owner));
            var strip = new StatusStrip();
            var status = new ToolStripStatusLabel("正在初始化 WebView2") { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
            var retry = new ToolStripButton("重试") { Enabled = false };
            var fallback = new ToolStripButton("在浏览器打开");
            bool external = false;
            fallback.Click += (s,e) => { try { Process.Start(new ProcessStartInfo(origin.AbsoluteUri) { UseShellExecute=true }); external=true; window.Close(); } catch(Exception) { status.Text="无法打开浏览器"; } };
            var diagnostics=new ToolStripButton("诊断信息");
            diagnostics.Click+=(s,e)=>{
                string logs=Path.Combine(dir,"logs");
                if(Directory.Exists(logs))Process.Start(new ProcessStartInfo(logs){UseShellExecute=true});
                else MessageBox.Show(window,status.Text+"\n"+Assembly.GetExecutingAssembly().GetName().Name+" "+Assembly.GetExecutingAssembly().GetName().Version,"本次启动状态");
            };
            strip.Items.AddRange(new ToolStripItem[]{status,new ToolStripStatusLabel("v"+Assembly.GetExecutingAssembly().GetName().Version.ToString(3)),retry,diagnostics,fallback});
            window.Controls.Add(view); window.Controls.Add(strip);
            Func<System.Threading.Tasks.Task> start = async () => {
                retry.Enabled = false;
                try {
                    if (view.CoreWebView2 == null) {
                        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dir,"browser-v1"));
                        if(window.IsDisposed) return;
                        await view.EnsureCoreWebView2Async(env);
                        if(window.IsDisposed) return;
                        var core=view.CoreWebView2;
                        core.Settings.IsWebMessageEnabled=false; core.Settings.AreHostObjectsAllowed=false;
                        core.NewWindowRequested += (s,e)=>e.Handled=true;
                        core.NavigationStarting += (s,e)=> { Uri u; e.Cancel=!Uri.TryCreate(e.Uri,UriKind.Absolute,out u)||u.GetLeftPart(UriPartial.Authority)!=origin.GetLeftPart(UriPartial.Authority); };
                        core.NavigationCompleted += async (s,e)=> {
                            if(ProbePath()!=null) {
                                try {
                                    string ready=await core.ExecuteScriptAsync("document.readyState");
                                    string hasWorkspace=await core.ExecuteScriptAsync("Boolean(document.querySelector('main') && document.querySelector('.jw-settings'))");
                                    Probe(e.IsSuccess&&hasWorkspace=="true"?"PASS business DOM "+ready:"FAIL navigation "+e.WebErrorStatus);
                                    window.WindowState=FormWindowState.Maximized;window.WindowState=FormWindowState.Normal;
                                }catch(Exception ex){Probe("probe-failed "+ex.GetType().Name);}
                                window.BeginInvoke(new Action(window.Close));return;
                            } status.Text=e.IsSuccess?"就绪 · 本机工作区":"页面加载失败 · "+e.WebErrorStatus;retry.Enabled=!e.IsSuccess; };
                    }
                    Probe("webview-initialized");status.Text="正在加载本机页面";view.CoreWebView2.Navigate(origin.AbsoluteUri);
                } catch(Exception e) { if (!window.IsDisposed) { Probe("runtime-failed "+e.GetType().Name+" "+e.HResult);
                    status.Text="初始化失败 · "+e.GetType().Name+"，请检查 Edge WebView2 Runtime 或使用浏览器";retry.Enabled=true;
                    if(ProbePath()!=null)window.BeginInvoke(new Action(window.Close)); } }
            };
            retry.Click += async (s,e)=>await start();window.Shown += async(s,e)=>await start();
            window.ShowDialog(owner);return !external;
        }
    }
}
