using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("淘宝经营汇总")]
[assembly: AssemblyProduct("淘宝经营汇总")]
[assembly: AssemblyVersion("1.2.0.1")]

internal static class Launcher {
    private const string Title = "淘宝经营汇总";

    [STAThread]
    private static int Main(string[] args) {
        string readyFile = args.Length == 2 && args[0] == "--ready-file" ? args[1] : null;
        try {
            const string instanceKey = "Local\\JournalTaobaoPerformance-Window";
            bool first;
            using (var mutex = new Mutex(true, readyFile == null ? instanceKey : null, out first)) {
                if (!first) {
                    BusinessWindow.ActivateExisting(instanceKey);
                    return 0;
                }
                return Run(readyFile, instanceKey);
            }
        } catch (Exception error) {
            if (readyFile != null) File.WriteAllText(readyFile, error.ToString());
            else MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static int Run(string readyFile, string instanceKey) {
        string bundle = Install();
        var start = new ProcessStartInfo(Path.Combine(bundle, "node", "node.exe"), "server.js") {
            WorkingDirectory = Path.Combine(bundle, "app"),
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
        };
        start.EnvironmentVariables["TAOBAO_UI_DIR"]=Path.GetDirectoryName(bundle);
        start.EnvironmentVariables["TAOBAO_NOTES_DIR"] = AppDomain.CurrentDomain.BaseDirectory;
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        using (var process = Process.Start(start)) {
            try {
                var ready = process.StandardOutput.ReadLineAsync();
                if (!ready.Wait(15000)) throw new IOException("本地服务启动超时。");
                Uri address;
                if (!Uri.TryCreate(ready.Result, UriKind.Absolute, out address)
                    || address.Scheme != "http" || address.Host != "127.0.0.1") {
                    throw new IOException("本地服务启动失败。");
                }
                var health=(System.Net.HttpWebRequest)System.Net.WebRequest.Create(new Uri(address,"api/health"));
                health.Proxy=null;health.Timeout=5000;
                using(var reply=health.GetResponse())
                using(var input=new StreamReader(reply.GetResponseStream())) {
                    var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
                    var data=serializer.Deserialize<System.Collections.Generic.Dictionary<string,object>>(input.ReadToEnd());
                    if((string)data["app"]!="taobao-performance" || Convert.ToInt32(data["pid"])!=process.Id)throw new IOException("本机服务身份核对失败。");
                }
                if (readyFile != null) File.WriteAllText(readyFile, address.AbsoluteUri);
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (readyFile == null) {
                    BusinessWindow.Run(Title, Path.GetDirectoryName(bundle), instanceKey, cancel => address.AbsoluteUri);
                } else {
                    using (var manager = MakeWindow(address)) Application.Run(manager);
                }
            } finally {
                if (!process.HasExited) {
                    process.Kill();
                    process.WaitForExit(3000);
                }
            }
        }
        return 0;
    }

    // Explicit --ready-file mode is retained for external browser workflows.
    private static Form MakeWindow(Uri address) {
        var window = new Form {
            Text = Title,
            ClientSize = new Size(410, 135),
            StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false
        };
        var label = new Label { Text = "本地工作台已启动。关闭此窗口即可退出。", Left = 20, Top = 19, Width = 360 };
        var link = new LinkLabel { Text = address.AbsoluteUri, Left = 20, Top = 49, Width = 360 };
        var open = new Button { Text = "打开工作台", Left = 20, Top = 84, Width = 120, Height = 30 };
        var close = new Button { Text = "退出", Left = 155, Top = 84, Width = 90, Height = 30 };
        open.Click += (sender, args) => Open(address);
        link.LinkClicked += (sender, args) => Open(address);
        close.Click += (sender, args) => window.Close();
        window.Controls.AddRange(new Control[] { label, link, open, close });
        return window;
    }

    private static void Open(Uri address) {
        try {
            Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true });
        } catch {
            MessageBox.Show("请将窗口中的地址复制到浏览器打开。", Title);
        }
    }

    private static string Install() {
        string[] locations = {
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            AppDomain.CurrentDomain.BaseDirectory,
            Path.GetTempPath()
        };
        foreach (string location in locations) {
            if (String.IsNullOrEmpty(location)) continue;
            try {
                return InstallTo(Path.Combine(location, "TbPerf"));
            } catch (UnauthorizedAccessException) {
                // A portable copy can use its own directory when AppData is read-only.
            } catch (PathTooLongException) { }
        }
        throw new IOException("无法写入本地运行目录。请将 EXE 放在可写入的文件夹后重试。");
    }

    private static string InstallTo(string root) {
        string target = Path.Combine(root, BuildInfo.Sha256.Substring(0, 16));
        using (var mutex = new Mutex(false, "Local\\TaobaoPerformance-" + BuildInfo.Sha256.Substring(0, 16))) {
            try {
                if (!mutex.WaitOne(20000)) throw new IOException("等待内置文件解包超时，请重试。");
            } catch (AbandonedMutexException) { }
            try {
                if (File.Exists(Path.Combine(target, ".ready"))) return target;
                using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
                using (var sha = SHA256.Create()) {
                    if (payload == null) throw new IOException("内置运行文件缺失。");
                    string digest = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").ToLowerInvariant();
                    if (digest != BuildInfo.Sha256) throw new IOException("EXE 内置运行文件校验失败。");
                    payload.Position = 0;
                    using (var zip = new ZipArchive(payload)) ExtractFiles(zip, target);
                }
                File.WriteAllText(Path.Combine(target, ".ready"), BuildInfo.Sha256);
                return target;
            } finally {
                mutex.ReleaseMutex();
            }
        }
    }

    private static void ExtractFiles(ZipArchive zip, string target) {
        string prefix = Path.GetFullPath(target) + Path.DirectorySeparatorChar;
        foreach (var entry in zip.Entries) {
            if (entry.Name.Length == 0) continue;
            string file = Path.GetFullPath(Path.Combine(target, entry.FullName));
            if (!file.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) {
                throw new IOException("内置运行文件路径无效。");
            }
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (var input = entry.Open())
            using (var output = File.Create(file)) input.CopyTo(output);
        }
    }
}
