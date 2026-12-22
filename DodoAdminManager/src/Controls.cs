using System;
using System.Drawing;
using System.Windows.Forms;

namespace DodoAdminManager
{
    static class UI
    {
        // manifest 採系統 DPI。位置與尺寸共用同一比例，字型由 Windows 依點數換算。
        static readonly float Scale=SystemScale();
        static float SystemScale()
        {
            using (var screen=Graphics.FromHwnd(IntPtr.Zero)) return screen.DpiX/96f;
        }
        static int Pixel(int value) { return (int)Math.Round(value*Scale); }
        public static Rectangle Box(int x,int y,int w,int h)
        {
            return Rectangle.FromLTRB(Pixel(x),Pixel(y),Pixel(x+w),Pixel(y+h));
        }

        public static readonly Color Ink=Color.FromArgb(26,46,68), Muted=Color.FromArgb(78,100,122),
            Accent=Color.FromArgb(0,104,117), Paper=Color.FromArgb(242,246,249), Border=Color.FromArgb(208,220,228),
            Red=Color.FromArgb(183,50,45), Green=Color.FromArgb(0,129,90), Amber=Color.FromArgb(175,104,0);

        public static Label Text(Control parent,string title,int x,int y,int w,int h,bool bold=false)
        {
            var c=new Label { AutoSize=false,Text=title,Bounds=UI.Box(x,y,w,h),AutoEllipsis=true,UseMnemonic=false,
                TextAlign=ContentAlignment.MiddleLeft,ForeColor=bold ? Ink : Muted };
            if (bold) c.Font=new Font(parent.Font,FontStyle.Bold);
            parent.Controls.Add(c);
            return c;
        }
        public static Button Button(Control parent,string title,int x,int y,int w,Action action,bool primary=false)
        {
            var b=new Button { Text=title, Bounds=UI.Box(x,y,w,34),FlatStyle=FlatStyle.Flat,
                BackColor=primary ? Accent : Color.White,ForeColor=primary ? Color.White : Ink,Cursor=Cursors.Hand };
            b.FlatAppearance.BorderColor=primary ? Accent : Border;
            b.Click+=delegate { Guard(action); };
            parent.Controls.Add(b);
            return b;
        }
        public static void Guard(Action action)
        {
            try { action(); }
            catch (Exception e) { MessageBox.Show(e.Message,"Dodo Admin Manager",MessageBoxButtons.OK,MessageBoxIcon.Warning); }
        }
        public static CheckBox Check(Control parent,string title,int x,int y,int w)
        {
            var c=new CheckBox { Text=title,Bounds=UI.Box(x,y,w,30),ForeColor=Ink };
            parent.Controls.Add(c);
            return c;
        }
        public static NumericUpDown Number(Control parent,int x,int y,int min,int max)
        {
            var c=new NumericUpDown { Bounds=UI.Box(x,y,82,30),Minimum=min,Maximum=max };
            parent.Controls.Add(c);
            return c;
        }
    }

    sealed class Editor
    {
        TextBox directory, executable, arguments, host;
        NumericUpDown port;
        CheckBox auto;
        static TextBox Field(Control parent,string label,int x,int y,int width)
        {
            UI.Text(parent,label,x,y,width,21);
            var field=new TextBox {Bounds=UI.Box(x,y+22,width,26)};
            parent.Controls.Add(field);
            return field;
        }
        public Editor(Control parent,int x,string heading)
        {
            UI.Text(parent,heading,x,0,190,30,true);
            auto=UI.Check(parent,"自動啟動",x+262,0,112);
            directory=Field(parent,"工作目錄",x,32,372);
            executable=Field(parent,"執行檔",x,84,372);
            arguments=Field(parent,"啟動參數",x,136,372);
            host=Field(parent,"Host",x,188,260);
            UI.Text(parent,"Port",x+290,188,82,21);
            port=UI.Number(parent,x+290,210,1,65535);
        }
        public void Load(ServiceConfig config)
        {
            directory.Text=config.Directory;
            executable.Text=config.Executable;
            arguments.Text=config.Arguments;
            host.Text=config.Host;
            port.Value=config.Port;
            auto.Checked=config.AutoStart;
        }
        public ServiceConfig Read()
        {
            return new ServiceConfig { Directory=directory.Text.Trim(),Executable=executable.Text.Trim(),
                Arguments=arguments.Text.Trim(),Host=host.Text.Trim(),Port=(int)port.Value,AutoStart=auto.Checked };
        }
    }

    sealed class Row
    {
        Label title, detail;
        Button start,stop,restart;
        public Row(Control parent,int y,int index,Action<int,string> run)
        {
            var box=new Panel { Bounds=UI.Box(0,y,788,90),BackColor=Color.White };
            parent.Controls.Add(box);
            title=UI.Text(box,"",20,12,375,30,true);
            detail=UI.Text(box,"",20,44,375,32);
            start=UI.Button(box,"啟動",408,28,80,()=>run(index,"start"),true);
            stop=UI.Button(box,"停止",500,28,80,()=>run(index,"stop"));
            restart=UI.Button(box,"重啟",592,28,80,()=>run(index,"restart"));
            UI.Button(box,"日誌",684,28,80,()=>run(index,"log"));
        }
        public void Update(Service s)
        {
            title.Text=(s.Name=="Backend" ? "後端  /  FastAPI" : "前端  /  Vite")+"      "+s.Config.Host+":"+s.Config.Port;
            detail.Text=s.Detail;
            detail.ForeColor=s.Running ? UI.Green : s.Blocked || s.Status==State.Failed ? UI.Red : s.Busy ? UI.Amber : UI.Muted;
            start.Enabled=!s.Busy && !s.Blocked;
            stop.Enabled=s.Busy && s.Status!=State.Stopping;
            restart.Enabled=s.Busy && !s.Transitioning;
        }
    }
}
