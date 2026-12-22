using System;
using System.IO;
using System.IO.Compression;
using System.Drawing;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Web.Script.Serialization;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading.Tasks;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("SN 串码录入工作台")]
[assembly: AssemblyProduct("SN 串码录入工作台")]
[assembly: AssemblyVersion("1.0.2.0")]

internal static partial class Startup {
    internal static string Root;
    internal static bool StartupCheck;
    internal static string Runtime;
    internal static string TestDir;
    internal static string Read(string name) {
        using (var sr = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name),Encoding.UTF8)) return sr.ReadToEnd();
    }
    static string Digest(string file) {
        using (var sha = SHA256.Create())
        using (var input = File.OpenRead(file)) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","");
    }
    static void Unpack(string name, string sha) {
        var dest = Path.Combine(Runtime,name);
        if (File.Exists(dest) && Digest(dest) == sha) return;
        Directory.CreateDirectory(Path.GetDirectoryName(dest));
        var temp = dest+"."+Guid.NewGuid().ToString("N")+".part";
        try {
            using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var gzip = new GZipStream(data,CompressionMode.Decompress))
            using (var output = new FileStream(temp,FileMode.CreateNew,FileAccess.Write)) gzip.CopyTo(output);
            if (Digest(temp) != sha) throw new InvalidDataException("程序组件校验失败");
            if (File.Exists(dest)) File.Replace(temp,dest,null);
            else File.Move(temp,dest);
        } finally { if (File.Exists(temp)) File.Delete(temp); }
    }
    // Use exactly the same directory layout for tests and the installed app.
    static void PrepareStorage(string baseDir) {
        Root = Path.Combine(baseDir,"SN录入运行数据");
        string temp = Path.Combine(Root,"temp");
        foreach(string dir in new[]{Root,temp,Path.Combine(Root,"webview")}) {
            Directory.CreateDirectory(dir);
            string probe=Path.Combine(dir,Guid.NewGuid().ToString("N")+".probe");
            using(var stream=new FileStream(probe,FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.DeleteOnClose))
                stream.WriteByte(1);
        }
        // Process-scoped only. Node and WebView2 inherit these directories.
        Environment.SetEnvironmentVariable("TEMP",temp);
        Environment.SetEnvironmentVariable("TMP",temp);
        Install();
    }
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
            StartupCheck=args.Length==1 && args[0]=="--startup-test";
            if (args.Length==1 && (args[0]=="--ui-test" || args[0]=="--self-test")) {
                TestDir = Path.Combine(Environment.CurrentDirectory,"SNCollect-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(TestDir);
            }

            using(var mutex=new System.Threading.Mutex(false,@"Local\JournalWorkspaceSNCollect_"+(TestDir==null?"App":Guid.NewGuid().ToString("N")))) {
                try {
                    if(!mutex.WaitOne(0)){
                        if(StartupCheck) return 2;
                        MessageBox.Show("工作台已经打开，请切换到现有窗口。","SN 串码录入工作台");
                        return 0;
                    }
                } catch(System.Threading.AbandonedMutexException){}
                try {
                    PrepareStorage(TestDir ?? AppDomain.CurrentDomain.BaseDirectory);
                    AppDomain.CurrentDomain.AssemblyResolve += (o,e) => {
                        var name = new AssemblyName(e.Name).Name;
                        if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms")
                            using (var packed = Assembly.GetExecutingAssembly().GetManifestResourceStream("vendor/"+name+".dll"))
                            using (var gzip = new GZipStream(packed,CompressionMode.Decompress))
                            using (var bytes = new MemoryStream()) {
                                gzip.CopyTo(bytes);
                                return Assembly.Load(bytes.ToArray());
                            }
                        return null;
                    };
                    return Launch();
                } finally { mutex.ReleaseMutex(); }
            }
        } catch (Exception ex) {
            if (TestDir != null || StartupCheck) Console.Error.WriteLine(ex);
            else MessageBox.Show("无法准备运行目录。\n"+Root+"\n\n请将 EXE 和已有的「SN录入运行数据」一起移到可写的本地文件夹，保留原有记录。\n\n"+ex.Message,"SN 串码录入工作台",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static int Launch() {
        using (var form = new Workbench()) { Application.Run(form); return form.ExitStatus; }
    }
}

internal class Workbench : Form {
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32*1024*1024 };
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, ImeMode = ImeMode.Disable, AllowExternalDrop = false };
    readonly Process node = new Process();
    bool closing, started, ready, exporting;
    readonly bool testing = Startup.TestDir != null;
    string staging;
    bool copyWorkbook;
    string DesktopFolder {
        get {
            if(testing && Environment.GetEnvironmentVariable("SN_TEST_REAL_DESKTOP")!="1")
                return Path.Combine(Startup.TestDir,"模拟桌面");
            return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        }
    }
    int saving;
    internal int ExitStatus;
    public Workbench() {
        Text = "SN 串码录入工作台  1.0.2";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ImeMode = ImeMode.Disable;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(243,246,243);
        float scale;
        using (var g = CreateGraphics()) scale = g.DpiX / 96f;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        MinimumSize = new Size(Math.Min(screen.Width,(int)(890*scale)),Math.Min(screen.Height,(int)(660*scale)));
        Size = new Size(Math.Min(screen.Width,(int)(1180*scale)),Math.Min(screen.Height,(int)(812*scale)));
        if (testing || Startup.StartupCheck) { ShowInTaskbar = false; Opacity = 0; }
        Controls.Add(web);
        Shown += async (o,e) => {
            try { await StartAsync(); }
            catch(Exception ex) { if (!closing) Fail(ex); }
        };
        FormClosing += (o,e) => {
            if ((saving>0 || exporting) && !testing && e.CloseReason==CloseReason.UserClosing) {
                e.Cancel=true;
                MessageBox.Show(this,"正在保存，请在写入完成后关闭工作台。",Text);
                return;
            }
            closing = true;

            if (started && !node.HasExited) {
                try { node.StandardInput.Close(); node.WaitForExit(1500); } catch {}
            }
            node.Dispose();
        };
    }
    void Fail(Exception ex) {
        ExitStatus = 1;
        if (testing) File.WriteAllText(Path.Combine(Startup.TestDir,"error.txt"),ex.ToString());
        else if (Startup.StartupCheck) Console.Error.WriteLine(ex);
        else MessageBox.Show(this,"无法启动录入工作台。请检查目录写入权限和 Edge WebView2 运行时。\n"+Startup.Root+"\n"+ex.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error);
        Close();
    }
    void Post(object obj) { web.CoreWebView2.PostWebMessageAsJson(json.Serialize(obj)); }
    void Command(object obj) {
        try {
            byte[] bytes = Encoding.UTF8.GetBytes(json.Serialize(obj)+"\n");
            var stream = node.StandardInput.BaseStream;
            stream.Write(bytes,0,bytes.Length);
            stream.Flush();
        }
        catch { saving=0; exporting=false; Post(new {type="fatal"}); }
    }
    async Task StartAsync() {
        CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(Startup.Runtime,"vendor"));
        var env = await CoreWebView2Environment.CreateAsync(null,Path.Combine(Startup.Root,"webview"));
        if (closing) return;
        await web.EnsureCoreWebView2Async(env);
        if (closing) return;
        var core = web.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreHostObjectsAllowed = false;
        bool firstNavigation = true;
        core.NavigationStarting += (s,e) => {
            e.Cancel = !firstNavigation || !(e.Uri == "about:blank" || e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase));
            if (testing) File.AppendAllText(Path.Combine(Startup.TestDir,"navigation.txt"), e.Uri.Substring(0,Math.Min(40,e.Uri.Length))+" cancelled="+e.Cancel+"\n");
            firstNavigation = false;
        };
        core.NewWindowRequested += (s,e) => e.Handled = true;
        core.PermissionRequested += (s,e) => e.State = CoreWebView2PermissionState.Deny;
        node.StartInfo = new ProcessStartInfo {
            FileName = Path.Combine(Startup.Runtime,"node.exe"),
            Arguments = "engine.js",
            WorkingDirectory = Startup.Runtime,
            CreateNoWindow = true, UseShellExecute = false,
            RedirectStandardInput = true, RedirectStandardOutput = true,
            StandardOutputEncoding = new UTF8Encoding(false)
        };
        node.StartInfo.EnvironmentVariables["SN_DATA"]=Startup.Root;
        node.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        node.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
        node.OutputDataReceived += (s,e) => {
            if (closing || IsDisposed) return;
            try { BeginInvoke((Action)(() => {
                if (closing) return;
                if (e.Data==null || e.Data.StartsWith("{\"type\":\"fatal\"")) { exporting=false; saving=0; }
                else if (e.Data.StartsWith("{\"type\":\"exported\"")) { FinishExport(e.Data); return; }
                else if (e.Data.StartsWith("{\"type\":\"saved\"") || e.Data.StartsWith("{\"type\":\"error\",\"action\":\"scan\"")) saving=Math.Max(0,saving-1);
                if (e.Data == null) Post(new {type="fatal"});
                else core.PostWebMessageAsJson(e.Data);
            })); } catch (InvalidOperationException) {}
        };
        started = node.Start();
        node.BeginOutputReadLine();
        core.WebMessageReceived += (s,e) => {
            try {
                var m = json.Deserialize<Dictionary<string,object>>(e.WebMessageAsJson);
                switch ((string)m["action"]) {
                    case "ready":
                        if (ready) break;
                        ready = true;
                        Post(new {type="directories",program=Startup.TestDir ?? AppDomain.CurrentDomain.BaseDirectory,
                            desktop=DesktopFolder});
                        Command(new {action="status"});
                        web.Focus();
                        break;
                    case "scan": saving++; Command(new {action="scan",code=(string)m["code"],at=Convert.ToInt64(m["at"])}); break;
                    case "page": Command(new {action="status",page=Convert.ToInt32(m["page"])}); break;
                    case "new": Command(new {action="new"}); break;
                    case "select": Command(new {action="select",id=Convert.ToInt32(m["id"])}); break;
                    case "remove": Command(new {action="remove",id=Convert.ToInt64(m["id"]),page=Convert.ToInt32(m["page"])}); break;
                    case "paste": Post(new {type="paste",code=Clipboard.GetText()}); break;
                    case "browse":
                        BeginInvoke((Action)(()=>Browse((string)m["folder"])));
                        break;
                    case "export":
                        if(exporting) break;
                        staging=Path.Combine(Startup.Root,"temp","export-"+Guid.NewGuid().ToString("N")+".xlsx");
                        copyWorkbook=(bool)m["copy"];
                        string folder=copyWorkbook ? Path.Combine(Startup.TestDir ?? AppDomain.CurrentDomain.BaseDirectory,"Excel导出") : (string)m["folder"];
                        exporting=true;
                        Command(new {action="export",all=(bool)m["all"],folder,name=(string)m["name"],staging});
                        break;
                }
            } catch (Exception ex) {
                if(testing) File.AppendAllText(Path.Combine(Startup.TestDir,"handler-error.txt"),ex.ToString());
                Post(new {type="error",message="操作失败，请重试。"});
            }
        };
        core.NavigateToString(Startup.Read("index.html"));
        if(testing) await TestUI(core);
        else if(Startup.StartupCheck) {
            await WaitFor(core,"document.querySelector('#code')?.disabled===false && document.querySelector('#status')?.textContent==='本地自动保存'");
            Close();
        }
    }
    static void SaveWorkbook(string source,string destination) {
        if(!String.Equals(Path.GetExtension(destination),".xlsx",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("请使用 .xlsx 文件名。");
        bool created=false;
        try {
            using(var input=File.OpenRead(source))
            using(var output=new FileStream(destination,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                created=true;
                input.CopyTo(output);
                output.Flush(true);
                if(input.Length!=output.Length) throw new IOException("写入不完整。");
            }
        } catch {
            if(created) try { File.Delete(destination); } catch {}
            throw;
        }
    }
    static string SaveMessage(Exception ex) {
        int code=ex.HResult & 65535;
        if(ex is DirectoryNotFoundException || code==53 || code==67)
            return "找不到这个文件夹，请检查路径或网络连接。";
        if(code==80 || code==183 || code==32)
            return "文件已存在或正在使用，请换一个文件名。";
        if(ex is UnauthorizedAccessException || code==19)
            return "Windows 拒绝写入该位置。可点「复制 Excel 文件」，再到有权限的文件夹按 Ctrl+V，或选「程序目录」重试。";
        if(code==112 || code==39) return "目标磁盘空间不足，请选择其他位置。";
        return "保存失败（"+code+"），"+ex.Message;
    }
    async void FinishExport(string response) {
        string source=staging;
        staging=null;
        object result;
        try {
            var data=json.Deserialize<Dictionary<string,object>>(response);
            result=data;
            if(data.ContainsKey("count")) {
                string destination=(string)data["destination"];
                if(copyWorkbook) Directory.CreateDirectory(Path.GetDirectoryName(destination));
                await Task.Run(()=>SaveWorkbook(source,destination));
                if(copyWorkbook) {
                    data["copy"]=true;
                    var transfer=new DataObject();
                    transfer.SetFileDropList(new System.Collections.Specialized.StringCollection { destination });
                    if(testing) {
                        if(transfer.GetFileDropList()[0]!=destination) throw new Exception("File drop list mismatch");
                        data["copied"]=true;
                    } else {
                        try {
                            Clipboard.SetDataObject(transfer,true,6,60);
                            data["copied"]=true;
                        } catch(System.Runtime.InteropServices.ExternalException) { data["copied"]=false; }
                    }
                }
            }
        } catch(Exception ex) {
            if(testing) File.AppendAllText(Path.Combine(Startup.TestDir,"save-results.txt"),ex.GetType().Name+" "+ex.Message+Environment.NewLine);
            result=new {type="exported",message=SaveMessage(ex)};
        } finally {
            try { if(source!=null) File.Delete(source); } catch {}
            exporting=false;
        }
        if(!closing) Post(result);
    }
    void Browse(string initial) {
        try {
            string folder=null;
            if(testing) folder=Path.Combine(Startup.TestDir,"其他位置","批次 01");
            else using(var picker=new FolderBrowserDialog {
                Description="选择 Excel 保存文件夹",ShowNewFolderButton=true,
                SelectedPath=Directory.Exists(initial)?initial:AppDomain.CurrentDomain.BaseDirectory
            }) {
                if(picker.ShowDialog(this)==DialogResult.OK) folder=picker.SelectedPath;
            }
            web.Focus();
            Post(new {type="folder",folder});
        } catch(Exception ex) {
            if(testing) File.WriteAllText(Path.Combine(Startup.TestDir,"browser-error.txt"),ex.ToString());
            Post(new {type="folder",message="无法打开文件夹选择器，请直接粘贴路径，或点击桌面、程序目录。"});
        }
    }
    async Task WaitFor(CoreWebView2 core,string script) {
        for(int i=0;i<120;i++) {
            if (await core.ExecuteScriptAsync(script) == "true") return;
            await Task.Delay(80);
        }
        throw new Exception("UI check failed "+script+" / "+await core.ExecuteScriptAsync("document.body?.innerText"));
    }
    async Task SavePreview(CoreWebView2 core, string name) {
        await Task.Delay(200);
        using(var output=File.Create(Path.Combine(Startup.TestDir,name+".png")))
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,output);
    }

    async Task TestUI(CoreWebView2 core) {
        await WaitFor(core,"document.querySelector('#code')?.disabled===false");
        await SavePreview(core,"start");
        await core.ExecuteScriptAsync(@"window.demo=(codes)=>codes.split(' ').forEach(k=>{
          const code=k.replace('+','');
          document.dispatchEvent(new KeyboardEvent('keydown',{code,shiftKey:k.startsWith('+'),key:'Process',keyCode:229,bubbles:true,cancelable:true}));
        });
        demo('Digit0 Digit0 Digit1 +KeyA KeyB Minus Digit3 Slash +KeyC Enter Digit0 Digit0 Digit1 +KeyA KeyB Minus Digit3 Slash +KeyC Tab');");
        await WaitFor(core,"$('total').textContent==='2' && $('repeat').textContent==='1' && $('title').textContent==='001Ab-3/C' && $('result').className==='repeat'");
        await SavePreview(core,"duplicate");
        await core.ExecuteScriptAsync(@"demo('Digit0 Digit0 Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 NumpadEnter');
          $('auto').click();demo('+KeyS +KeyN Digit0 Digit0 Digit1 Digit2 Digit3 Digit4');");
        await WaitFor(core,"$('total').textContent==='4' && $('title').textContent==='SN001234' && !input.value && !$('export').disabled");
        await SavePreview(core,"recorded");
        Directory.CreateDirectory(Path.Combine(Startup.TestDir,"其他位置","批次 01"));
        Directory.CreateDirectory(Path.Combine(Startup.TestDir,"模拟桌面"));
        await core.ExecuteScriptAsync("$('export').click();$('folder').value+='\\\\不存在';$('ok').click()");
        await WaitFor(core,"dialog.open && !exporting && $('saveNotice').textContent.includes('找不到')");
        await core.ExecuteScriptAsync("$('browse').click()");
        await WaitFor(core,"$('folder').value.endsWith('批次 01')");
        await core.ExecuteScriptAsync("$('filename').value='录入 01.xlsx';$('ok').click()");
        await WaitFor(core,"$('title').textContent.includes('已导出 4 条')");
        if(!File.Exists(Path.Combine(Startup.TestDir,"其他位置","批次 01","录入 01.xlsx"))) throw new Exception("Missing custom destination");
        await core.ExecuteScriptAsync("$('export').click();$('filename').value='录入 01';$('ok').click()");
        await WaitFor(core,"dialog.open && !exporting && $('saveNotice').textContent.includes('已存在')");
        await core.ExecuteScriptAsync("$('cancel').click()");
        await WaitFor(core,"!dialog.open && !input.disabled && $('total').textContent==='4'");
        await core.ExecuteScriptAsync("$('create').click();$('ok').click()");
        await WaitFor(core,"$('total').textContent==='0' && $('amount').textContent==='2'");
        await core.ExecuteScriptAsync("demo('KeyA Enter +KeyB Digit0 Digit1 Enter')");
        await WaitFor(core,"$('total').textContent==='2'");
        await core.ExecuteScriptAsync("$('items').lastChild.querySelector('button').click();$('ok').click()");
        await WaitFor(core,"$('total').textContent==='1' && $('unique').textContent==='1'");
        await core.ExecuteScriptAsync("$('batches').lastChild.click()");
        await WaitFor(core,"$('total').textContent==='4' && $('unique').textContent==='3'");
        await core.ExecuteScriptAsync("$('export').click();$('scope').value='all';$('scope').onchange();$('desktop').click()");
        await SavePreview(core,"export");
        string checkName="SN测试_"+Guid.NewGuid().ToString("N");
        await core.ExecuteScriptAsync("$('filename').value="+json.Serialize(checkName));
        await core.ExecuteScriptAsync("$('ok').click()");
        await WaitFor(core,"!exporting && ($('title').textContent.includes('已导出 5 条') || $('saveNotice').textContent.includes('拒绝写入'))");
        string desktopFile=Path.Combine(DesktopFolder,checkName+".xlsx");
        if(await core.ExecuteScriptAsync("dialog.open")=="true") {
            if(Environment.GetEnvironmentVariable("SN_TEST_REAL_DESKTOP")!="1") throw new Exception("Missing desktop destination");
            await SavePreview(core,"permission");
        } else {
            if(!File.Exists(desktopFile)) throw new Exception("Missing desktop destination");
            if(Environment.GetEnvironmentVariable("SN_TEST_REAL_DESKTOP")=="1") File.Move(desktopFile,Path.Combine(Startup.TestDir,"桌面实测.xlsx"));
            await core.ExecuteScriptAsync("$('export').click();$('scope').value='all';$('scope').onchange()");
        }
        await core.ExecuteScriptAsync("$('filename').value='复制验证';$('other').click()");
        await WaitFor(core,"$('title').textContent.includes('已复制 Excel 文件')");
        if(!File.Exists(Path.Combine(Startup.TestDir,"Excel导出","复制验证.xlsx"))) throw new Exception("Missing copy");
        string independent=Environment.GetEnvironmentVariable("SN_TEST_OTHER_FOLDER");
        if(!String.IsNullOrEmpty(independent)) {
            await core.ExecuteScriptAsync("$('export').click();$('folder').value="+json.Serialize(independent)+";$('filename').value="+json.Serialize(checkName)+";$('ok').click()");
            await WaitFor(core,"$('title').textContent.includes('已导出 4 条')");
            File.Move(Path.Combine(independent,checkName+".xlsx"),Path.Combine(Startup.TestDir,"其他文件夹实测.xlsx"));
        }
        Size=MinimumSize;
        await Task.Delay(300);
        await SavePreview(core,"compact");
        await WaitFor(core,"document.documentElement.scrollWidth<=innerWidth && $('items').children.length===4 && !input.disabled");
        File.WriteAllText(Path.Combine(Startup.TestDir,"passed.txt"),"OK");
        Close();
    }
}
