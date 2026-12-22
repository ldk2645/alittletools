using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Collections.Concurrent;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

// A separate local Node process keeps synthesis off the scanner / Excel threads.
// The worker receives only announcement text. The parent owns playback and cancellation.
internal sealed class VoiceQueue : IDisposable {
    readonly BlockingCollection<string> waiting = new BlockingCollection<string>();
    readonly Process worker = new Process();
    readonly object workerLock = new object();
    bool released;
    readonly Action<Exception> onError;
    readonly SynchronizationContext owner = SynchronizationContext.Current;
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    volatile bool stopped, playing;
    internal volatile int Rendered;
    const uint Memory = 4, NoDefault = 2;
    [DllImport("winmm.dll",EntryPoint="PlaySoundW",ExactSpelling=true)]
    static extern bool PlaySound(byte[] data,IntPtr module,uint flags);

    internal VoiceQueue(Action<Exception> error) {
        onError=error;
        worker.StartInfo = new ProcessStartInfo {
            FileName = Path.Combine(Startup.Runtime,"node.exe"),
            Arguments = "offline-voice.js",
            WorkingDirectory = Startup.Runtime,
            UseShellExecute=false, CreateNoWindow=true,
            RedirectStandardInput=true, RedirectStandardOutput=true,
            RedirectStandardError=true
        };
        worker.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        worker.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
        worker.StartInfo.EnvironmentVariables.Remove("NODE_V8_COVERAGE");
        worker.ErrorDataReceived += (s,e) => {
            if (Startup.TestDir!=null && e.Data!=null) {
                try { File.AppendAllText(Path.Combine(Startup.TestDir,"worker.txt"),e.Data+Environment.NewLine); } catch {}
            }
        };
        try {
            worker.Start();
            worker.BeginErrorReadLine();
            Task.Run((Action)Drain);
        } catch { StopWorker(true); throw; }
    }
    internal void Enqueue(string text) {
        if (!stopped) waiting.Add(text);
    }
    void Drain() {
        try {
            var input=worker.StandardInput.BaseStream;
            using(var output=new BinaryReader(worker.StandardOutput.BaseStream)) {
                // Warm up the actual model on every enable. Never play the probe.
                Speak("已匹配，测试清单，工作表一。",input,output,true);
                foreach (string text in waiting.GetConsumingEnumerable()) {
                    if (stopped) break;
                    Speak(text,input,output,false);
                    if (!stopped) Rendered++;
                }
            }
        } catch (Exception ex) {
            if (!stopped) {
                if (owner!=null) owner.Post(_=>{ if(!stopped) onError(ex); },null);
                else onError(ex);
            }
        } finally {
            StopWorker(true);
        }
    }
    void Speak(string text,Stream input,BinaryReader output,bool probe) {
        byte[] line=Encoding.UTF8.GetBytes(json.Serialize(text)+"\n");
        input.Write(line,0,line.Length);
        input.Flush();
        int parts=0;
        while (!stopped) {
            int length=output.ReadInt32();
            if (length==0 && parts>0) break;
            if (length<1024 || length>16000000) throw new InvalidDataException("Invalid audio length");
            byte[] wav=output.ReadBytes(length);
            if (wav.Length!=length || BitConverter.ToUInt32(wav,0)!=0x46464952 ||
                BitConverter.ToUInt32(wav,8)!=0x45564157 || BitConverter.ToUInt32(wav,40)!=length-44)
                throw new InvalidDataException("Invalid WAV data");
            parts++;
            if (probe || stopped) continue;
            if (Startup.TestDir!=null) {
                var suffix=(Rendered+1).ToString()+(parts>1?"-"+parts:"");
                File.WriteAllBytes(Path.Combine(Startup.TestDir,"voice-"+suffix+".wav"),wav);
                if (Rendered==0 && parts==1) {
                    // Verify output with 100 ms of digital silence, without touching system volume.
                    var silent = new byte[44+4410];
                    Array.Copy(wav,silent,44);
                    Array.Copy(BitConverter.GetBytes(silent.Length-8),0,silent,4,4);
                    Array.Copy(BitConverter.GetBytes(silent.Length-44),0,silent,40,4);
                    bool ok=PlaySound(silent,IntPtr.Zero,Memory|NoDefault);
                    File.WriteAllText(Path.Combine(Startup.TestDir,"audio-device.txt"),ok?"OK":"NO OUTPUT");
                }
            } else {
                playing=true;
                try {
                    if (!stopped && !PlaySound(wav,IntPtr.Zero,Memory|NoDefault) && !stopped)
                        throw new InvalidOperationException("Audio output unavailable");
                } finally { playing=false; }
            }
        }
    }
    void StopWorker(bool release=false) {
        // The queue can drain at the same time the UI turns speech off.
        lock (workerLock) {
            if (released) return;
            try { if (!worker.HasExited) worker.Kill(); }
            catch (InvalidOperationException) {}
            catch (System.ComponentModel.Win32Exception) {
                try { worker.StandardInput.Close(); } catch (IOException) {}
            }
            if (release) { released=true; worker.Dispose(); }
        }
    }
    public void Dispose() {
        if (stopped) return;
        stopped=true;
        waiting.CompleteAdding();
        if (playing) PlaySound(null,IntPtr.Zero,0);
        StopWorker();
    }
}
