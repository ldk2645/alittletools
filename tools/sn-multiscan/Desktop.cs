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

[assembly: AssemblyTitle("SN 多枪查重工作台")]
[assembly: AssemblyProduct("SN 多枪查重工作台")]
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
        if(String.IsNullOrWhiteSpace(baseDir))throw new IOException("未选择运行目录");
        Root = Path.Combine(Path.GetFullPath(baseDir),"NL-SNMultiScan");
        string temp = Path.Combine(Root,"temp");
        foreach(string dir in new[]{Root,temp,Path.Combine(Root,"webview")}) {
            Directory.CreateDirectory(dir);
            string probe=Path.Combine(dir,Guid.NewGuid().ToString("N")+".probe");
            using(var stream=new FileStream(probe,FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.DeleteOnClose))
                stream.WriteByte(1);
        }
        Install();
        // Scope all paths to this process and its children, without changing Windows settings.
        foreach(string name in new[]{"TEMP","TMP","TMPDIR"})
            Environment.SetEnvironmentVariable(name,temp);
        Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",Path.Combine(Root,"webview"));
    }
    static bool ChooseStorage(){
        // Test write access, regardless of the drive letter. Keep self-tests isolated.
        var candidates=new List<string>();
        if(TestDir!=null){
            string blocked=Path.Combine(TestDir,"模拟只读位置");
            Directory.CreateDirectory(blocked);
            File.WriteAllText(Path.Combine(blocked,"NL-SNMultiScan"),"Reserved by self-test");
            candidates.Add(blocked);
            candidates.Add(TestDir);
        }else{
            candidates.Add(AppDomain.CurrentDomain.BaseDirectory);
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if(!String.IsNullOrWhiteSpace(local))candidates.Add(local);
        }
        var errors=new List<string>();
        while(true){
            foreach(string folder in candidates){
                try{PrepareStorage(folder);return true;}
                catch(Exception ex){
                    errors.Add(Path.Combine(folder,"NL-SNMultiScan")+"\n"+ex.Message);
                }
            }
            string message="无法创建或写入运行目录。\n\n"+String.Join("\n\n",errors)+
                "\n\n请选一个当前账户可以写入的文件夹，例如个人文档中的新文件夹。只有 C 盘也可以使用。";
            if(StartupCheck||TestDir!=null)throw new IOException(message);
            if(MessageBox.Show(message,"选择工作台运行目录",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK)return false;
            using(var picker=new FolderBrowserDialog{Description="选择可写文件夹，程序将在其下创建 NL-SNMultiScan",ShowNewFolderButton=true}){
                if(picker.ShowDialog()!=DialogResult.OK)return false;
                candidates.Clear();
                errors.Clear();
                candidates.Add(picker.SelectedPath);
            }
        }
    }
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try {
            StartupCheck=args.Length==1 && args[0]=="--startup-test";
            if (args.Length==1 && (args[0]=="--ui-test" || args[0]=="--self-test")) {
                TestDir = Path.Combine(Environment.CurrentDirectory,"SNMultiScan-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(TestDir);
            }

            using(var mutex=new System.Threading.Mutex(false,@"Local\JournalWorkspaceSNMultiScan_"+(TestDir==null?"App":Guid.NewGuid().ToString("N")))) {
                try {
                    if(!mutex.WaitOne(0)){
                        if(StartupCheck) return 2;
                        MessageBox.Show("工作台已经打开，请切换到现有窗口。","SN 多枪查重工作台");
                        return 0;
                    }
                } catch(System.Threading.AbandonedMutexException){}
                try {
                    if(!ChooseStorage())return 1;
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
            else MessageBox.Show("无法准备运行目录。\n"+Root+"\n\n请检查运行目录的剩余空间和写入权限。\n\n"+ex.Message,"SN 多枪查重工作台",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static int Launch() {
        using (var form = new Workbench()) { Application.Run(form); return form.ExitStatus; }
    }
}


internal class Workbench:Form {
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=32*1024*1024};
    readonly WebView2 web=new WebView2{Dock=DockStyle.Fill,ImeMode=ImeMode.Disable,AllowExternalDrop=true};
    readonly Process node=new Process();
    readonly bool testing=Startup.TestDir!=null;
    Scanner scanner;
    Player player;
    bool closing,started,ready,loaded,paused,busy,broken,voice=true,registered;
    int pending;
    string logFolder="",stage,destination;
    internal int ExitStatus;
    bool Active {get{return ready&&loaded&&!busy&&!paused&&!broken&&!closing;}}
    public Workbench(){
        Text="SN 多枪查重工作台   1.0.2";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition=FormStartPosition.CenterScreen;
        ImeMode=ImeMode.Disable;
        BackColor=Color.FromArgb(243,246,243);
        float dpi;
        using(var g=CreateGraphics())dpi=g.DpiX/96f;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        MinimumSize=new Size(Math.Min(area.Width,(int)(920*dpi)),Math.Min(area.Height,(int)(650*dpi)));
        Size=new Size(Math.Min(area.Width,(int)(1240*dpi)),Math.Min(area.Height,(int)(844*dpi)));
        if(testing||Startup.StartupCheck){Opacity=0;ShowInTaskbar=false;}
        Controls.Add(web);
        Shown+=async(o,e)=>{try{await StartAsync();}catch(Exception ex){if(!closing)Fail(ex);}};
        Deactivate+=(o,e)=>{if(scanner!=null){scanner.Reset();if(ready&&!closing)Post(new {type="focus",active=false});}};
        Activated+=(o,e)=>{if(ready&&!closing)Post(new {type="focus",active=true});};
        FormClosing+=(o,e)=>{
            if(!testing&&e.CloseReason==CloseReason.UserClosing&&(pending>0||busy)&&!broken){
                e.Cancel=true;Notice("正在处理数据，请稍后关闭");return;
            }
            closing=true;
            if(scanner!=null)scanner.Stop();
            if(player!=null)player.Dispose();
            if(started&&!node.HasExited)try{node.StandardInput.Close();node.WaitForExit(1500);}catch{}
            node.Dispose();
        };
    }
    protected override void WndProc(ref Message msg){
        if(scanner!=null&&!closing){
            if(msg.Msg==0x00FF&&Active)scanner.Receive(msg.LParam);
            if(msg.Msg==0x00FE&&msg.WParam.ToInt32()==2)scanner.Remove(msg.LParam);
        }
        base.WndProc(ref msg);
    }
    void Fail(Exception ex){
        ExitStatus=1;
        if(testing)File.WriteAllText(Path.Combine(Startup.TestDir,"error.txt"),ex.ToString());
        else if(Startup.StartupCheck)Console.Error.WriteLine(ex);
        else MessageBox.Show(this,"启动失败，请检查运行目录写入权限和 Edge WebView2 运行时。\n"+Startup.Root+"\n"+ex.Message,Text);
        Close();
    }
    void OnUI(Action fn){
        if(closing||IsDisposed)return;
        try{BeginInvoke((Action)(()=>{if(!closing)fn();}));}catch(InvalidOperationException){}
    }
    void Post(object value){if(!closing)web.CoreWebView2.PostWebMessageAsJson(json.Serialize(value));}
    void Notice(string message){Post(new {type="notice",message});}
    void Fatal(){
        broken=true;busy=false;pending=0;
        Post(new {type="fatal"});
    }
    void Command(object data){
        if(broken)return;
        try{
            var bytes=Encoding.UTF8.GetBytes(json.Serialize(data)+"\n");
            var pipe=node.StandardInput.BaseStream;
            pipe.Write(bytes,0,bytes.Length);pipe.Flush();
        }catch{Fatal();}
    }
    void Accept(string device,string code){
        if(!Active)return;
        pending++;
        Command(new {action="scan",device,code,voice,at=(DateTime.UtcNow.Ticks-621355968000000000L)/10000});
    }
    void OnData(string data){
        if(data==null){Fatal();return;}
        var m=json.Deserialize<Dictionary<string,object>>(data);
        if(m.ContainsKey("log"))logFolder=(string)((Dictionary<string,object>)m["log"])["dir"];
        switch((string)m["type"]){
            case "fatal":Fatal();return;
            case "state":busy=false;loaded=Convert.ToInt32(m["unique"])>0;break;
            case "scan":
                pending=Math.Max(0,pending-1);
                var row=(Dictionary<string,object>)m["row"];
                if(voice&&(string)row["voice"]!="")player.Push((string)row["kind"]);
                break;
            case "exported":FinishExport();return;
            case "error":
                if((string)m["action"]=="scan")pending=Math.Max(0,pending-1);
                else busy=false;
                break;
        }
        web.CoreWebView2.PostWebMessageAsJson(data);
    }
    void Begin(string label){
        busy=true;scanner.Reset();Post(new {type="busy",label});
    }
    void Add(string[] paths){
        if(paths.Length==0){Notice("未取得文件，请点击导入 Excel");return;}
        Begin("正在合并表格");Command(new {action="add",paths});
    }
    void Pick(){
        using(var dlg=new OpenFileDialog{Title="选择一份或多份 Excel",Multiselect=true,Filter="Excel 工作簿|*.xlsx;*.xlsm",RestoreDirectory=true}){
            if(dlg.ShowDialog(this)==DialogResult.OK)Add(dlg.FileNames);
        }
        web.Focus();
    }
    void Export(){
        using(var dlg=new SaveFileDialog{Title="导出本轮扫码记录",InitialDirectory=Directory.GetParent(Startup.Root).FullName,Filter="Excel 工作簿|*.xlsx",FileName="SN扫码记录_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".xlsx",RestoreDirectory=true,OverwritePrompt=false}){
            if(dlg.ShowDialog(this)!=DialogResult.OK)return;
            destination=dlg.FileName;
            if(!String.Equals(Path.GetExtension(destination),".xlsx",StringComparison.OrdinalIgnoreCase)||File.Exists(destination)){
                Notice("为避免覆盖已有文件，请换一个新的 .xlsx 文件名");return;
            }
            stage=Path.Combine(Startup.Root,"temp",Guid.NewGuid().ToString("N")+".xlsx");
            Begin("正在导出记录");Command(new {action="export",file=stage});
        }
    }
    async void FinishExport(){
        string msg="已导出至 "+destination;
        try{await Task.Run(()=>File.Copy(stage,destination,false));}
        catch(Exception){msg="导出失败，请更换文件名或选择有写入权限的文件夹。默认日志不受影响。";}
        finally{try{File.Delete(stage);}catch{}busy=false;}
        Post(new {type="exported",message=msg});
    }
    void Message(CoreWebView2WebMessageReceivedEventArgs e){
        try{
            var m=json.Deserialize<Dictionary<string,object>>(e.WebMessageAsJson);
            string action=(string)m["action"];
            if(action=="ready"&&!ready){
                ready=true;Post(new {type="init",registered});Command(new {action="status"});web.Focus();return;
            }
            if(!ready||broken)return;
            if(action=="page"){Command(new {action,page=Convert.ToInt32(m["page"]),filter=(string)m["filter"]});return;}
            if(action=="pause"){paused=(bool)m["value"];scanner.Reset();return;}
            if(action=="voice"){voice=(bool)m["value"];if(!voice)player.Cancel();return;}
            if(action=="listen"){player.Push("missing");player.Push("repeat");return;}
            if(action=="logs"){
                if(Directory.Exists(logFolder))Process.Start(new ProcessStartInfo(logFolder){UseShellExecute=true});
                else Notice("日志目录不可用，请及时导出记录");return;
            }
            if(busy||paused)return;
            switch(action){
                case "pick":OnUI(Pick);break;
                case "drop":
                    var paths=new List<string>();
                    foreach(var item in e.AdditionalObjects){
                        var file=item as CoreWebView2File;
                        if(file!=null&&!String.IsNullOrWhiteSpace(file.Path))paths.Add(file.Path);
                    }
                    Add(paths.ToArray());break;
                case "auto":scanner.Auto=(bool)m["value"];break;
                case "submit":if(Active)scanner.SubmitCurrent();break;
                case "paste":if(Active)Accept("粘贴",Clipboard.GetText().Trim());break;
                case "remove":case "reset":case "clear":
                    player.Cancel();Begin("正在更新");
                    Command(new {action,id=m.ContainsKey("id")?Convert.ToInt32(m["id"]):0});break;
                case "export":OnUI(Export);break;
            }
        }catch(Exception ex){Notice("操作失败，请重试。"+ex.Message);}
    }
    async Task StartAsync(){
        CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(Startup.Runtime,"vendor"));
        var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Startup.Root,"webview"));
        if(closing)return;
        await web.EnsureCoreWebView2Async(env);
        if(closing)return;
        var core=web.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled=false;
        core.Settings.AreDevToolsEnabled=false;
        core.Settings.AreBrowserAcceleratorKeysEnabled=false;
        core.Settings.IsZoomControlEnabled=false;
        core.Settings.IsStatusBarEnabled=false;
        core.Settings.AreHostObjectsAllowed=false;
        bool first=true;
        core.NavigationStarting+=(s,e)=>{e.Cancel=!first||!(e.Uri=="about:blank"||e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase));first=false;};
        core.NewWindowRequested+=(s,e)=>e.Handled=true;
        core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
        player=new Player((type,left)=>OnUI(()=>{Post(new {type,left});if(type=="audioError")Command(new {action="audioError"});}));
        scanner=new Scanner(Handle,Accept,(device,code)=>Post(new {type="input",device,code}),Notice);
        registered=scanner.Start();
        node.StartInfo=new ProcessStartInfo{
            FileName=Path.Combine(Startup.Runtime,"node.exe"),Arguments="engine.js",WorkingDirectory=Startup.Runtime,
            CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,
            StandardOutputEncoding=new UTF8Encoding(false)
        };
        var vars=node.StartInfo.EnvironmentVariables;
        vars["SN_DATA"]=Startup.Root;
        vars.Remove("NODE_OPTIONS");vars.Remove("NODE_PATH");vars.Remove("NODE_V8_COVERAGE");
        node.OutputDataReceived+=(s,e)=>OnUI(()=>OnData(e.Data));
        started=node.Start();node.BeginOutputReadLine();
        core.WebMessageReceived+=(s,e)=>Message(e);
        core.NavigateToString(Startup.Read("index.html"));
        if(testing)await TestUI(core);
        else if(Startup.StartupCheck){
            await WaitFor(core,"window.booted===true");
            if(!Directory.Exists(logFolder)||!logFolder.StartsWith(Startup.Root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                throw new IOException("启动日志目录验证失败");
            Close();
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


    async Task TestUI(CoreWebView2 core){
        await WaitFor(core,"window.booted===true");
        if(!registered)throw new Exception("Raw input registration failed");
        await SavePreview(core,"start");
        var a=Path.Combine(Environment.CurrentDirectory,"入库清单.xlsx");
        var b=Path.Combine(Environment.CurrentDirectory,"复核清单.xlsx");
        if(!File.Exists(a)||!File.Exists(b))throw new Exception("请先用 node test.js 生成模拟表");
        await core.ExecuteScriptAsync("let fixture=document.createElement('input');fixture.type='file';fixture.multiple=true;fixture.hidden=true;document.body.append(fixture)");
        var tree=json.Deserialize<Dictionary<string,object>>(await core.CallDevToolsProtocolMethodAsync("DOM.getDocument","{}"));
        var root=(Dictionary<string,object>)tree["root"];
        var elem=json.Deserialize<Dictionary<string,object>>(await core.CallDevToolsProtocolMethodAsync("DOM.querySelector",json.Serialize(new {nodeId=root["nodeId"],selector="input[type=file]"})));
        await core.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles",json.Serialize(new {nodeId=elem["nodeId"],files=new[]{a,b}}));
        await core.ExecuteScriptAsync("let transfer=new DataTransfer();for(let f of fixture.files)transfer.items.add(f);document.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));");
        await WaitFor(core,"$('amount').textContent==='2' && unique===4 && !busy");
        IntPtr one=new IntPtr(1),two=new IntPtr(2);
        scanner.Key(one,16,false);scanner.Key(one,83,false);scanner.Key(two,90,false);
        scanner.Key(one,78,false);scanner.Key(one,16,true);scanner.Key(two,57,false);
        scanner.Key(one,189,false);scanner.Key(one,48,false);scanner.Key(two,57,false);
        scanner.Key(one,49,false);scanner.Key(one,13,false);scanner.Key(two,9,false);
        await WaitFor(core,"stats.total===2 && stats.hit===1 && stats.missing===1 && last.code==='z99'");
        await core.ExecuteScriptAsync("$('tip').lastElementChild.click()");
        await SavePreview(core,"missing");
        foreach(var port in new[]{two,one}){
            foreach(int v in new[]{83,78,189,48,49,13})scanner.Key(port,v,false);
        }
        await WaitFor(core,"stats.total===4 && stats.repeat===2 && $('rows').children.length===4");
        await SavePreview(core,"repeat");
        destination=Path.Combine(Startup.TestDir,"本轮明细.xlsx");
        stage=Path.Combine(Startup.Root,"temp","check.xlsx");
        Begin("导出测试");Command(new {action="export",file=stage});
        await WaitFor(core,"!busy && $('tip').innerText.includes('已导出')");
        if(!File.Exists(destination))throw new Exception("export missing");
        await core.ExecuteScriptAsync("$('tip').lastElementChild.click();$('repeat').click()");
        await WaitFor(core,"$('rows').children.length===2 && $('rows').lastChild.firstChild.textContent==='3'");
        Size=MinimumSize;await Task.Delay(300);
        await SavePreview(core,"compact");
        await WaitFor(core,"document.documentElement.scrollWidth<=innerWidth");
        var path=Path.Combine(Startup.TestDir,"voice.txt");
        for(int i=0;i<50&&(!File.Exists(path)||File.ReadAllLines(path).Length<3);i++)await Task.Delay(100);
        if(!File.Exists(path)||String.Join(",",File.ReadAllLines(path))!="missing,repeat,repeat")throw new Exception("voice mismatch");
        await core.ExecuteScriptAsync("$('voice').click();$('reset').click();$('ok').click()");
        await WaitFor(core,"stats.total===0 && unique===4 && !busy");
        Accept("设备 01","ZZ000");
        await WaitFor(core,"stats.total===1 && stats.missing===1");
        await Task.Delay(200);
        if(File.ReadAllLines(path).Length!=3)throw new Exception("mute mismatch");
        File.WriteAllText(Path.Combine(Startup.TestDir,"passed.txt"),"OK");
        Close();
    }
}
