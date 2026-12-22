using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Runtime.Serialization.Json;

namespace DodoAdminManager
{
    public class ServiceConfig
    {
        public string Directory { get; set; }
        public string Executable { get; set; }
        public string Arguments { get; set; }
        public string Host { get; set; }
        public int Port { get; set; }
        public bool AutoStart { get; set; }

        public string WorkDir() { return Path.GetFullPath(Path.Combine(Settings.Root, Directory)); }
        public string ProgramPath()
        {
            if (!Executable.Equals("bun.exe", StringComparison.OrdinalIgnoreCase))
                return Path.GetFullPath(Path.Combine(Settings.Root, Executable));
            foreach (string folder in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
            {
                string path = folder.Trim('"', ' ');
                if (Path.IsPathRooted(path) && File.Exists(Path.Combine(path, Executable)))
                    return Path.Combine(path, Executable);
            }
            throw new FileNotFoundException("PATH 找不到 bun.exe，請填入完整路徑。");
        }

        public void Validate()
        {
            IPAddress ip;
            if (!IPAddress.TryParse(Host, out ip) || ip.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork || ip.ToString()!=Host)
                throw new Exception("Host 請輸入 IPv4 位址。");
            if (Port < 1 || Port > 65535) throw new Exception("連接埠須介於 1 到 65535。");
            if (String.IsNullOrWhiteSpace(Directory) || String.IsNullOrWhiteSpace(Executable) ||
                !Executable.EndsWith(".exe",StringComparison.OrdinalIgnoreCase) || String.IsNullOrWhiteSpace(Arguments))
                throw new Exception("請提供工作目錄、執行檔 (.exe) 及啟動參數。");
            if (Regex.IsMatch(Arguments, @"[\r\n\x00]|(?:^|\s)--(?:host|port|strictPort)\b") || Arguments.Count(c=>c=='"')%2!=0)
                throw new Exception("請檢查引號，Host、Port 與 strictPort 由管理器加入。");
        }

        public void Check()
        {
            Validate();
            if (!System.IO.Directory.Exists(WorkDir())) throw new Exception("找不到目錄 " + WorkDir());
            if (!File.Exists(ProgramPath())) throw new Exception("找不到 " + ProgramPath());
            if (Arguments == @"-m fastapi dev app\main.py" && !File.Exists(Path.Combine(WorkDir(),@"app\main.py")))
                throw new Exception(@"找不到 app\main.py");
            if (Arguments == "run dev" && !File.Exists(Path.Combine(WorkDir(),"package.json")))
                throw new Exception("找不到 package.json");
        }
    }

    public class Profile
    {
        public ServiceConfig Backend { get; set; }
        public ServiceConfig Frontend { get; set; }
        public int TimeoutSeconds { get; set; }
        public void Validate()
        {
            if (Backend==null || Frontend==null) throw new Exception("缺少 Backend 或 Frontend。");
            Backend.Validate();
            Frontend.Validate();
            if (Backend.Port==Frontend.Port) throw new Exception("前後端連接埠不能相同。");
            if (TimeoutSeconds<1 || TimeoutSeconds>600) throw new Exception("逾時須介於 1 到 600 秒。");
        }
    }

    public class Preferences
    {
        public string ConfirmedProfile { get; set; }
        public int DelaySeconds { get; set; }
        public bool StartHidden { get; set; }
        public bool CloseToTray { get; set; }
        public bool AutoRestart { get; set; }
        public Preferences() { StartHidden=true; CloseToTray=true; DelaySeconds=10; }
    }

    static class Settings
    {
        public static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
        public static readonly string Root = Path.GetFullPath(Path.Combine(Home,".."));
        public static readonly string Config = Path.Combine(Home,"config");
        public static readonly string Manager = Path.Combine(Config,"manager.json");

        // 僅在確定檔案不存在時往下找，權限或 IO 錯誤須中止。
        public static bool Exists(string path)
        {
            try { File.GetAttributes(path); return true; }
            catch (FileNotFoundException) { return false; }
        }
        public static string SelectFile(string folder)
        {
            foreach (string file in new[]{"test.json","prod.json"})
            {
                string path = Path.Combine(folder,file);
                if (Exists(path)) return path;
            }
            throw new Exception("config 中找不到 test.json 或 prod.json，已取消啟動。");
        }
        public static T Read<T>(string file) where T:class
        {
            try
            {
                using (var stream=File.OpenRead(file))
                using (var reader=new StreamReader(stream,new UTF8Encoding(false,true)))
                using (var bytes=new MemoryStream(Encoding.UTF8.GetBytes(reader.ReadToEnd())))
                {
                    var data = new DataContractJsonSerializer(typeof(T)).ReadObject(bytes) as T;
                    if (data!=null) return data;
                }
            }
            catch (Exception) { }
            throw new Exception("無法讀取 " + file + "，請檢查 JSON 格式及檔案權限。");
        }

        public static void Write(string file, object value)
        {
            string tmp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
            using (var stream=File.Create(tmp))
            using (var writer=JsonReaderWriterFactory.CreateJsonWriter(stream, Encoding.UTF8, false, true, "  "))
                new DataContractJsonSerializer(value.GetType()).WriteObject(writer,value);
            if (Exists(file)) File.Replace(tmp,file,file+".bak");
            else File.Move(tmp,file);
        }
    }
}
