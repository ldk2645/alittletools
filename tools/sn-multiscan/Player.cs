using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Collections.Concurrent;
using System.Threading;
using System.Threading.Tasks;

internal sealed class Player : IDisposable {
    [DllImport("winmm.dll",EntryPoint="PlaySoundW",ExactSpelling=true)]
    static extern bool PlaySound(byte[] data,IntPtr module,uint flags);
    readonly BlockingCollection<string> waiting=new BlockingCollection<string>();
    readonly Action<string,int> notify;
    readonly byte[] missing, repeat;
    volatile bool closed;
    int count;
    internal Player(Action<string,int> status){
        notify=status;
        missing=File.ReadAllBytes(Path.Combine(Startup.Runtime,"missing.wav"));
        repeat=File.ReadAllBytes(Path.Combine(Startup.Runtime,"repeat.wav"));
        Task.Run((Action)Drain);
    }
    internal void Push(string kind){
        if(closed)return;
        Interlocked.Increment(ref count);
        waiting.Add(kind);
    }
    void Drain(){
        foreach(var kind in waiting.GetConsumingEnumerable()){
            if(closed)break;
            bool ok=false;
            try{
                byte[] bytes=kind=="repeat"?repeat:missing;
                if(Startup.TestDir!=null){
                    File.AppendAllText(Path.Combine(Startup.TestDir,"voice.txt"),kind+Environment.NewLine);
                    byte[] blank=new byte[4454];
                    Array.Copy(bytes,blank,44);
                    BitConverter.GetBytes(blank.Length-8).CopyTo(blank,4);
                    BitConverter.GetBytes(blank.Length-44).CopyTo(blank,40);
                    File.WriteAllText(Path.Combine(Startup.TestDir,"device.txt"),PlaySound(blank,IntPtr.Zero,6)?"OK":"NO AUDIO");
                    ok=true;
                }else ok=PlaySound(bytes,IntPtr.Zero,6);
            }catch(Exception){}
            int left=Interlocked.Decrement(ref count);
            if(!closed)notify(ok?"played":"audioError",left);
        }
    }
    internal void Cancel(){
        string x;
        while(waiting.TryTake(out x))Interlocked.Decrement(ref count);
        PlaySound(null,IntPtr.Zero,0);
    }
    public void Dispose(){
        closed=true;waiting.CompleteAdding();Cancel();
    }
}
