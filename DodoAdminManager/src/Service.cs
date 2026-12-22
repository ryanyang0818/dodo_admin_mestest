using System;
using System.IO;
using System.Linq;
using System.Text;

namespace DodoAdminManager
{
    enum State { Idle, Pending, Starting, Listening, Stopping, Cooling, External, Conflict, Failed }

    sealed class Service : IDisposable
    {
        public readonly ServiceConfig Config;
        public readonly string Name, LogFile;
        readonly bool backend;
        readonly int timeout;
        readonly object logLock=new object();
        ServiceJob job;
        DateTime deadline;
        DateTime? due;
        int restartDelay;
        readonly Func<DateTime> now;
        int retries;
        string externalIds;
        bool sameProject;
        public bool AutoRestart;
        public State Status { get; private set; }
        public string Detail { get; private set; }
        public bool Busy { get { return job!=null || due.HasValue; } }
        public bool Transitioning { get { return Status==State.Stopping || Status==State.Cooling || Status==State.Starting; } }
        public bool Running { get { return Status==State.Listening || Status==State.External; } }
        public bool Blocked { get { return Status==State.External || Status==State.Conflict; } }

        public Service(bool isBackend,Profile profile,string folder,Func<DateTime> clock=null)
        {
            now=clock ?? (()=>DateTime.UtcNow);
            backend=isBackend;
            Name=backend ? "Backend" : "Frontend";
            Config=backend ? profile.Backend : profile.Frontend;
            timeout=profile.TimeoutSeconds;
            LogFile=Path.Combine(folder,Name+".log");
            Detail="未啟動";
        }
        void Log(string text)
        {
            lock (logLock)
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(LogFile));
                    File.AppendAllText(LogFile,DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+"  "+text+Environment.NewLine,Encoding.UTF8);
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        void Show(State state,string detail)
        {
            if (Status!=state) Log(detail);
            Status=state;
            Detail=detail;
        }
        public void Schedule(int seconds)
        {
            if (Busy || Blocked) return;
            due=now().AddSeconds(seconds);
            Show(State.Pending,"等待啟動");
        }
        public void Start()
        {
            if (Transitioning || Blocked) return;
            due=null;
            retries=0;
            if (job==null) Launch();
        }
        void Launch()
        {
            try
            {
                Config.Check();
                int[] owners=Listeners.Owners(Config.Port);
                if (owners.Length!=0) { External(owners); return; }
                string args=Config.Arguments+" --host "+Config.Host+" --port "+Config.Port+(backend ? "" : " --strictPort");
                string exe=Config.ProgramPath();
                // 背景輸出重導至管線時，Windows 預設 CP950 無法表示部分 FastAPI CLI 字元。
                if (backend && Path.GetFileName(exe).Equals("python.exe",StringComparison.OrdinalIgnoreCase))
                    args="-X utf8 "+args;
                job=new ServiceJob(exe,args,Config.WorkDir(),Log,!backend);
                deadline=now().AddSeconds(timeout);
                Show(State.Starting,"啟動中");
            }
            catch (Exception e) { Show(State.Failed,e.Message); }
        }
        void External(int[] owners)
        {
            due=null;
            string ids=String.Join(", ",owners);
            if (externalIds!=ids)
            {
                sameProject=owners.All(id=>Listeners.SameProject(id,backend,Config));
                externalIds=ids;
            }
            Show(sameProject ? State.External : State.Conflict,
                (sameProject ? "外部啟動，僅監看" : "連接埠占用")+"  PID "+ids);
        }
        public void Poll()
        {
            try
            {
                var owners=Listeners.Owners(Config.Port);
                // 先處理停止流程，舊監聽者尚未消失時不得進入 External 清除排程。
                if (Status==State.Stopping)
                {
                    if (job.Active || owners.Length!=0)
                    {
                        if (now()>=deadline)
                        {
                            Dispose();
                            Show(State.Failed,"停止逾時（15 秒）"+(owners.Length==0 ? "" : "，仍監聽 PID "+String.Join(", ",owners)));
                        }
                        return;
                    }
                    Dispose();
                    if (restartDelay==0) Show(State.Idle,"已停止");
                    else
                    {
                        due=now().AddSeconds(restartDelay);
                        Show(State.Cooling,"連接埠已釋放，"+restartDelay+" 秒後重啟");
                    }
                    return;
                }
                if (Status==State.Cooling)
                {
                    if (owners.Length!=0) { External(owners); return; }
                    int left=(int)Math.Ceiling((due.Value-now()).TotalSeconds);
                    if (left>0) Detail="連接埠已釋放，"+left+" 秒後重啟";
                    else { due=null; Launch(); }
                    return;
                }
                if (job!=null)
                {
                    if (!job.Active) { Failure(job.ExitMessage()+"，請查看日誌"); return; }
                    if (owners.Length>0 && owners.All(job.Contains))
                    {
                        Show(State.Listening,"監聽中  PID "+String.Join(", ",owners));
                        return;
                    }
                    if (Status!=State.Starting)
                    {
                        deadline=now().AddSeconds(timeout);
                        Show(State.Starting,"等待監聽");
                    }
                    if (now()>=deadline) Failure("等待監聽逾時");
                    return;
                }
                if (owners.Length>0) { External(owners); return; }
                externalIds=null;
                if (due.HasValue)
                {
                    int seconds=(int)Math.Ceiling((due.Value-now()).TotalSeconds);
                    if (seconds<=0) { due=null; Launch(); }
                    else Show(State.Pending,seconds+" 秒後啟動");
                }
                else if (Status!=State.Failed) Show(State.Idle,"未啟動");
            }
            catch (Exception e)
            {
                if (Status==State.Stopping) Dispose();
                due=null;
                Show(State.Failed,"狀態查詢失敗 · "+e.Message);
            }
        }
        void Failure(string message)
        {
            Show(State.Failed,message);
            if (AutoRestart && retries<3) BeginStop(5*(++retries));
            else Dispose();
        }
        void BeginStop(int delay)
        {
            restartDelay=delay;
            deadline=now().AddSeconds(15);
            Show(State.Stopping,"停止中，等待程序結束及連接埠釋放");
            try { job.RequestStop(); }
            catch (Exception e) { Dispose(); Show(State.Failed,"停止失敗 · "+e.Message); }
        }
        public void Stop(bool restart)
        {
            if (!Busy || Status==State.Stopping || (restart && Transitioning)) return;
            retries=0;
            if (job!=null) { BeginStop(restart ? 2 : 0); return; }
            due=null;
            Show(State.Idle,"已停止");
            if (restart) Schedule(2);
        }
        public void Dispose()
        {
            due=null;
            if (job!=null) { job.Dispose(); job=null; }
        }
    }
}
