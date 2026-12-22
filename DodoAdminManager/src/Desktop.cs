using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace DodoAdminManager
{
    static class Desktop
    {
        public static readonly string Login=Environment.GetFolderPath(Environment.SpecialFolder.Startup);
        public static readonly string Desk=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        static string Link(string folder) { return Path.Combine(folder,"DodoAdminManager.lnk"); }
        public static bool Linked(string folder)
        {
            string file=Link(folder);
            if (!File.Exists(file)) return false;
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic shortcut=shell.CreateShortcut(file);
            return String.Equals((string)shortcut.TargetPath,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase);
        }
        public static void SetLink(string folder,bool enabled)
        {
            string file=Link(folder);
            if (Linked(folder))
            {
                if (!enabled) File.Delete(file);
                return;
            }
            if (!enabled) return;
            if (File.Exists(file)) throw new Exception("已存在指向其他程式的捷徑，請先確認 "+file);
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic shortcut=shell.CreateShortcut(file);
            shortcut.TargetPath=Application.ExecutablePath;
            shortcut.WorkingDirectory=Settings.Home;
            shortcut.Arguments=folder==Login ? "--login" : "";
            shortcut.Save();
            if (!Linked(folder)) throw new Exception("無法建立捷徑 "+file);
        }
        public static void Open(string item)
        {
            Process.Start(new ProcessStartInfo(item){UseShellExecute=true});
        }
        public static void Edit(string item)
        {
            if (!Directory.Exists(item) && !File.Exists(item)) throw new Exception("找不到 "+item);
            var code=new[]{Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolder.ProgramFiles}
                .Select(f=>Path.Combine(Environment.GetFolderPath(f), f==Environment.SpecialFolder.LocalApplicationData ? "Programs" : "",
                    "Microsoft VS Code","Code.exe")).FirstOrDefault(File.Exists);
            if (code==null && Directory.Exists(item)) Open(item);
            else Process.Start(code ?? Path.Combine(Environment.SystemDirectory,"notepad.exe"),"\""+item+"\"");
        }

        [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
        public static Icon Dot(Color color)
        {
            using (var bitmap=new Bitmap(32,32))
            using (var g=Graphics.FromImage(bitmap))
            using (var brush=new SolidBrush(color))
            {
                g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                g.FillEllipse(Brushes.White,1,1,30,30);
                g.FillEllipse(brush,3,3,26,26);
                g.FillEllipse(Brushes.White,11,11,10,10);
                var handle=bitmap.GetHicon();
                try { using (var temp=Icon.FromHandle(handle)) return (Icon)temp.Clone(); }
                finally { DestroyIcon(handle); }
            }
        }

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                string key=@"Local\DodoAdminManager_"+Settings.Home.ToUpperInvariant().Replace('\\','_');
                bool first;
                using (var request=new EventWaitHandle(false,EventResetMode.AutoReset,key,out first))
                {
                    if (!first) { request.Set(); return; }
                    using (var form=new Dashboard(request,args.Contains("--login")))
                    {
                        form.Begin();
                        Application.Run();
                    }
                }
            }
            catch (Exception e) { MessageBox.Show(e.Message,"Dodo Admin Manager",MessageBoxButtons.OK,MessageBoxIcon.Error); }
        }
    }
}
