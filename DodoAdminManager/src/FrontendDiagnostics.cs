using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace DodoAdminManager
{
    // 只取 Node / Vite 可辨識的診斷欄位。不可直接寫入 stdout、命令列、環境變數或原始碼。
    public sealed class FrontendDiagnostics
    {
        static readonly Regex Ansi=new Regex(@"\x1B\[[0-?]*[ -/]*[@-~]");
        static readonly Regex Missing=new Regex(
            @"(?:Cannot find (?:module|package)|Failed to resolve import|Could not resolve|Cannot resolve (?:module|package))\s+['""]([^'""]+)['""](?:\s+(?:imported from|from)\s+(.+))?",
            RegexOptions.IgnoreCase);
        static readonly Regex Code=new Regex(@"\b(?:ERR_[A-Z0-9_]+|MODULE_NOT_FOUND|ENOENT|EPERM|EACCES|EADDRINUSE|ENOTDIR|EBUSY)\b");
        static readonly Regex Sensitive=new Regex(
            @"(?i)(?:password|passwd|pwd|token|secret|authorization|api[-_]?key|connectionstring|database_url)\s*[:=]|(?:bearer|basic)\s+|(?:https?|mssql|postgres(?:ql)?|mysql|redis|mongodb)://");
        readonly HashSet<string> seen=new HashSet<string>();
        readonly Action<string> log;
        int remainingFrames;

        public FrontendDiagnostics(Action<string> write) { log=write; }

        static string Location(string raw)
        {
            string value=raw.Trim().Trim('\'','"').Split('?','#')[0].Trim();
            if (value.Length==0 || value.Length>1024 || Sensitive.IsMatch(value) ||
                !Regex.IsMatch(value,@"^(?:(?:file:///)?[a-zA-Z]:[\\/]|node:|[.@\w/\\-])[\w@. /\\()~+%$:\[\]-]*$") ||
                (value.Contains("://") && !value.StartsWith("file:///")) || value.Contains(" --"))
                return "[已遮罩]";
            return value;
        }

        void Write(string message)
        {
            if (seen.Count<48 && seen.Add(message)) log(message);
        }

        public void Accept(string raw)
        {
            if (raw.Length>8192) return;
            string line=Ansi.Replace(raw,"").Trim();
            if (line.StartsWith("frontend dev: ")) line=line.Substring("frontend dev: ".Length).Trim();
            if (line.Length==0 || line.StartsWith("throw ")) return;

            var missing=Missing.Match(line);
            var code=Code.Match(line);
            if (code.Success) Write("錯誤碼  "+code.Value);
            if (missing.Success)
            {
                Write("找不到模組或套件  "+Location(missing.Groups[1].Value));
                if (missing.Groups[2].Success) Write("載入來源  "+Location(missing.Groups[2].Value));
                remainingFrames=12;
                return;
            }
            if (line.StartsWith("failed to load config from ",StringComparison.OrdinalIgnoreCase))
                Write("無法載入設定檔  "+Location(line.Substring("failed to load config from ".Length)));
            if (line.StartsWith("Require stack:")) remainingFrames=12;
            if (code.Success && !line.StartsWith("code:"))
            {
                remainingFrames=12;
                var path=Regex.Match(line,@"(?:open|stat|scandir|readlink|realpath|access|mkdir|unlink|lstat)\s+['""]([^'""]+)['""]");
                if (path.Success) Write("相關檔案  "+Location(path.Groups[1].Value));
            }
            if (remainingFrames>0 && (line.StartsWith("at ") || line.StartsWith("- ")))
            {
                remainingFrames--;
                var frame=Regex.Match(line,@"(?:file:///|[a-zA-Z]:[\\/]|node:internal/).+");
                if (frame.Success) Write("呼叫位置  "+Location(frame.Value.TrimEnd(')')));
            }
        }
    }
}
