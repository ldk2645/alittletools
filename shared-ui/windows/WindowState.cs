using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

internal static class JournalWindowState {
    internal static void Attach(Form window, string directory, Screen screen) {
        var area=screen.WorkingArea;
        var bounds=new Rectangle(area.Left+(area.Width-Math.Min(1280,area.Width))/2,area.Top+(area.Height-Math.Min(800,area.Height))/2,Math.Min(1280,area.Width),Math.Min(800,area.Height));
        string path=Path.Combine(directory,"window-v1.txt");
        bool maximized=false;
        try {
            int[] saved=File.ReadAllLines(path).Select(Int32.Parse).ToArray();
            if(saved.Length==5 && saved[2]>=400 && saved[3]>=300){
                var old=new Rectangle(saved[0],saved[1],saved[2],saved[3]);
                if(Screen.AllScreens.Any(s=>s.WorkingArea.IntersectsWith(old)))area=Screen.FromRectangle(old).WorkingArea;
                bounds.Size=new Size(Math.Min(old.Width,area.Width),Math.Min(old.Height,area.Height));
                bounds.Location=new Point(Math.Max(area.Left,Math.Min(old.Left,area.Right-bounds.Width)),Math.Max(area.Top,Math.Min(old.Top,area.Bottom-bounds.Height)));
                maximized=saved[4]==1;
            }
        } catch(IOException){} catch(UnauthorizedAccessException){} catch(FormatException){} catch(OverflowException){}
        window.StartPosition=FormStartPosition.Manual;window.Bounds=bounds;
        if(maximized)window.WindowState=FormWindowState.Maximized;
        window.FormClosing+=(s,e)=>{
            if(window.WindowState==FormWindowState.Minimized)return;
            var b=window.WindowState==FormWindowState.Normal?window.Bounds:window.RestoreBounds;
            var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                File.WriteAllLines(tmp,new[]{b.X,b.Y,b.Width,b.Height,window.WindowState==FormWindowState.Maximized?1:0}.Select(n=>n.ToString()).ToArray());
                if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        };
    }
}
