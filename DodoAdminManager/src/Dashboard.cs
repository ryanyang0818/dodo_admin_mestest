using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace DodoAdminManager
{
    sealed class Dashboard : Form
    {
        readonly EventWaitHandle request;
        readonly bool login;
        readonly System.Windows.Forms.Timer tick=new System.Windows.Forms.Timer {Interval=500};
        readonly NotifyIcon tray=new NotifyIcon();
        readonly Icon[] icons={Desktop.Dot(Color.Gray),Desktop.Dot(Color.Orange),Desktop.Dot(UI.Green),Desktop.Dot(UI.Red)};
        readonly ContextMenuStrip menu=new ContextMenuStrip();
        readonly Panel overview=new Panel(), options=new Panel();
        readonly Row[] rows=new Row[2];
        readonly Editor backend,frontend;
        readonly CheckBox autoLogin,desktop,hidden,closeToTray,recover;
        readonly NumericUpDown delay,timeout;
        readonly Label environment,message,summary;
        readonly Button settingsButton,startAll,stopAll,restartAll;
        readonly ToolStripItem trayStart,trayStop,trayRestart;
        Service[] services;
        Preferences prefs;
        string file,original;
        bool editing,quitting;
        int lastIcon=-1;

        public Dashboard(EventWaitHandle signal,bool fromLogin)
        {
            request=signal;
            login=fromLogin;
            SuspendLayout();
            AutoScaleMode=AutoScaleMode.None;
            Font=new Font("Microsoft JhengHei UI",10);
            Text="Dodo Admin Manager";
            BackColor=UI.Paper;
            ClientSize=UI.Box(0,0,844,570).Size;
            FormBorderStyle=FormBorderStyle.FixedSingle;
            MaximizeBox=false;
            StartPosition=FormStartPosition.CenterScreen;
            var top=new Panel {BackColor=UI.Ink,Bounds=UI.Box(0,0,844,78)};
            Controls.Add(top);
            var brand=UI.Text(top,"Dodo Admin",28,6,216,36,true);
            brand.Font=new Font(Font.FontFamily,17,FontStyle.Bold);
            brand.ForeColor=Color.White;
            var path=UI.Text(top,Settings.Root,29,45,635,27);
            path.ForeColor=Color.FromArgb(190,212,228);
            environment=UI.Text(top,"",252,9,392,33,true);
            settingsButton=UI.Button(top,"管理器設定",676,22,140,OpenOptions);

            foreach (var panel in new[]{overview,options})
            {
                panel.Bounds=UI.Box(28,92,788,415);
                Controls.Add(panel);
            }
            summary=UI.Text(overview,"",0,0,385,38,true);
            startAll=UI.Button(overview,"全部啟動",404,2,120,()=>All("start"),true);
            stopAll=UI.Button(overview,"全部停止",536,2,120,()=>All("stop"));
            restartAll=UI.Button(overview,"全部重啟",668,2,120,()=>All("restart"));
            rows[0]=new Row(overview,54,0,Run);
            rows[1]=new Row(overview,156,1,Run);
            UI.Text(overview,"快速開啟",0,262,140,32,true);
            UI.Button(overview,"前端網站",0,302,145,Website,true);
            UI.Button(overview,"專案目錄",160,302,145,()=>Desktop.Open(Settings.Root));
            UI.Button(overview,"VS Code",320,302,145,()=>Desktop.Edit(Settings.Root));
            UI.Button(overview,"編輯 .env",480,302,145,()=>Desktop.Edit(Path.Combine(Settings.Root,".env")));
            UI.Button(overview,"管理器原始碼",640,302,148,()=>Desktop.Edit(Path.Combine(Settings.Home,"src")));
            UI.Button(overview,"目前 JSON",0,352,145,()=>Desktop.Edit(file));
            UI.Button(overview,"設定資料夾",160,352,145,()=>Desktop.Open(Settings.Config));
            UI.Button(overview,"重新載入",320,352,145,Reload);
            UI.Button(overview,"日誌資料夾",480,352,145,OpenLogs);
            UI.Button(overview,"縮小至系統匣",640,352,148,Hide);

            backend=new Editor(options,0,"後端  Backend");
            frontend=new Editor(options,416,"前端  Frontend");
            UI.Text(options,"相對路徑以專案目錄為準。管理器自動加上 Host、Port 及前端 --strictPort。",0,239,782,25);
            autoLogin=UI.Check(options,"Windows 登入後執行",0,267,243);
            desktop=UI.Check(options,"建立桌面捷徑",266,267,240);
            recover=UI.Check(options,"異常時自動重啟（最多 3 次）",516,267,270);
            hidden=UI.Check(options,"登入時縮小至系統匣",0,298,250);
            closeToTray=UI.Check(options,"關閉視窗時縮至系統匣",266,298,250);
            UI.Text(options,"啟動延遲（秒）",0,332,122,28);
            delay=UI.Number(options,132,333,0,600);
            UI.Text(options,"啟動逾時（秒）",266,332,122,28);
            timeout=UI.Number(options,398,333,1,600);
            UI.Button(options,"檢查環境",0,370,134,Check);
            UI.Button(options,"編輯 JSON",146,370,134,()=>Desktop.Edit(file));
            UI.Button(options,"重新載入",292,370,134,Reload);
            UI.Button(options,"儲存並套用",618,370,170,Save,true);
            message=UI.Text(this,"",28,511,788,45);
            message.ForeColor=UI.Accent;
            MenuItem("開啟管理器",Reveal);
            MenuItem("開啟前端網站",Website);
            menu.Items.Add(new ToolStripSeparator());
            trayStart=MenuItem("全部啟動",()=>All("start"));
            trayStop=MenuItem("全部停止",()=>All("stop"));
            trayRestart=MenuItem("全部重啟",()=>All("restart"));
            menu.Items.Add(new ToolStripSeparator());
            MenuItem("執行日誌",OpenLogs);
            MenuItem("管理器設定",()=>{Reveal(); if (!editing) OpenOptions();});
            MenuItem("結束管理器",Quit);
            tray.ContextMenuStrip=menu;
            tray.MouseClick+=(s,e)=>{ if (e.Button==MouseButtons.Left) Reveal(); };
            tick.Tick+=delegate { if (request.WaitOne(0)) Reveal(); RefreshStatus(); };
            ResumeLayout(true);
        }

        ToolStripItem MenuItem(string caption,Action action)
        {
            return menu.Items.Add(caption,null,delegate { UI.Guard(action); });
        }
        bool Confirmed { get { return prefs.ConfirmedProfile==Path.GetFileName(file); } }
        bool Busy { get { return services.Any(s=>s.Busy); } }
        string Logs { get { return Path.Combine(Settings.Home,"logs",Path.GetFileNameWithoutExtension(file)); } }
        void OpenLogs() { Directory.CreateDirectory(Logs); Desktop.Open(Logs); }
        void Website()
        {
            var service=services[1];
            if (!service.Running) throw new Exception("前端尚未監聽或無法確認服務歸屬。");
            var c=service.Config;
            Desktop.Open("http://"+(c.Host=="0.0.0.0" ? "localhost" : c.Host)+":"+c.Port+"/");
        }
        void Reveal() { Show(); WindowState=FormWindowState.Normal; Activate(); }
        void OpenOptions()
        {
            editing=!editing;
            options.Visible=editing;
            overview.Visible=!editing;
            settingsButton.Text=editing ? "返回服務管理" : "管理器設定";
            message.Text=editing ? "設定只套用至目前環境。修改服務參數前請先停止受管服務。" : "每 0.5 秒更新監聽狀態。外部程序僅供監看。";
        }

        public void Begin()
        {
            Reload();
            tray.Visible=true;
            // 上次儲存的環境只影響首次設定畫面，不得阻擋本次選定環境的自動啟動。
            Schedule();
            if (!login || !prefs.StartHidden || !Confirmed) Reveal();
            tick.Start();
        }
        void Reload()
        {
            if (services!=null && Busy) throw new Exception("請先停止受管服務，再重新載入。");
            string selected=Settings.SelectFile(Settings.Config);
            string content=File.ReadAllText(selected);
            var p=Settings.Read<Profile>(selected);
            p.Validate();
            var local=Settings.Exists(Settings.Manager) ? Settings.Read<Preferences>(Settings.Manager) : new Preferences();
            if (local.DelaySeconds<0 || local.DelaySeconds>600) throw new Exception("啟動延遲須介於 0 到 600 秒。");
            bool linked=Desktop.Linked(Desktop.Login), shortcut=Desktop.Linked(Desktop.Desk);
            file=selected;
            original=content;
            prefs=local;
            services=new[]{new Service(true,p,Logs),new Service(false,p,Logs)};
            foreach (var s in services) s.AutoRestart=prefs.AutoRestart;
            bool test=Path.GetFileName(file)=="test.json";
            environment.Text=(test ? "測試區   /   " : "正式區   /   ")+"config\\"+Path.GetFileName(file);
            environment.ForeColor=test ? Color.FromArgb(125,222,236) : Color.FromArgb(255,170,138);
            Text="Dodo Admin Manager  ·  "+(test ? "TEST" : "PROD");
            autoLogin.Checked=linked;
            desktop.Checked=shortcut;
            hidden.Checked=prefs.StartHidden;
            closeToTray.Checked=prefs.CloseToTray;
            recover.Checked=prefs.AutoRestart;
            delay.Value=prefs.DelaySeconds;
            timeout.Value=p.TimeoutSeconds;
            backend.Load(p.Backend);
            frontend.Load(p.Frontend);
            editing=Confirmed;
            OpenOptions();
            if (!Confirmed) message.Text="已載入 "+Path.GetFileName(file)+"，開啟管理器時依此檔自動啟動。可按「返回服務管理」查看狀態。";
            RefreshStatus();
        }
        void Schedule()
        {
            foreach (var s in services)
                if (s.Config.AutoStart) s.Schedule(prefs.DelaySeconds);
            RefreshStatus();
        }
        Profile FormProfile()
        {
            var p=new Profile { Backend=backend.Read(),Frontend=frontend.Read(),TimeoutSeconds=(int)timeout.Value };
            p.Validate();
            return p;
        }
        void Check()
        {
            var p=FormProfile();
            p.Backend.Check();
            p.Frontend.Check();
            message.Text="路徑檢查通過。"+String.Join("   ",new[]{p.Backend,p.Frontend}.Select(c=>
                c.Port+(Listeners.Owners(c.Port).Length==0 ? " 可用" : " 已有程序監聽")));
        }
        void VerifyFile()
        {
            if (Settings.SelectFile(Settings.Config)!=file || File.ReadAllText(file)!=original)
                throw new Exception("設定檔已變更。請先停止受管服務並重新載入。");
        }
        void Save()
        {
            VerifyFile();
            var p=FormProfile();
            var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
            bool changed=serializer.Serialize(p)!=serializer.Serialize(Settings.Read<Profile>(file));
            if (changed && Busy) throw new Exception("修改服務設定前，請先停止受管服務。");
            if (changed)
            {
                p.Backend.Check();
                p.Frontend.Check();
            }
            var local=new Preferences { ConfirmedProfile=Path.GetFileName(file),DelaySeconds=(int)delay.Value,
                AutoRestart=recover.Checked,CloseToTray=closeToTray.Checked,StartHidden=hidden.Checked };
            if (changed)
            {
                Settings.Write(file,p);
                original=File.ReadAllText(file);
            }
            Desktop.SetLink(Desktop.Desk,desktop.Checked);
            Desktop.SetLink(Desktop.Login,autoLogin.Checked);
            Settings.Write(Settings.Manager,local);
            prefs=local;
            if (changed) Reload();
            else
            {
                foreach (var s in services) s.AutoRestart=prefs.AutoRestart;
                if (editing) OpenOptions();
            }
            message.Text="已儲存。"+(autoLogin.Checked ? "已建立 Windows 登入捷徑。" : "未設定登入捷徑。")+
                "自動啟動設定於下次開啟管理器時生效。";
        }
        void All(string action)
        {
            for (int i=0;i<2;i++) Run(i,action);
        }
        void Run(int index,string action)
        {
            var s=services[index];
            if (action=="log")
            {
                if (!File.Exists(s.LogFile)) throw new Exception("目前沒有此服務的日誌。");
                Desktop.Edit(s.LogFile);
                return;
            }
            if (action!="stop")
            {
                VerifyFile();
            }
            if (action=="stop") s.Stop(false);
            else if (action=="restart" && s.Busy) s.Stop(true);
            else if (!s.Blocked) s.Start();
            RefreshStatus();
            message.Text=s.Name+"   "+(s.Transitioning ? "請查看上方服務狀態。" : s.Detail);
        }
        void RefreshStatus()
        {
            for (int i=0;i<2;i++) { services[i].Poll(); rows[i].Update(services[i]); }
            bool ready=!services.Any(s=>s.Transitioning);
            startAll.Enabled=trayStart.Enabled=ready && services.Any(s=>!s.Busy && !s.Blocked);
            restartAll.Enabled=trayRestart.Enabled=ready && services.Any(s=>!s.Blocked);
            stopAll.Enabled=trayStop.Enabled=services.Any(s=>s.Busy && s.Status!=State.Stopping);
            int count=services.Count(s=>s.Running);
            bool problem=services.Any(s=>s.Status==State.Failed || s.Status==State.Conflict);
            summary.Text="服務監聽   "+count+" / 2"+(problem ? "     請檢查服務狀態" : "");
            int level=problem ? 3 : count==2 ? 2 : count>0 || Busy ? 1 : 0;
            tray.Text=Text+"  |  "+count+"/2"+(problem ? "  異常" : "");
            if (lastIcon==level) return;
            tray.Icon=Icon=icons[level];
            lastIcon=level;
            if (problem && tray.Visible && !Visible) tray.ShowBalloonTip(5000,Text,"服務異常，請開啟管理器查看。",ToolTipIcon.Warning);
        }
        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!quitting && e.CloseReason==CloseReason.UserClosing)
            {
                e.Cancel=true;
                if (prefs.CloseToTray) Hide();
                else BeginInvoke(new Action(Quit));
            }
            else if (!quitting) Application.ExitThread();
            base.OnFormClosing(e);
        }
        void Quit()
        {
            if (Busy && MessageBox.Show("結束管理器將停止本次啟動的服務及等待中的工作。確定結束？",
                Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) return;
            quitting=true;
            Application.ExitThread();
        }
        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                tick.Dispose();
                tray.Dispose();
                menu.Dispose();
                if (services!=null) foreach (var s in services) s.Dispose();
                foreach (var icon in icons) icon.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
