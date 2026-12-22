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

[assembly: AssemblyTitle("Excel 串码核验工作台")]
[assembly: AssemblyProduct("Excel 串码核验工作台")]
[assembly: AssemblyVersion("1.3.0.0")]

internal static partial class Startup {
    internal static string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JournalWorkspace","SNCheck");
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
    [STAThread]
    static int Main(string[] args) {
        if (args.Length==1 && args[0]=="--voice-test") {
            TestDir = Path.Combine(Environment.CurrentDirectory,"Speech-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(TestDir);
            try {
                Root = TestDir;
                Install();
                var phrases = File.ReadAllLines("announcements.txt",Encoding.UTF8);
                if (phrases.Length!=3) throw new InvalidDataException("Expected three demo matches");
                Exception failure = null;
                using (var queue = new VoiceQueue(ex=>failure=ex)) {
                    foreach (string phrase in phrases) queue.Enqueue(phrase);
                    for (int i=0;i<400 && failure==null && queue.Rendered<phrases.Length;i++)
                        System.Threading.Thread.Sleep(50);
                    if (failure!=null) throw failure;
                    if (queue.Rendered!=phrases.Length) throw new TimeoutException();
                }
                File.WriteAllText(Path.Combine(TestDir,"passed.txt"),"OK");
                return 0;
            } catch (Exception ex) {
                File.WriteAllText(Path.Combine(TestDir,"error.txt"),ex.ToString());
                return 1;
            }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
            if (args.Length==1 && (args[0]=="--ui-test" || args[0]=="--self-test")) {
                TestDir = Path.Combine(Environment.CurrentDirectory,"SNCheck-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(TestDir);
                Console.WriteLine(TestDir);
            }
            using (var mutex = new System.Threading.Mutex(false,@"Local\JournalWorkspaceSNCheck_Install")) {
                try { if (!mutex.WaitOne(60000)) throw new TimeoutException("组件准备超时"); }
                catch (System.Threading.AbandonedMutexException) {}
                try {
                    try { Install(); }
                    catch (UnauthorizedAccessException) {
                        Root = Path.Combine(TestDir == null ? AppDomain.CurrentDomain.BaseDirectory : Environment.CurrentDirectory,"串码核验运行数据");
                        Install();
                    }
                } finally { mutex.ReleaseMutex(); }
            }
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
        } catch (Exception ex) {
            if (TestDir != null) Console.Error.WriteLine(ex);
            else MessageBox.Show("启动失败，请检查运行环境和目录权限。\n"+ex.Message,"Excel 串码核验工作台",MessageBoxButtons.OK,MessageBoxIcon.Error);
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
    VoiceQueue speaker;
    string voicePreference { get { return Path.Combine(Startup.Root,"voice-enabled.txt"); } }
    readonly List<string> testPhrases = new List<string>();
    internal int ExitStatus;
    public Workbench() {
        Text = "Excel 串码核验工作台";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ImeMode = ImeMode.Disable;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(243,246,243);
        float scale;
        using (var g = CreateGraphics()) scale = g.DpiX / 96f;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        MinimumSize = new Size(Math.Min(screen.Width,(int)(890*scale)),Math.Min(screen.Height,(int)(660*scale)));
        Size = new Size(Math.Min(screen.Width,(int)(1180*scale)),Math.Min(screen.Height,(int)(812*scale)));
        if (testing) { ShowInTaskbar = false; Opacity = 0; }
        Controls.Add(web);
        Shown += async (o,e) => {
            try { await StartAsync(); }
            catch(Exception ex) { if (!closing) Fail(ex); }
        };
        FormClosing += (o,e) => {
            if (exporting && !testing && e.CloseReason==CloseReason.UserClosing) {
                e.Cancel=true;
                MessageBox.Show(this,"正在导出，请在写入完成后关闭工作台。",Text);
                return;
            }
            closing = true;
            StopVoice();
            if (started && !node.HasExited) {
                try { node.StandardInput.Close(); if (!node.WaitForExit(350)) node.Kill(); } catch {}
            }
            node.Dispose();
        };
    }
    void Fail(Exception ex) {
        ExitStatus = 1;
        if (testing) File.WriteAllText(Path.Combine(Startup.TestDir,"error.txt"),ex.ToString());
        else MessageBox.Show(this,"无法启动核验工作台。请确认系统中有 Microsoft Edge WebView2 运行时。\n"+ex.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error);
        Close();
    }
    void Post(object obj) { web.CoreWebView2.PostWebMessageAsJson(json.Serialize(obj)); }
    void StopVoice() {
        if (speaker != null) { speaker.Dispose(); speaker = null; }
    }
    void VoiceError(Exception ex) {
        if (closing) return;
        if (testing) File.WriteAllText(Path.Combine(Startup.TestDir,"voice-error.txt"),ex.ToString());
        StopVoice();
        var message = ex is InvalidOperationException && ex.Message=="Audio output unavailable"
            ? "无法播放声音，请检查 Windows 默认扬声器或耳机，重新开启后点击试听。"
            : "内置语音组件启动或合成失败，请重新打开工作台并点击试听。";
        Post(new {type="voice",enabled=false,message});
    }
    void ConfigureVoice(bool enable, bool remember) {
        string warning = null;
        if (!enable) StopVoice();
        else if (speaker == null) {
            try { speaker = new VoiceQueue(VoiceError); }
            catch (Exception ex) { VoiceError(ex); return; }
        }
        if (remember && !testing) {
            try { File.WriteAllText(voicePreference,enable ? "1" : "0"); }
            catch { warning = "开关已生效，但无法保存设置，下次启动请重新确认。"; }
        }
        Post(new {type="voice",enabled=speaker!=null,message=warning});
    }
    void RestoreVoice() {
        bool on = false;
        if (!testing) {
            try { on = File.Exists(voicePreference) && File.ReadAllText(voicePreference).Trim()=="1"; }
            catch {}
        }
        ConfigureVoice(on,false);
    }
    void Announce(string text) {
        if (speaker==null || string.IsNullOrWhiteSpace(text)) return;
        speaker.Enqueue(text);
        if (testing) testPhrases.Add(text);
    }
    void Command(object obj) {
        try {
            byte[] bytes = Encoding.UTF8.GetBytes(json.Serialize(obj)+"\n");
            var stream = node.StandardInput.BaseStream;
            stream.Write(bytes,0,bytes.Length);
            stream.Flush();
        }
        catch { exporting=false; Post(new {type="fatal"}); }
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
            Arguments = testing ? "engine.js --self-test" : "engine.js",
            WorkingDirectory = Startup.Runtime,
            CreateNoWindow = true, UseShellExecute = false,
            RedirectStandardInput = true, RedirectStandardOutput = true,
            StandardOutputEncoding = new UTF8Encoding(false)
        };
        node.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        node.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
        node.OutputDataReceived += (s,e) => {
            if (closing || IsDisposed) return;
            try { BeginInvoke((Action)(() => {
                if (closing) return;
                if (e.Data==null || e.Data.StartsWith("{\"type\":\"exported\"") || e.Data.StartsWith("{\"type\":\"error\"")) exporting=false;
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
                        RestoreVoice();
                        Command(new {action="status"});
                        web.Focus();
                        break;
                    case "pick": if (!testing) Pick(); break;
                    case "export":
                        try { Export((string)m["mode"],(bool)m["includeMarked"]); }
                        catch(Exception ex) {
                            exporting=false;
                            Post(new {type="exported",ok=false,message="无法导出。"+ex.Message});
                        }
                        break;
                    case "voice": ConfigureVoice((bool)m["enabled"],true); break;
                    case "listen": Announce("已匹配，测试清单，工作表一。"); break;
                    case "announce": Announce((string)m["text"]); break;
                    case "clear": Command(new {action="clear"}); break;
                    case "remove": Command(new {action="remove",id=Convert.ToInt32(m["id"])}); break;
                    case "scan": Command(new {action="scan",code=(string)m["code"]}); break;
                    case "remaining": Command(new {action="remaining",view=(string)m["view"],
                        request=Convert.ToInt32(m["request"]),page=Convert.ToInt32(m["page"]),fileId=Convert.ToInt32(m["fileId"])}); break;
                    case "duplicateMode": Command(new {action="duplicateMode",mark=(bool)m["mark"]}); break;
                    case "resetProgress": Command(new {action="resetProgress"}); break;
                    case "paste": Post(new {type="paste",code=Clipboard.GetText()}); break;
                }
            } catch (Exception ex) {
                if (testing) File.AppendAllText(Path.Combine(Startup.TestDir,"handler-error.txt"),ex.ToString());
                Post(new {type="error",message="操作失败，请重试。"});
            }
        };
        core.NavigateToString(Startup.Read("index.html"));
        if (testing) await TestUI(core);
    }
    void Export(string mode,bool includeMarked) {
        if (exporting) return;
        string destination=null;
        string name="已录入日志_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".xlsx";
        if (testing) destination=mode=="log"?Path.Combine(Startup.TestDir,name):Startup.TestDir;
        else if (mode=="log") {
            using(var save=new SaveFileDialog {
                Title="导出已录入日志 · 请选择新文件名", Filter="Excel 工作簿 (*.xlsx)|*.xlsx",
                FileName=name,DefaultExt="xlsx", RestoreDirectory=true, OverwritePrompt=false
            }) {
                if (save.ShowDialog(this)==DialogResult.OK) destination=save.FileName;
            }
        } else if (mode=="copy") {
            using(var folder=new FolderBrowserDialog { Description="选择保存位置，将自动新建文件夹存放追加后的 Excel 副本" }) {
                if (folder.ShowDialog(this)==DialogResult.OK) destination=folder.SelectedPath;
            }
        } else if (mode=="original") {
            if (MessageBox.Show(this,
                "即将修改所有命中的原 Excel 文件，在每个文件旁保留追加前的备份。\n"+
                (includeMarked?"将包含重复码自动标记的 SN。":"只追加实际匹配的 SN。")+
                "\n请先关闭这些文件。确定写回原表吗？",Text,MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes) destination="";
        }
        web.Focus();
        if(destination==null) { Post(new {type="exported",cancelled=true}); return; }
        exporting=true;
        Command(new {action="export",mode,destination,includeMarked});
    }
    void Pick() {
        using (var picker = new OpenFileDialog {
            Title = "导入核验表格（可多选）", Filter = "Excel 文件 (*.xlsx;*.xlsm)|*.xlsx;*.xlsm",
            Multiselect = true, CheckFileExists = true, RestoreDirectory = true
        }) {
            if (picker.ShowDialog(this)==DialogResult.OK) {
                Post(new {type="loading"});
                Command(new {action="add",paths=picker.FileNames});
            } else Post(new {type="cancel"});
            web.Focus();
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
        await WaitFor(core,"document.querySelector('#addFiles')?.disabled === false");
        await WaitFor(core,"!$('voice').disabled && $('voice').getAttribute('aria-checked')==='false'");
        await SavePreview(core,"start");
        await core.ExecuteScriptAsync("$('voice').click()");
        await WaitFor(core,"$('voice').getAttribute('aria-checked')==='true'");
        Command(new {action="demo",dir=Startup.TestDir});
        await WaitFor(core,"$('unique').textContent==='3' && $('choice').open && $('repeatCount').textContent==='2'");
        await SavePreview(core,"duplicates");
        await core.ExecuteScriptAsync("$('dedup').click()");
        await WaitFor(core,"!$('code').disabled && $('openCount').textContent==='3'");
        await core.ExecuteScriptAsync(Startup.Read("test-ui"));
        await WaitFor(core,"document.querySelector('#result.miss') && document.querySelector('#all').textContent==='1'");
        await SavePreview(core,"miss");
        if (testPhrases.Count != 0) throw new Exception("Unexpected speech on miss");
        await core.ExecuteScriptAsync("demoScan(['Digit0','Digit1','Slash','KeyA','KeyB','KeyC','Digit7','Enter'])");
        await WaitFor(core,"document.querySelectorAll('#result.yes .sources>div').length===2 && document.querySelector('#all').textContent==='2'");
        await SavePreview(core,"match");
        if (testPhrases.Count!=1) throw new Exception("The first match was not spoken.");
        await core.ExecuteScriptAsync("document.querySelector('[data-view=open]').click()");
        await WaitFor(core,"$('openCount').textContent==='2' && $('items').innerText.includes('002336') && $('items').innerText.includes('T8') && !$('items').innerText.includes('01/ABC7')");
        await core.ExecuteScriptAsync("$('expand').click()");
        await WaitFor(core,"document.body.classList.contains('expanded') && $('mark').innerText.includes('剩余 1 个')");
        await SavePreview(core,"remaining");
        await core.ExecuteScriptAsync("$('expand').click();$('duplicateMode').click();$('mark').click()");
        await WaitFor(core,"$('doneCount').textContent==='2' && $('items').innerText.includes('A00008') && !$('items').innerText.includes('002336')");
        await core.ExecuteScriptAsync("document.querySelector('[data-view=done]').click()");
        await WaitFor(core,"$('items').innerText.includes('重复码标记') && $('items').innerText.includes('匹配录入')");
        await SavePreview(core,"done");
        await core.ExecuteScriptAsync("$('export').click()");
        await WaitFor(core,"$('exportDialog').open && !$('includeMarked').checked && !$('saveCopy').disabled");
        await SavePreview(core,"export");
        await core.ExecuteScriptAsync("$('saveLog').click()");
        await WaitFor(core,"$('exportStatus').innerText.includes('已导出 1 次')");
        await core.ExecuteScriptAsync("$('saveCopy').click()");
        await WaitFor(core,"$('exportStatus').innerText.includes('已另存 2 个文件，向 2 个工作表追加 2 条')");
        await core.ExecuteScriptAsync("$('includeMarked').click();$('writeBack').click()");
        await WaitFor(core,"$('exportStatus').innerText.includes('已写回 2 个文件，向 2 个工作表追加 4 条')");
        await core.ExecuteScriptAsync("$('writeBack').click()");
        await WaitFor(core,"$('exportStatus').innerText.includes('无需重复追加')");
        await core.ExecuteScriptAsync("$('closeExport').click()");
        await WaitFor(core,"!$('exportDialog').open && document.activeElement===$('code')");
        await core.ExecuteScriptAsync("$('duplicateMode').click();$('dedup').click()");
        await WaitFor(core,"$('doneCount').textContent==='1' && !$('items').innerText.includes('002336')");
        await core.ExecuteScriptAsync("document.querySelector('[data-view=open]').click();$('fileScope').selectedIndex=2;$('fileScope').dispatchEvent(new Event('change'))");
        await WaitFor(core,"$('listCount').textContent==='共 1 个 SN' && $('items').innerText.includes('002336') && !$('items').innerText.includes('A00008')");
        await core.ExecuteScriptAsync("document.querySelector('[data-view=log]').click()");
        await core.ExecuteScriptAsync("demoScan(['KeyA','Digit1','Tab','KeyB','Digit1','Enter']);");
        await WaitFor(core,"document.querySelector('#all').textContent==='4' && document.querySelector('#miss').textContent==='3'");
        await core.ExecuteScriptAsync("demoScan(['KeyA','Digit0','Digit0','Digit0','Digit0','Digit8','Enter']);demoScan(['KeyA','Digit0','Digit0','Digit0','Digit0','Digit8','Enter'])");
        await WaitFor(core,"$('all').textContent==='6'");
        await core.ExecuteScriptAsync("$('listen').click()");
        for (int i=0;i<350 && speaker!=null && speaker.Rendered<4;i++) await Task.Delay(80);
        if (testPhrases.Count!=4 || speaker==null || speaker.Rendered!=4 ||
            testPhrases[3]!="已匹配，测试清单，工作表一。" ||
            testPhrases[0]!="已匹配，入库清单 A，入库明细；复核表 B，入库明细。" ||
            testPhrases[1]!="已匹配，入库清单 A，入库明细。" || testPhrases[2]!=testPhrases[1])
            throw new Exception("Unexpected speech sequence: "+String.Join("|",testPhrases));
        await core.ExecuteScriptAsync("$('voice').click()");
        await WaitFor(core,"!$('voice').disabled && $('voice').getAttribute('aria-checked')==='false' && document.activeElement===$('code')");
        if (speaker!=null || new FileInfo(Path.Combine(Startup.TestDir,"voice-1.wav")).Length<4096) throw new Exception("Speech output missing");
        await core.ExecuteScriptAsync("document.querySelector('.book button').click()");
        await WaitFor(core,"document.querySelector('#amount').textContent==='1'");
        await core.ExecuteScriptAsync("$('clearLog').click();$('ok').click()");
        await WaitFor(core,"$('doneCount').textContent==='0' && $('openCount').textContent==='2' && $('all').textContent==='0'");
        await core.ExecuteScriptAsync("document.querySelector('[data-view=open]').click()");
        await WaitFor(core,"$('listCount').textContent==='共 2 个 SN'");
        await core.ExecuteScriptAsync("demoScan(['Digit0','Digit1','Slash','KeyA','KeyB','KeyC','Digit7','Enter'])");
        await WaitFor(core,"$('listCount').textContent==='共 1 个 SN' && !$('items').innerText.includes('01/ABC7')");
        await core.ExecuteScriptAsync("demoScan(['Digit0','Digit0','Digit2','Digit3','Digit3','Digit6','Enter'])");
        await WaitFor(core,"!$('emptyList').hidden && $('emptyList').innerText==='已全部录入' && $('openCount').textContent==='0'");
        if (testPhrases.Count!=4) throw new Exception("Unexpected speech when disabled");
        File.WriteAllLines(Path.Combine(Startup.TestDir,"announcements.txt"),testPhrases.GetRange(0,3),Encoding.UTF8);
        File.WriteAllText(Path.Combine(Startup.TestDir,"passed.txt"),"OK");
        Close();
    }
}
