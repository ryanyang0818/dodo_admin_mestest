using System;
using System.IO;
using System.Drawing;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;
using System.Linq;
using System.Diagnostics;

namespace DodoAdminManager
{
    static class Verify
    {
        static void Assert(bool ok,string label)
        {
            if (!ok) throw new Exception(label);
            Console.WriteLine("PASS "+label);
        }
        static int Port()
        {
            var server=new TcpListener(IPAddress.Loopback,0);
            server.Start();
            try { return ((IPEndPoint)server.LocalEndpoint).Port; }
            finally { server.Stop(); }
        }
        static void Wait(Service s)
        {
            for (int i=0;i<200 && s.Busy && !s.Running;i++) { Thread.Sleep(150); s.Poll(); }
            Assert(s.Status==State.Listening,s.Name+" "+s.Status+" "+s.Detail);
        }
        static void Capture(Form f,string name)
        {
            Application.DoEvents();
            using (var bmp=new Bitmap(f.Width,f.Height))
            {
                f.DrawToBitmap(bmp,f.ClientRectangle.Size==f.Size ? f.ClientRectangle : new Rectangle(Point.Empty,f.Size));
                bmp.Save(Path.Combine(Settings.Home,name+".png"));
            }
        }
        [STAThread]
        static int Main()
        {
            try { Run(); return 0; }
            catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        }
        static void Run()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var root=Environment.CurrentDirectory;
            var project=Path.GetFullPath(Path.Combine(root,".."));
            var folder=Path.Combine(Settings.Home,Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            Directory.CreateDirectory(Settings.Config);
            string test=Path.Combine(folder,"test.json"),prod=Path.Combine(folder,"prod.json");
            bool missing=false;
            try { Settings.SelectFile(folder); } catch { missing=true; }
            Assert(missing,"missing profiles");
            var p=Settings.Read<Profile>(Path.Combine(root,"config","test.example.json"));
            p.Validate();
            Settings.Write(prod,p);
            Assert(Settings.SelectFile(folder)==prod,"prod only");
            File.WriteAllText(test,"{");
            bool invalid=false;
            try { Settings.Read<Profile>(Settings.SelectFile(folder)).Validate(); } catch { invalid=true; }
            Assert(invalid,"invalid test blocks prod");
            Settings.Write(test,p);
            Assert(Settings.SelectFile(folder)==test,"test priority");
            Settings.Read<Profile>(test).Validate();
            // 畫面測試不得自動啟動服務，後面另用隔離目錄手動測試。
            p.Backend.AutoStart=p.Frontend.AutoStart=false;
            Settings.Write(Path.Combine(Settings.Config,"test.json"),p);
            Desktop.SetLink(folder,true);
            Assert(Desktop.Linked(folder),"test shortcut");
            Desktop.SetLink(folder,false);
            Assert(!Desktop.Linked(folder),"unlink test shortcut");
            using (var signal=new EventWaitHandle(false,EventResetMode.AutoReset))
            using (var form=new Dashboard(signal,false))
            {
                form.Begin();
                Capture(form,"settings");
                form.Controls.OfType<Panel>().SelectMany(x=>x.Controls.OfType<Button>()).Single(b=>b.Text.StartsWith("返回")).PerformClick();
                Capture(form,"overview");
                form.Hide();
            }
            Console.WriteLine("PASS form");
            p.Backend.Directory=p.Frontend.Directory=folder;
            p.Backend.Executable=Path.Combine(project,p.Backend.Executable);
            p.Backend.Host=p.Frontend.Host="127.0.0.1";
            p.Backend.Port=Port();
            p.Frontend.Port=Port();
            p.Validate();
            Directory.CreateDirectory(Path.Combine(folder,"app"));
            File.WriteAllText(Path.Combine(folder,@"app\main.py"),"from fastapi import FastAPI\napp=FastAPI()\n");
            File.WriteAllText(Path.Combine(folder,"package.json"),"{\"scripts\":{\"dev\":\"vite\"}}");
            File.WriteAllText(Path.Combine(folder,"index.html"),"Dodo test");
            Environment.SetEnvironmentVariable("PATH",Path.Combine(project,@"node_modules\.bin")+";"+Environment.GetEnvironmentVariable("PATH"));
            using (var backend=new Service(true,p,folder))
            using (var frontend=new Service(false,p,folder))
            {
                var other=new TcpListener(IPAddress.Loopback,p.Backend.Port);
                other.Start();
                try
                {
                    backend.Start();
                    backend.Stop(false);
                    Assert(backend.Status==State.Conflict && other.Server.IsBound,"conflict untouched");
                }
                finally { other.Stop(); }
                backend.Poll();
                backend.Start();
                frontend.Start();
                Wait(backend);
                Wait(frontend);
                foreach (var svc in new[]{backend,frontend})
                {
                    var req=WebRequest.Create("http://127.0.0.1:"+svc.Config.Port+(svc==backend ? "/openapi.json" : "/"));
                    req.Timeout=5000;
                    req.Proxy=null;
                    using (var res=(HttpWebResponse)req.GetResponse()) Assert(res.StatusCode==HttpStatusCode.OK,svc.Name+" HTTP");
                    svc.Stop(true);
                    Wait(svc);
                    svc.Stop(false);
                }
                Thread.Sleep(600);
                Assert(Listeners.Owners(p.Backend.Port).Length+Listeners.Owners(p.Frontend.Port).Length==0,"both ports released");
            }
        }
    }
}
