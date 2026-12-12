using System;
using System.IO;
using System.Threading;

internal static class WorkspaceData {
    private static bool Writable(string directory) {
        try {
            Directory.CreateDirectory(directory);
            string probe = Path.Combine(directory, ".write-" + Guid.NewGuid().ToString("N"));
            using (var stream = new FileStream(probe, FileMode.CreateNew, FileAccess.Write,
                    FileShare.None, 4096, FileOptions.DeleteOnClose)) {
                stream.WriteByte(0);
            }
            return true;
        } catch (UnauthorizedAccessException) { return false; }
          catch (IOException) { return false; }
    }

    internal static string Select(string requested, string app, string portableName, params string[] settings) {
        if (requested != null) {
            if (Writable(requested)) return requested;
            throw new IOException("指定的数据目录不可写，请检查目录权限。\n" + requested);
        }

        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string normal = String.IsNullOrEmpty(local) ? null : Path.Combine(local, app);
        var folder = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
        string portable = Path.Combine(folder.FullName, portableName);
        // A previous portable installation takes precedence, even after permissions change.
        if (Directory.Exists(portable)) {
            if (Writable(portable)) return portable;
            throw new IOException("已有便携数据目录不可写，请检查目录权限。\n" + portable);
        }
        if (normal != null && Writable(normal)) return normal;

        // The V2 distribution can be placed one directory below an existing portable installation.
        if (folder.Name == "Journal Workspace V2" && folder.Parent != null) {
            string previous = Path.Combine(folder.Parent.FullName, portableName);
            if (Directory.Exists(previous) && Array.Exists(settings, name => File.Exists(Path.Combine(previous, name)))) {
                if (Writable(previous)) return previous;
                throw new IOException("旧版数据目录不可写，请检查目录权限。\n" + previous);
            }
        }
        if (!Writable(portable)) throw new IOException("无法创建工作台数据目录，请将程序放到可写入的文件夹中。");
        if (normal != null) {
            foreach (string name in settings) {
                string source = Path.Combine(normal, name);
                string target = Path.Combine(portable, name);
                if (File.Exists(source) && !File.Exists(target)) {
                    try { File.Copy(source, target, false); }
                    catch (IOException) { if (!File.Exists(target)) throw; }
                }
            }
        }
        return portable;
    }

    internal static void Log(string path, string message) {
        try { File.AppendAllText(path, DateTime.Now.ToString("s") + " " + message + Environment.NewLine); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
