using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace DodoAdminManager
{
    static class Listeners
    {
        [DllImport("iphlpapi.dll")]
        static extern int GetExtendedTcpTable(IntPtr table,ref int size,bool sort,int family,int type,int reserved);

        // TCP_TABLE_OWNER_PID_LISTENER，自 IPv4、IPv6 的監聽資料取得 PID。
        public static int[] Owners(int port)
        {
            var owners=new HashSet<int>();
            foreach (int family in new[]{2,23})
            {
                int size=0;
                int error=GetExtendedTcpTable(IntPtr.Zero,ref size,false,family,3,0);
                for (int attempt=0; error==122 && attempt<4; attempt++)
                {
                    IntPtr data=Marshal.AllocHGlobal(size);
                    try
                    {
                        error=GetExtendedTcpTable(data,ref size,false,family,3,0);
                        if (error!=0) continue;
                        int count=Marshal.ReadInt32(data), stride=family==2 ? 24 : 56;
                        for (int i=0;i<count;i++)
                        {
                            int row=4+i*stride, offset=row+(family==2 ? 8 : 20);
                            int local=Marshal.ReadByte(data,offset)*256+Marshal.ReadByte(data,offset+1);
                            if (local==port) owners.Add(Marshal.ReadInt32(data,row+stride-4));
                        }
                    }
                    finally { Marshal.FreeHGlobal(data); }
                }
                if (error!=0) throw new Win32Exception(error);
            }
            return owners.OrderBy(id=>id).ToArray();
        }

        // 外部服務只供標示用途，無論比對結果如何都不會取得停止權限。
        public static bool SameProject(int pid,bool backend,ServiceConfig config)
        {
            try
            {
                var seen=new HashSet<int>();
                string childTime=null;
                while (pid>0 && seen.Add(pid) && seen.Count<10)
                {
                    using (var proc=new ManagementObject("Win32_Process.Handle='"+pid+"'"))
                    {
                        proc.Get();
                        string created=(string)proc["CreationDate"];
                        if (childTime!=null && String.CompareOrdinal(created,childTime)>0) break;
                        childTime=created;
                        string exe=(string)proc["ExecutablePath"] ?? "";
                        string command=((string)proc["CommandLine"] ?? "").Replace('/','\\');
                        if (backend && String.Equals(exe,config.ProgramPath(),StringComparison.OrdinalIgnoreCase)
                            && Regex.IsMatch(command,@"\bfastapi\s+(dev|run)\s+.*app\\main\.py\b",RegexOptions.IgnoreCase)) return true;
                        if (!backend && Regex.IsMatch(exe,@"\\(node|bun)\.exe$",RegexOptions.IgnoreCase)
                            && command.IndexOf(Settings.Root+@"\",StringComparison.OrdinalIgnoreCase)>=0
                            && command.IndexOf(@"\vite\",StringComparison.OrdinalIgnoreCase)>=0) return true;
                        pid=Convert.ToInt32(proc["ParentProcessId"]);
                    }
                }
            }
            catch (Exception) { return false; }
            return false;
        }
    }
}
