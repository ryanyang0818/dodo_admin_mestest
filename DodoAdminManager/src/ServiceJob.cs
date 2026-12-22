using System;
using System.ComponentModel;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

namespace DodoAdminManager
{
    // 每次啟動獨立使用一個未命名的 Job。先暫停、加入 Job，再執行，
    // 讓 reloader、Bun 等衍生程序從建立時就由同一個 Job 管理。
    sealed class ServiceJob : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Startup
        {
            public int size;
            public IntPtr reserved, desktop, title;
            public int x,y,width,height,cols,rows,fill,flags;
            public short show, reservedSize;
            public IntPtr reservedPtr, stdin, stdout, stderr;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }

        [DllImport("kernel32.dll",SetLastError=true)]
        static extern IntPtr CreateJobObject(IntPtr attributes,string name);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool SetInformationJobObject(IntPtr job,int type,byte[] data,int size);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool QueryInformationJobObject(IntPtr job,int type,[Out]byte[] data,int size,IntPtr used);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool TerminateJobObject(IntPtr job,uint code);

        // 保留 Job 控制代碼，讓 Poll 能確認所有受管子程序都已退出。
        public void RequestStop()
        {
            if (Active && !TerminateJobObject(job,1)) throw new Win32Exception();
        }
        [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
        static extern bool CreateProcess(string exe,StringBuilder cmd,IntPtr proc,IntPtr thread,bool inherit,
            int flags,IntPtr environment,string cwd,ref Startup startup,out ProcessInfo result);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
        [DllImport("kernel32.dll",SetLastError=true)] static extern SafeProcessHandle OpenProcess(int rights,bool inherit,int pid);
        [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(SafeProcessHandle process,IntPtr job,out bool result);

        IntPtr job,rootProcess;
        AnonymousPipeServerStream input;

        public string ExitMessage()
        {
            uint code;
            return GetExitCodeProcess(rootProcess,out code)
                ? "程序已結束，退出碼 "+code : "程序已結束，無法取得退出碼";
        }
        public bool Contains(int pid)
        {
            using (var process=OpenProcess(0x1000,false,pid))
            {
                bool result;
                return !process.IsInvalid && IsProcessInJob(process,job,out result) && result;
            }
        }
        public bool Active
        {
            get
            {
                // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses
                byte[] data=new byte[48];
                if (!QueryInformationJobObject(job,1,data,data.Length,IntPtr.Zero)) throw new Win32Exception();
                return BitConverter.ToInt32(data,40)>0;
            }
        }

        public ServiceJob(string exe,string arguments,string cwd,Action<string> log,bool frontend)
        {
            job=CreateJobObject(IntPtr.Zero,null);
            if (job==IntPtr.Zero) throw new Win32Exception();
            AnonymousPipeServerStream output=null;
            try
            {
                // x64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION，LimitFlags = KILL_ON_JOB_CLOSE
                var limits=new byte[144];
                BitConverter.GetBytes(0x2000).CopyTo(limits,16);
                if (!SetInformationJobObject(job,9,limits,limits.Length)) throw new Win32Exception();
                output=new AnonymousPipeServerStream(PipeDirection.In,HandleInheritability.Inheritable);
                // Vite 監聽 stdin 的 end 事件。管理器持有寫入端，直到停止服務。
                input=new AnonymousPipeServerStream(PipeDirection.Out,HandleInheritability.Inheritable);
                var info=new Startup { size=Marshal.SizeOf(typeof(Startup)), flags=0x100,
                    stdin=input.ClientSafePipeHandle.DangerousGetHandle(),
                    stdout=output.ClientSafePipeHandle.DangerousGetHandle(), stderr=output.ClientSafePipeHandle.DangerousGetHandle() };
                var cmd=new StringBuilder("\""+exe+"\" "+arguments);
                ProcessInfo child;
                const int suspended=4, noWindow=0x08000000;
                if (!CreateProcess(exe,cmd,IntPtr.Zero,IntPtr.Zero,true,suspended|noWindow,IntPtr.Zero,cwd,ref info,out child))
                    throw new Win32Exception();
                rootProcess=child.process;
                try
                {
                    if (!AssignProcessToJobObject(job,child.process) || ResumeThread(child.thread)==UInt32.MaxValue)
                    {
                        var error=new Win32Exception();
                        TerminateProcess(child.process,1);
                        throw error;
                    }
                }
                finally { CloseHandle(child.thread); }
                input.DisposeLocalCopyOfClientHandle();
                output.DisposeLocalCopyOfClientHandle();
                if (frontend) log("前端啟動  PID "+child.pid+"  執行檔 "+exe+"  工作目錄 "+cwd);
                Task.Factory.StartNew(()=>ReadDiagnostics(output,log,frontend),TaskCreationOptions.LongRunning);
            }
            catch
            {
                Dispose();
                if (output!=null) output.Dispose();
                throw;
            }
        }

        // 不保存原始輸出，避免日誌含有 URL 查詢值、連線字串或資料庫密碼。
        static void ReadDiagnostics(Stream stream,Action<string> log,bool frontend)
        {
            try
            {
                using (var reader=new StreamReader(stream))
                {
                    var diagnostics=frontend ? new FrontendDiagnostics(log) : null;
                    string line;
                    while ((line=reader.ReadLine())!=null)
                    {
                        if (frontend) diagnostics.Accept(line);
                        if (line.Contains("Application startup complete")) log("FastAPI 應用程式啟動完成");
                        else if (line.Contains("UnicodeEncodeError:")) log("Python 輸出編碼錯誤");
                        else if (line.Contains("PermissionError:") || line.Contains("EACCES") || line.Contains("EPERM")) log("操作遭拒，請檢查檔案權限及端點防護紀錄");
                        else if (line.Contains("ENOENT") || line.Contains("FileNotFoundError:")) log("找不到檔案或命令");
                        else if (line.Contains("ModuleNotFoundError")) log("缺少 Python 模組，請檢查虛擬環境");
                        else if (line.Contains("EADDRINUSE") || line.Contains("10048")) log("連接埠已被占用");
                        else if (line.Contains("ImportError")) log("Python 匯入失敗");
                        else if (line.Contains("ValidationError")) log("應用程式設定驗證失敗");
                        else if (line.Contains("command not found")) log("找不到啟動指令，請檢查套件");
                    }
                }
            }
            catch (IOException) { }
        }

        public void Dispose()
        {
            if (job!=IntPtr.Zero) { CloseHandle(job); job=IntPtr.Zero; }
            if (rootProcess!=IntPtr.Zero) { CloseHandle(rootProcess); rootProcess=IntPtr.Zero; }
            if (input!=null) { input.Dispose(); input=null; }
        }
    }
}
