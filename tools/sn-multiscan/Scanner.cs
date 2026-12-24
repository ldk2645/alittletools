using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Windows.Forms;

// Read only for this foreground window. Keep shift, typing and terminators local to each HID.
internal sealed class Scanner {
    [StructLayout(LayoutKind.Sequential)]
    struct Device { public ushort Page,Usage; public uint Flags; public IntPtr Target; }
    [StructLayout(LayoutKind.Sequential)]
    struct Packet {
        public uint Type,Size; public IntPtr Handle,Param;
        public ushort Make,Flags,Reserved,Key;
        public uint Message,Extra;
    }
    [DllImport("user32.dll",SetLastError=true)]
    static extern bool RegisterRawInputDevices(Device[] devices,uint count,uint size);
    [DllImport("user32.dll")]
    static extern uint GetRawInputData(IntPtr data,uint cmd,out Packet packet,ref uint size,uint header);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    sealed class Port {
        internal string Text="",Name;
        internal bool Shift,Ctrl,Alt,Invalid;
        internal long Last;
        internal void Clear(){Text="";Invalid=Shift=Ctrl=Alt=false;}
    }
    readonly Dictionary<IntPtr,Port> ports=new Dictionary<IntPtr,Port>();
    readonly IntPtr owner;
    readonly Action<string,string> scan,preview;
    readonly Action<string> warning;
    readonly System.Windows.Forms.Timer idle=new System.Windows.Forms.Timer{Interval=50};
    Port current;
    int next;
    internal bool Auto;
    internal Scanner(IntPtr hwnd,Action<string,string> accept,Action<string,string> display,Action<string> error){
        owner=hwnd;scan=accept;preview=display;warning=error;
        idle.Tick+=(o,e)=>{
            if(!Auto||GetForegroundWindow()!=owner)return;
            foreach(Port p in ports.Values)
                if((p.Text.Length!=0||p.Invalid)&&DateTime.UtcNow.Ticks-p.Last>3500000L)Submit(p);
        };
        idle.Start();
    }
    internal bool Start(){
        var d=new Device{Page=1,Usage=6,Flags=0x2100,Target=owner}; // INPUTSINK (WebView child focus) + DEVNOTIFY
        return RegisterRawInputDevices(new[]{d},1,(uint)Marshal.SizeOf(typeof(Device)));
    }
    internal void Stop(){
        idle.Dispose();
        RegisterRawInputDevices(new[]{new Device{Page=1,Usage=6,Flags=1}},1,(uint)Marshal.SizeOf(typeof(Device)));
    }
    internal void Reset(){
        foreach(Port port in ports.Values)port.Clear();
        current=null;
    }
    internal void Remove(IntPtr id){
        Port p;
        if(ports.TryGetValue(id,out p)&&current==p){current=null;preview("","");}
        ports.Remove(id);
    }
    internal void Receive(IntPtr raw){
        if(GetForegroundWindow()!=owner)return;
        uint size=(uint)Marshal.SizeOf(typeof(Packet));
        Packet pkt;
        if(GetRawInputData(raw,0x10000003,out pkt,ref size,(uint)(8+2*IntPtr.Size))==uint.MaxValue||pkt.Type!=1)return;
        Key(pkt.Handle,pkt.Key,(pkt.Flags&1)!=0);
    }
    internal void SubmitCurrent(){if(current!=null)Submit(current);}
    void Submit(Port p){
        var text=p.Text.Trim();
        bool invalid=p.Invalid;
        p.Clear();
        if(current==p){
            current=null;
            foreach(Port other in ports.Values)if(other.Text.Length>0)current=other;
            preview(current==null?"":current.Name,current==null?"":current.Text);
        }
        if(invalid)warning(p.Name+" 输入过长或有无法识别的字符，请重新扫描");
        else if(text.Length>0)scan(p.Name,text);
    }
    static char Decode(int v,bool shift){
        if(v>=65&&v<=90)return (char)(v+(shift?0:32));
        if(v>=48&&v<=57)return shift?")!@#$%^&*("[v-48]:(char)v;
        if(v>=96&&v<=105)return (char)(v-48);
        switch(v){
            case 32:return ' ';case 106:return '*';case 107:return '+';
            case 109:return '-';case 110:return '.';case 111:return '/';
            case 186:return shift?':':';';case 187:return shift?'+':'=';
            case 188:return shift?'<':',';case 189:return shift?'_':'-';
            case 190:return shift?'>':'.';case 191:return shift?'?':'/';
            case 192:return shift?'~':'\x60';case 219:return shift?'{':'[';
            case 220:return shift?'|':'\\';case 221:return shift?'}':']';
            case 222:return shift?'"':'\''; default:return '\0';
        }
    }
    internal void Key(IntPtr handle,int v,bool up){
        Port p;
        if(!ports.TryGetValue(handle,out p)){
            if(up)return;
            ports.Add(handle,p=new Port{Name="设备 "+(++next).ToString("00")});
        }
        if(v==16||v==160||v==161){p.Shift=!up;return;}
        if(v==17||v==162||v==163){p.Ctrl=!up;return;}
        if(v==18||v==164||v==165){p.Alt=!up;return;}
        if(up||p.Ctrl||p.Alt||v==20||v==144||v==255)return;
        if(v==13||v==9){Submit(p);return;}
        if(v==27)p.Clear();
        else if(v==8){if(p.Text.Length!=0)p.Text=p.Text.Substring(0,p.Text.Length-1);}
        else{
            char ch=Decode(v,p.Shift);
            if(ch==0){if(p.Text.Length>0)p.Invalid=true;return;}
            if(p.Text.Length>=512)p.Invalid=true;else p.Text+=ch;
        }
        p.Last=DateTime.UtcNow.Ticks;
        current=p;
        preview(p.Name,p.Text);
    }
}
