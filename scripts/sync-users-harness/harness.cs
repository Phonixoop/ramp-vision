using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Newtonsoft.Json.Linq;

// Ground-truth harness for the /dashboard/sync-users parity check.
// Loads the real FileScarpper assembly and invokes FormAddUsers.MergeHrsAndContractUsers
// via reflection, then writes a JSON report. Build/run instructions are in the
// shell command that compiles it (see the task report).
internal static class Harness
{
    private static int Main(string[] args)
    {
        int year = args.Length > 0 ? int.Parse(args[0]) : 1405;
        int month = args.Length > 1 ? int.Parse(args[1]) : 9;
        string outputPath = args.Length > 2 ? args[2] : "sync-ground-truth.json";

        string bin = AppDomain.CurrentDomain.BaseDirectory;
        string exePath = Path.Combine(bin, "FileScarpper.exe");
        if (!File.Exists(exePath))
        {
            Console.Error.WriteLine("FileScarpper.exe not found next to harness: " + bin);
            return 2;
        }

        JObject settings = JObject.Parse(File.ReadAllText(Path.Combine(bin, "settings.json")));
        string hrsConn = (string)settings["HrsPersonnelDatabaseConnectionString"];
        string contractConn = (string)settings["PerformanceContractDatabaseConnectionString"];

        Assembly asm = Assembly.LoadFrom(exePath);

        Type hrsType = asm.GetType("RasaExcelExtractor.Services.HrsPersonnelDbReader", true);
        MethodInfo hrsLoad = hrsType.GetMethod("LoadUsers", BindingFlags.Public | BindingFlags.Static);
        object hrsUsers = hrsLoad.Invoke(null, new object[] { hrsConn, "580", "1", "6%", year, month, true });

        Type contractType = asm.GetType("RasaExcelExtractor.Services.ContractPersonnelDbReader", true);
        MethodInfo contractLoad = contractType.GetMethod("LoadUsers", BindingFlags.Public | BindingFlags.Static);
        object contractUsers = contractLoad.Invoke(null, new object[] { contractConn, null });

        // Namespace typo is in the desktop app ("Froms"), not here.
        Type formType = asm.GetType("RasaExcelExtractor.Froms.FormAddUsers", true);
        MethodInfo merge = formType.GetMethod("MergeHrsAndContractUsers", BindingFlags.NonPublic | BindingFlags.Static);
        object mergeResult = merge.Invoke(null, new object[] { hrsUsers, contractUsers });

        Func<object, string, object> prop = (obj, name) =>
            obj.GetType().GetProperty(name, BindingFlags.Public | BindingFlags.Instance).GetValue(obj);

        int hrsCount = (int)prop(mergeResult, "HrsCount");
        int contractAdded = (int)prop(mergeResult, "ContractAdded");
        int contractSkipped = (int)prop(mergeResult, "ContractSkipped");
        IEnumerable combined = (IEnumerable)prop(mergeResult, "Combined");
        List<object> rows = combined.Cast<object>().ToList();

        var roles = new Dictionary<string, int>(StringComparer.Ordinal);
        var provinces = new Dictionary<string, int>(StringComparer.Ordinal);
        var projects = new Dictionary<string, int>(StringComparer.Ordinal);
        var sources = new Dictionary<string, int>(StringComparer.Ordinal);
        var uploads = new HashSet<string>(StringComparer.Ordinal);
        int overMinutes = 0, chargedMinutes = 0;
        var rowDump = new List<object>();

        foreach (object row in rows)
        {
            string source = Convert.ToString(prop(row, "SourceDb")) ?? "";
            string role = Convert.ToString(prop(row, "Role")) ?? "";
            string province = Convert.ToString(prop(row, "CityName")) ?? "";
            string project = Convert.ToString(prop(row, "ProjectType")) ?? "";
            string national = Convert.ToString(prop(row, "NationalCode")) ?? "";
            string upload = Convert.ToString(prop(row, "ContractUploadDate")) ?? "";
            string overtime = Convert.ToString(prop(row, "OverTimeHour")) ?? "00:00";
            string charged = Convert.ToString(prop(row, "ChargedPresence")) ?? "00:00";
            string total = Convert.ToString(prop(row, "TotalPresence")) ?? "00:00";

            Bump(roles, source + "|" + role);
            Bump(provinces, province);
            Bump(projects, project);
            Bump(sources, source);
            if (!string.IsNullOrEmpty(upload)) uploads.Add(upload);

            if (source == "HRS")
            {
                overMinutes += ClockToMinutes(overtime);
                chargedMinutes += ClockToMinutes(charged);
            }

            if (rows.Count <= 5000)
            {
                rowDump.Add(new
                {
                    source,
                    national_code = national,
                    role,
                    province,
                    project,
                    upload_date = upload,
                    overtime,
                    charged,
                    total,
                });
            }
        }

        var result = new
        {
            year,
            month,
            hrsCount,
            contractAdded,
            contractSkipped,
            total = rows.Count,
            sources,
            overMinutes,
            chargedMinutes,
            totalMinutes = overMinutes + chargedMinutes,
            distinctUploads = uploads.OrderBy(x => x, StringComparer.Ordinal).ToList(),
            provinces = provinces.OrderByDescending(kv => kv.Value).ToDictionary(kv => kv.Key, kv => kv.Value),
            projects = projects.OrderByDescending(kv => kv.Value).ToDictionary(kv => kv.Key, kv => kv.Value),
            roles = roles.OrderByDescending(kv => kv.Value).ToDictionary(kv => kv.Key, kv => kv.Value),
            rows = rowDump,
        };

        File.WriteAllText(outputPath, Newtonsoft.Json.JsonConvert.SerializeObject(result, Newtonsoft.Json.Formatting.Indented));
        Console.WriteLine("Wrote " + outputPath);
        Console.WriteLine("HRS=" + hrsCount + " ContractAdded=" + contractAdded + " Skipped=" + contractSkipped + " Total=" + rows.Count);
        Console.WriteLine("OverMinutes=" + overMinutes + " ChargedMinutes=" + chargedMinutes);
        return 0;
    }

    private static void Bump(Dictionary<string, int> map, string key)
    {
        if (key == null) key = "";
        int current;
        map.TryGetValue(key, out current);
        map[key] = current + 1;
    }

    private static int ClockToMinutes(string clock)
    {
        if (string.IsNullOrWhiteSpace(clock)) return 0;
        string[] parts = clock.Trim().Split(':');
        int h, m;
        if (parts.Length < 2 || !int.TryParse(parts[0], out h) || !int.TryParse(parts[1], out m))
        {
            return 0;
        }
        return h * 60 + m;
    }
}
