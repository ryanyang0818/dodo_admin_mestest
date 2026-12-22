$ErrorActionPreference='Stop'
$source=Get-Content (Join-Path $PSScriptRoot '..\src\Settings.cs') -Raw -Encoding UTF8
Add-Type -TypeDefinition ($source + @'
namespace DodoAdminManager
{
    public static class ProfileTests
    {
        public static void Run(string config,string folder)
        {
            var test=Path.Combine(config,"test.json");
            if (!File.Exists(test)) test=Path.Combine(config,"test.example.json");
            var prod=Path.Combine(config,"prod.json");
            foreach (string scenario in new[]{"none","test","prod","both","invalid"})
            {
                var dir=Path.Combine(folder,scenario,"DodoAdminManager","config");
                Directory.CreateDirectory(dir);
                File.Copy(Path.Combine(config,"test.example.json"),Path.Combine(dir,"test.example.json"));
                if (scenario=="both" || scenario=="test") File.Copy(test,Path.Combine(dir,"test.json"));
                if (scenario!="none" && scenario!="test") File.Copy(prod,Path.Combine(dir,"prod.json"));
                if (scenario=="invalid") File.WriteAllText(Path.Combine(dir,"test.json"),"{");
                string expected=scenario=="prod" ? "prod.json" : "test.json";
                Settings.Write(Path.Combine(dir,"manager.json"),new Preferences{ConfirmedProfile=expected=="prod.json" ? "test.json":"prod.json"});
                string selected=null;
                try
                {
                    selected=Path.GetFileName(Settings.SelectFile(dir));
                    var p=Settings.Read<Profile>(Path.Combine(dir,selected));
                    p.Validate();
                    Console.WriteLine("{0}: {1} backend={2} frontend={3}",scenario,selected,p.Backend.Port,p.Frontend.Port);
                }
                catch
                {
                    if ((scenario=="none" && selected==null) || (scenario=="invalid" && selected=="test.json"))
                    { Console.WriteLine(scenario+": blocked"); continue; }
                    throw;
                }
                if (scenario=="none" || scenario=="invalid" || selected!=expected) throw new Exception(scenario);
            }
        }
    }
}
'@)
[DodoAdminManager.ProfileTests]::Run((Resolve-Path (Join-Path $PSScriptRoot '..\config')).Path,(Join-Path $PSScriptRoot ('out\profiles-'+[guid]::NewGuid())))
