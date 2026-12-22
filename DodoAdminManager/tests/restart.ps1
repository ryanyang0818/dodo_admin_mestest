# Exercise the production state machine without launching or terminating any processes.
$ErrorActionPreference = 'Stop'
$service = Get-Content (Join-Path $PSScriptRoot '..\src\Service.cs') -Raw -Encoding UTF8
$test = @'
namespace DodoAdminManager
{
    class Profile
    {
        public ServiceConfig Backend=new ServiceConfig(), Frontend=new ServiceConfig();
        public int TimeoutSeconds=30;
    }
    class ServiceConfig
    {
        public int Port=5173;
        public string Host="127.0.0.1", Arguments="run dev";
        public void Check(){}
        public string ProgramPath(){return "bun.exe";}
        public string WorkDir(){return ".";}
    }
    class ServiceJob
    {
        public static int launches;
        public static bool active;
        public ServiceJob(string exe,string args,string cwd,Action<string> log,bool frontend){ launches++; active=true; }
        public bool Contains(int id){return id==7272;}
        public bool Active {get{return active;}}
        public string ExitMessage(){return "exit";}
        public void RequestStop(){}
        public void Dispose(){}
    }
    static class Listeners
    {
        public static int pid;
        public static int[] Owners(int port){return pid==0 ? new int[0] : new[]{pid};}
        public static bool SameProject(int id,bool backend,ServiceConfig config){return false;}
    }
    public static class RestartTest
    {
        static DateTime time=DateTime.UtcNow;
        static void Expect(Service s,State state,int launches)
        {
            s.Poll();
            if (s.Status!=state || ServiceJob.launches!=launches)
                throw new Exception("expected "+state+"/"+launches+", got "+s.Status+"/"+ServiceJob.launches);
        }
        public static void Run(string folder)
        {
            using (var s=new Service(false,new Profile(),folder,()=>time))
            {
                s.Start();
                Listeners.pid=7272;
                Expect(s,State.Listening,1);
                s.Stop(true);
                Expect(s,State.Stopping,1);
                s.Stop(true);
                s.Start();
                time=time.AddSeconds(3);
                Listeners.pid=0;
                Expect(s,State.Stopping,1);
                ServiceJob.active=false;
                Listeners.pid=7272;
                Expect(s,State.Stopping,1);
                Listeners.pid=0;
                Expect(s,State.Cooling,1);
                s.Stop(true);
                s.Start();
                time=time.AddMilliseconds(1999);
                Expect(s,State.Cooling,1);
                time=time.AddMilliseconds(1);
                Expect(s,State.Starting,2);
                Listeners.pid=7272;
                Expect(s,State.Listening,2);
                s.Stop(true);
                time=time.AddSeconds(15);
                Expect(s,State.Failed,2);
                Listeners.pid=0;
                Expect(s,State.Failed,2);
                s.Start();
                s.AutoRestart=true;
                ServiceJob.active=false;
                Expect(s,State.Stopping,3);
                Expect(s,State.Cooling,3);
                time=time.AddSeconds(5);
                Expect(s,State.Starting,4);
                Listeners.pid=7272;
                Expect(s,State.Listening,4);
                s.Stop(true);
                ServiceJob.active=false;
                Listeners.pid=0;
                Expect(s,State.Cooling,4);
                Listeners.pid=999;
                Expect(s,State.Conflict,4);
                time=time.AddSeconds(5);
                Expect(s,State.Conflict,4);
                Listeners.pid=0;
                Expect(s,State.Idle,4);
                s.Start();
                s.Stop(false);
                ServiceJob.active=false;
                Expect(s,State.Idle,5);
            }
        }
    }
}
'@
Add-Type -TypeDefinition ($service + [Environment]::NewLine + $test)
[DodoAdminManager.RestartTest]::Run((Join-Path $PSScriptRoot 'out\restart'))
'PASS: delayed PID release, job exit, duplicate clicks, buffer, timeout, automatic retry, conflict and stop'
