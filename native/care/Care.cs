// DropWaveCare.exe: what holds this PC's memory and who started it, for DropWave's PC Care (electron/care.cjs).
//   watch                    one JSON line every 3 s until stdin closes: memory, and every app with its helpers
//   startup | services | bin one JSON line: what starts with Windows, services of other companies, the recycle bin
//   close <pid:created>...   close these programs: windows get their X pressed, programs without one are ended
//   gentle 0|1 <pid:created>...   Windows' efficiency mode
//   trim                     hand memory that idle programs hold back to Windows
//   set <kind> <0|1> <name>  one start-up entry on or off, the way Task Manager does it (Run, Folder, Store: this user)
//   emptybin
//   elevate <admin command>  asks Windows for permission, then runs one of these and gives back its exit code:
//     service <name> manual|auto|delayed, search, set <MRun|MRun32|MFolder> <0|1> <name>
// It never touches Windows' own programs, antivirus or drivers, and the elevated side checks that again itself.
// Built by Windows' own C# compiler (C# 5): scripts/build-care.cjs.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

static class Program
{
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int need);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, IntPtr buf, int len, out int need);
    [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [StructLayout(LayoutKind.Sequential)] struct PERF { public int cb; public UIntPtr commit, limit, peak, total, avail, cache, kernel, paged, nonpaged, page; public int handles, procs, threads; }
    [DllImport("psapi.dll")] static extern bool GetPerformanceInfo(out PERF p, int cb);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long create, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
    [DllImport("kernel32.dll")] static extern bool SetPriorityClass(IntPtr h, uint cls);
    [StructLayout(LayoutKind.Sequential)] struct THROTTLE { public uint version, control, state; }
    [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr h, int cls, ref THROTTLE t, int size);
    [DllImport("psapi.dll")] static extern bool EmptyWorkingSet(IntPtr h);
    delegate bool EnumWin(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWin f, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
    [StructLayout(LayoutKind.Sequential, Pack = 8)] struct BIN { public int cb; public long size, items; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBin(string root, ref BIN b);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBin(IntPtr h, string root, uint flags);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenSCManager(string m, string d, uint a);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenService(IntPtr m, string n, uint a);
    [DllImport("advapi32.dll")] static extern bool CloseServiceHandle(IntPtr h);
    [DllImport("advapi32.dll")] static extern bool QueryServiceStatusEx(IntPtr s, int level, IntPtr buf, int size, out int need);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ChangeServiceConfig(IntPtr s, uint type, uint start, uint err, string path, string group, IntPtr tag, string deps, string user, string pw, string name);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool ChangeServiceConfig2(IntPtr s, int level, ref int info);

    class Proc { public int pid, parent; public uint session; public string name; public long create, cpu, ram, priv; public int handles; public string path = "", label, service = ""; public bool window; public Proc up; public string id { get { return pid + ":" + create; } } }

    static readonly string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows).ToLowerInvariant() + "\\";
    static readonly int me = Process.GetCurrentProcess().Id, mySession = Process.GetCurrentProcess().SessionId;
    // Where an app's family ends: Windows' own starters.
    static readonly HashSet<string> starters = new HashSet<string>("explorer.exe,services.exe,sihost.exe,svchost.exe,winlogon.exe,userinit.exe,wininit.exe,csrss.exe,smss.exe,system,taskhostw.exe,runtimebroker.exe,lsass.exe".Split(','));
    // Programs that only run somebody else's work: the work is what a person knows, not "node".
    static readonly HashSet<string> runners = new HashSet<string>("node.exe,bun.exe,deno.exe,python.exe,pythonw.exe,py.exe,java.exe,javaw.exe,ruby.exe,php.exe,cmd.exe,conhost.exe,openconsole.exe,bash.exe,sh.exe,powershell.exe,pwsh.exe,uv.exe,uvx.exe,npx.exe,wscript.exe,cscript.exe".Split(','));
    static readonly Regex guarded = new Regex(@"quick ?heal|seqrite|defender|antivirus|anti-?malware|norton|symantec|mcafee|kaspersky|avast|\bavg\b|bitdefender|\beset\b|malwarebytes|sophos|trend micro|crowdstrike|sentinel|webroot|f-secure|panda sec|k7 |k7comp|total security|windows security|securityhealth|bitlocker|credential", RegexOptions.IgnoreCase);
    static readonly Regex drivers = new Regex(@"realtek|nvidia|advanced micro|\bamd\b|intel\b|synaptics|elan micro|thunderbolt|\btbt|qualcomm|mediatek|broadcom|dolby|dts,? inc|conexant|goodix|wacom|logitech|driverstore", RegexOptions.IgnoreCase);

    static string J(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32 || (c >= 0xD800 && c <= 0xDFFF)) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
        return b.Append('"').ToString();
    }
    static string N(double v) { return (double.IsNaN(v) || double.IsInfinity(v) ? 0 : v).ToString("0.#", CultureInfo.InvariantCulture); }
    static void Say(string s) { Console.Out.WriteLine(s); Console.Out.Flush(); }

    // ---- programs ----
    static readonly Dictionary<string, string[]> known = new Dictionary<string, string[]>(); // pid:created -> path, what it runs
    static readonly Dictionary<string, string> titles = new Dictionary<string, string>();

    static List<Proc> Processes()
    {
        var list = new List<Proc>(); int size = 1 << 20, need; IntPtr buf = Marshal.AllocHGlobal(size);
        try
        {
            while (NtQuerySystemInformation(5, buf, size, out need) != 0)
            {
                if (size > 64 << 20) return list;
                Marshal.FreeHGlobal(buf); buf = IntPtr.Zero; size = Math.Max(size * 2, need + 65536); buf = Marshal.AllocHGlobal(size);
            }
            for (IntPtr p = buf; ; )
            {
                int next = Marshal.ReadInt32(p, 0), len = (ushort)Marshal.ReadInt16(p, 56); IntPtr str = Marshal.ReadIntPtr(p, 64);
                list.Add(new Proc
                {
                    pid = (int)Marshal.ReadInt64(p, 80), parent = (int)Marshal.ReadInt64(p, 88), session = (uint)Marshal.ReadInt32(p, 100), create = Marshal.ReadInt64(p, 32),
                    name = len > 0 && str != IntPtr.Zero ? Marshal.PtrToStringUni(str, len / 2) : "", cpu = Marshal.ReadInt64(p, 40) + Marshal.ReadInt64(p, 48),
                    ram = Marshal.ReadInt64(p, 8), priv = Marshal.ReadInt64(p, 200), handles = Marshal.ReadInt32(p, 96)
                });
                if (next == 0) break;
                p = IntPtr.Add(p, next);
            }
        }
        finally { if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf); }
        list.RemoveAll(p => p.pid == 0);
        return list;
    }

    // The full command line can hold passwords, so it never leaves this function: only a program's name does.
    static string Work(string line)
    {
        string s = (line ?? "").Replace("^", "").Replace("\"", " ").Replace('/', '\\'); Match m;
        m = Regex.Match(s, @"npx(?:-cli\.js|\.cmd|\.exe)?\s+(?:-{1,2}[\w-]+\s+|\\y\s+)*(@?[\w.-]+(?:\\[\w.-]+)?)", RegexOptions.IgnoreCase);
        if (!m.Success) { var all = Regex.Matches(s, @"node_modules\\(?:\.bin\\+\.\.\\+)?(@[\w.-]+\\[\w.-]+|[\w-][\w.-]*)", RegexOptions.IgnoreCase); if (all.Count > 0) m = all[all.Count - 1]; }
        if (!m.Success) m = Regex.Match(s, @"plugins\\cache\\[^\\]+\\([\w.-]+)", RegexOptions.IgnoreCase);
        if (!m.Success) m = Regex.Match(s, @"-m\s+([A-Za-z_][\w.]*)");
        if (!m.Success) m = Regex.Match(s, @"([^\\\s:*?<>|]+)\.(?:js|cjs|mjs|ts|py|pyw|jar|cmd|bat|ps1|rb|php|vbs|sh)(?=\s|$)", RegexOptions.IgnoreCase);
        if (!m.Success) m = Regex.Match(s, @"Scripts\\([\w.-]+)\.exe\s*$", RegexOptions.IgnoreCase);
        if (!m.Success) return "";
        string v = m.Groups[1].Value.Replace('\\', '/').TrimStart('@');
        if (v.StartsWith("snapshot-")) return "";
        return v.Length > 48 ? v.Substring(0, 48) : v;
    }
    static void Look(Proc p)
    {
        string[] v;
        if (!known.TryGetValue(p.id, out v))
        {
            v = new[] { "", "" }; IntPtr h = OpenProcess(0x1000, false, p.pid);
            if (h != IntPtr.Zero)
            {
                var b = new StringBuilder(2048); int n = b.Capacity; if (QueryFullProcessImageName(h, 0, b, ref n)) v[0] = b.ToString();
                if (runners.Contains(p.name.ToLowerInvariant()))
                {
                    int need; NtQueryInformationProcess(h, 60, IntPtr.Zero, 0, out need);
                    if (need > 16 && need < 1 << 20) { IntPtr c = Marshal.AllocHGlobal(need); try { if (NtQueryInformationProcess(h, 60, c, need, out need) == 0) { int l = (ushort)Marshal.ReadInt16(c); if (l > 0) v[1] = Work(Marshal.PtrToStringUni(Marshal.ReadIntPtr(c, 8), l / 2)); } } finally { Marshal.FreeHGlobal(c); } }
                }
                CloseHandle(h);
            }
            if (known.Count > 6000) known.Clear();
            known[p.id] = v;
        }
        p.path = v[0]; p.label = v[1]; string[] s;
        if (p.path.Length == 0 && p.session != mySession && serving.TryGetValue(p.pid, out s)) { p.path = s[0]; p.service = s[1]; }
    }
    // Windows doesn't say where another account's program is, but the list of services does.
    static readonly Dictionary<int, string[]> serving = new Dictionary<int, string[]>(); static DateTime servingAt;
    static void Serving()
    {
        if ((DateTime.UtcNow - servingAt).TotalSeconds < 60) return;
        servingAt = DateTime.UtcNow; serving.Clear(); IntPtr scm = OpenSCManager(null, null, 1);
        foreach (var s in ServiceController.GetServices()) using (s) try { if (s.Status != ServiceControllerStatus.Running) continue; string path = ImageOf(s.ServiceName); if (path.Length == 0 || path.ToLowerInvariant().StartsWith(windows)) continue; int pid = PidOf(scm, s.ServiceName); if (pid > 0) serving[pid] = new[] { path, s.DisplayName }; } catch { }
        CloseServiceHandle(scm);
    }
    /** Process objects in the kernel. Less the running programs, these are closed ones that something still holds open, so Windows can't free what is left of them. */
    static long Objects()
    {
        int need, size = 1 << 20; IntPtr b = Marshal.AllocHGlobal(size);
        try
        {
            while (NtQuerySystemInformation(22, b, size, out need) != 0) { if (size > 16 << 20) return 0; Marshal.FreeHGlobal(b); b = IntPtr.Zero; size *= 2; b = Marshal.AllocHGlobal(size); }
            for (int i = 0, n = Marshal.ReadInt32(b); i < n; i++) { IntPtr p = IntPtr.Add(b, 8 + i * 40); if (Marshal.ReadInt32(p) == 0x636F7250 /* "Proc" */) return (long)(uint)Marshal.ReadInt32(p, 24) - (uint)Marshal.ReadInt32(p, 28); }
        }
        finally { if (b != IntPtr.Zero) Marshal.FreeHGlobal(b); }
        return 0;
    }
    [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
    static string Title(string path, string exe)
    {
        string v; if (path.Length == 0) return Path.GetFileNameWithoutExtension(exe);
        if (titles.TryGetValue(path, out v)) return v;
        v = ""; try { v = (FileVersionInfo.GetVersionInfo(path).FileDescription ?? "").Trim(); } catch { }
        if (v.Length == 0 || v.Length > 60) v = Path.GetFileNameWithoutExtension(exe);
        v = Regex.Replace(v, @"(?<=\w{3})\.(dll|exe|Root|Runner|Launcher)$", "", RegexOptions.IgnoreCase); // "WhatsApp.Root", "PowerToys.Runner"
        return titles[path] = v;
    }
    static bool RealWindow(IntPtr h) { int cloak; return IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero && GetWindowTextLength(h) > 0 && !(DwmGetWindowAttribute(h, 14, out cloak, 4) == 0 && cloak != 0); }

    static List<Proc> Family()
    {
        var list = Processes(); var by = new Dictionary<int, Proc>(); foreach (var p in list) by[p.pid] = p;
        var wins = new HashSet<int>(); EnumWindows((h, _) => { if (RealWindow(h)) { int pid; GetWindowThreadProcessId(h, out pid); wins.Add(pid); } return true; }, IntPtr.Zero);
        Serving(); foreach (var p in list) { Look(p); p.window = wins.Contains(p.pid); Proc up; if (by.TryGetValue(p.parent, out up) && up.create <= p.create && up.pid != p.pid) p.up = up; } // (a later starter only reuses the number)
        return list;
    }
    static bool Runner(Proc p) { return runners.Contains(p.name.ToLowerInvariant()); }
    static bool Windowsy(Proc p) { return p.path.Length == 0 || p.path.ToLowerInvariant().StartsWith(windows) && !Runner(p) || p.path.IndexOf(@"\WindowsApps\MicrosoftWindows.", StringComparison.OrdinalIgnoreCase) > 0; } // (widgets and the like are parts of Windows too)
    /** The app a program belongs to: up through whoever started it, until Windows itself. */
    static Proc Owner(Proc p)
    {
        Proc q = p;
        for (int i = 0; i < 24 && q.up != null; i++)
        {
            Proc up = q.up; if (starters.Contains(up.name.ToLowerInvariant()) || up.session != q.session) break;
            if (q.window && !Runner(q) && !(q.path.Length > 0 && q.path.Equals(up.path, StringComparison.OrdinalIgnoreCase))) break; // an app of its own that another one opened
            q = up;
        }
        return q;
    }
    /** What a helper is called: a runner takes the name of the work, and its own helpers share it. */
    static string Part(Proc p)
    {
        if (!Runner(p)) return Title(p.path, p.name);
        Proc top = p; string name = p.label;
        for (int i = 0; i < 24 && top.up != null && Runner(top.up); i++) { top = top.up; if (top.label.Length > 0) name = top.label; }
        if (name.Length == 0 && top.up != null && !starters.Contains(top.up.name.ToLowerInvariant())) return Title(top.up.path, top.up.name); // a console of the app itself
        return name.Length > 0 ? name : Title(p.path, p.name);
    }

    class Bit { public string name; public long priv, ram; public double cpu; public int copies; public List<Proc> procs = new List<Proc>(); }
    class App { public string key, name, path; public bool sys, guard, self, window, orphan; public long priv, ram, gmem; public double cpu, gpu; public Dictionary<string, Bit> bits = new Dictionary<string, Bit>(); public int n; }

    // ---- graphics: how busy it is and the memory it holds, per program. Read on its own thread: the first reading can take many seconds. ----
    class Gfx { public Dictionary<int, double> use = new Dictionary<int, double>(); public Dictionary<int, long> mem = new Dictionary<int, long>(); public double total; public long shared; }
    static volatile Gfx gfx;
    static readonly Regex gpuPid = new Regex(@"^pid_(\d+)_"), gpuEngine = new Regex(@"^pid_\d+_(luid_.*)$");
    static InstanceDataCollection Data(string cat, string counter) { try { return new PerformanceCounterCategory(cat).ReadCategory()[counter]; } catch { return null; } }
    static void WatchGfx()
    {
        var old = new Dictionary<string, long>(); var clock = Stopwatch.StartNew(); double at = 0;
        while (true)
        {
            var g = new Gfx(); var engines = new Dictionary<string, double>(); var next = new Dictionary<string, long>();
            var u = Data("GPU Engine", "Utilization Percentage"); double now = clock.Elapsed.TotalSeconds, dt = now - at; at = now;
            if (u == null) return; // (no graphics counters here)
            foreach (InstanceData d in u.Values)
            {
                Match m = gpuPid.Match(d.InstanceName), e = gpuEngine.Match(d.InstanceName); if (!m.Success) continue;
                next[d.InstanceName] = d.RawValue; long was; if (!old.TryGetValue(d.InstanceName, out was) || d.RawValue <= was) continue;
                double v = Math.Min(100, (d.RawValue - was) / 1e7 / dt * 100), x; int pid = int.Parse(m.Groups[1].Value);
                g.use.TryGetValue(pid, out x); g.use[pid] = Math.Max(x, v); engines.TryGetValue(e.Groups[1].Value, out x); engines[e.Groups[1].Value] = x + v;
            }
            g.total = engines.Count > 0 ? Math.Min(100, engines.Values.Max()) : 0; old = next;
            var l = Data("GPU Process Memory", "Local Usage"); if (l != null) foreach (InstanceData d in l.Values) { Match m = gpuPid.Match(d.InstanceName); long x; if (!m.Success) continue; int pid = int.Parse(m.Groups[1].Value); g.mem.TryGetValue(pid, out x); g.mem[pid] = x + d.RawValue; }
            var s = Data("GPU Adapter Memory", "Shared Usage"); if (s != null) foreach (InstanceData d in s.Values) g.shared += d.RawValue; // the part that is ordinary RAM
            if (dt > 0.5 && at > dt) gfx = g; Thread.Sleep(2500);
        }
    }

    static Dictionary<int, Proc> before = new Dictionary<int, Proc>();
    static string State(double dt, ref long idle0, ref long all0, int host)
    {
        long idle, kernel, user; GetSystemTimes(out idle, out kernel, out user); long all = kernel + user; double cpu = all > all0 ? 100.0 * (1 - (double)(idle - idle0) / (all - all0)) : 0; idle0 = idle; all0 = all;
        PERF m; GetPerformanceInfo(out m, Marshal.SizeOf(typeof(PERF))); long page = (long)m.page;
        var list = Family(); var apps = new Dictionary<string, App>(); long squeezed = 0, mine = 0, win = 0; var names = new Dictionary<string, long[]>();
        Gfx gx = gfx; Proc hostTop = list.Where(p => p.pid == host).Select(Owner).FirstOrDefault();
        foreach (var p in list)
        {
            if (p.name == "Memory Compression") { squeezed = WorkingSet(p.pid); continue; }
            Proc o = Owner(p); bool sys = Windowsy(o); string key, name; bool orphan = false;
            if (sys) { key = "windows"; name = "Windows"; }
            else if (Runner(o)) { name = Part(o); key = "run:" + name.ToLowerInvariant(); orphan = o.up == null && p.session == mySession; } // whoever started it is gone
            else { key = o.path.Length > 0 ? o.path.ToLowerInvariant() : o.name.ToLowerInvariant(); name = Title(o.path, o.name); if (name == Path.GetFileNameWithoutExtension(o.name) && o.service.Length > 0) name = o.service; }
            App a; if (!apps.TryGetValue(key, out a)) apps[key] = a = new App { key = key, name = name, path = sys ? "" : o.path, sys = sys || o.session != mySession, guard = guarded.IsMatch(name + " " + o.path) };
            if (hostTop != null && o == hostTop || p.pid == me) a.self = true;
            if (p.window) a.window = true; if (orphan) a.orphan = true;
            string part = sys ? (p.name.Equals("svchost.exe", StringComparison.OrdinalIgnoreCase) ? "Windows services" : Title(p.path, p.name)) : Part(p); Bit b;
            if (!a.bits.TryGetValue(part, out b)) a.bits[part] = b = new Bit { name = part };
            double c = 0; Proc q; if (before.TryGetValue(p.pid, out q) && q.create == p.create && dt > 0) c = (p.cpu - q.cpu) / 1e7 / dt / Environment.ProcessorCount * 100;
            b.priv += p.priv; b.ram += p.ram; b.cpu += c; b.procs.Add(p); a.priv += p.priv; a.ram += p.ram; a.cpu += c; a.n++;
            if (p.up == null || p.up.session != p.session || sys || Owner(p) == p || Part(p.up) != part) b.copies++;
            double gu; long gm; if (gx != null) { if (gx.use.TryGetValue(p.pid, out gu)) a.gpu = Math.Min(100, a.gpu + gu); if (gx.mem.TryGetValue(p.pid, out gm)) a.gmem += gm; }
            if (sys) win += p.ram; else mine += p.ram;
            long[] k; if (!names.TryGetValue(p.name, out k)) names[p.name] = k = new long[2]; k[0]++; k[1] += p.priv;
        }
        before = list.ToDictionary(p => p.pid);
        long total = (long)m.total * page, avail = (long)m.avail * page;
        var o2 = new StringBuilder("{\"t\":\"s\",\"cpu\":").Append(N(cpu)).Append(",\"gpu\":").Append(gx == null ? "null" : N(gx.total)).Append(",\"mem\":{\"total\":").Append(total).Append(",\"avail\":").Append(avail).Append(",\"commit\":").Append((long)m.commit * page).Append(",\"limit\":").Append((long)m.limit * page)
            .Append(",\"apps\":").Append(mine).Append(",\"windows\":").Append(win).Append(",\"squeezed\":").Append(squeezed).Append(",\"graphics\":").Append(gx == null ? 0 : gx.shared).Append("},\"count\":").Append(list.Count)
            .Append(",\"search\":[").Append(names.ContainsKey("SearchProtocolHost.exe") ? names["SearchProtocolHost.exe"][0] + "," + names["SearchProtocolHost.exe"][1] : "0,0").Append("],\"dead\":").Append(Math.Max(0, Objects() - list.Count)).Append(",\"up\":").Append(GetTickCount64() / 1000)
            .Append(",\"kernel\":").Append((long)m.kernel * page).Append(",\"holders\":[").Append(string.Join(",", list.Where(p => p.pid != 4 && p.handles > 20000).OrderByDescending(p => p.handles).Take(4).Select(p => "{\"n\":" + J(p.name) + ",\"by\":" + J(p.path.Length > 0 ? Company(p.path) : "") + ",\"x\":" + p.handles + "}"))).Append("],\"apps\":[");
        o2.Append(string.Join(",", apps.Values.OrderByDescending(a => a.priv).Take(70).Select(a => "{\"k\":" + J(a.key) + ",\"n\":" + J(a.name) + ",\"p\":" + J(a.path) + ",\"m\":" + a.priv + ",\"r\":" + a.ram + ",\"c\":" + N(a.cpu) + ",\"x\":" + a.n + ",\"g\":" + N(a.gpu) + ",\"gm\":" + a.gmem
            + (a.sys ? ",\"sys\":1" : "") + (a.guard ? ",\"guard\":1" : "") + (a.self ? ",\"self\":1" : "") + (a.window ? ",\"w\":1" : "") + (a.orphan ? ",\"orphan\":1" : "")
            + ",\"parts\":[" + string.Join(",", a.bits.Values.OrderByDescending(b => b.priv).Take(60).Select(b => "{\"n\":" + J(b.name) + ",\"m\":" + b.priv + ",\"r\":" + b.ram + ",\"c\":" + N(b.cpu) + ",\"x\":" + b.procs.Count + ",\"copies\":" + b.copies
                + (a.sys || a.guard || a.self && Environment.GetEnvironmentVariable("DWCARE_TEST") != "1" ? "" : ",\"ids\":[" + string.Join(",", b.procs.Select(p => J(p.id))) + "]") + "}")) + "]}")));
        return o2.Append("]}").ToString();
    }
    static long WorkingSet(int pid) { try { return Process.GetProcessById(pid).WorkingSet64; } catch { return 0; } }

    static void Watch(int host)
    {
        new Thread(() => { while (Console.In.ReadLine() != null) { } Environment.Exit(0); }) { IsBackground = true }.Start();
        new Thread(WatchGfx) { IsBackground = true, Priority = ThreadPriority.BelowNormal }.Start();
        long idle, all; long k, u; GetSystemTimes(out idle, out k, out u); all = k + u; var clock = Stopwatch.StartNew(); double at = 0;
        before = Processes().ToDictionary(p => p.pid); Thread.Sleep(700);
        while (true) { double now = clock.Elapsed.TotalSeconds; try { Say(State(now - at, ref idle, ref all, host)); } catch (IOException) { return; } at = now; Thread.Sleep(3000); }
    }

    // ---- acting on programs: only this user's, only the very ones that were shown ----
    static List<Proc> Named(IEnumerable<string> ids)
    {
        var want = new HashSet<string>(ids); var list = Family(); int host = Parent();
        var hostOwner = list.Where(p => p.pid == host).Select(Owner).FirstOrDefault();
        return list.Where(p => want.Contains(p.id) && p.session == mySession && p.pid != me && !Windowsy(p) && !guarded.IsMatch(p.path) && (hostOwner == null || Owner(p) != hostOwner || Environment.GetEnvironmentVariable("DWCARE_TEST") == "1")).ToList();
    }
    static int Parent() { var p = Processes().FirstOrDefault(x => x.pid == me); return p == null ? 0 : p.parent; }
    static bool Alive(Proc p) { IntPtr h = OpenProcess(0x1000, false, p.pid); if (h == IntPtr.Zero) return false; try { long c, x, k, u; return GetProcessTimes(h, out c, out x, out k, out u) && c == p.create && x == 0; } finally { CloseHandle(h); } }

    static int Close(string[] ids)
    {
        var list = Named(ids); var set = new HashSet<int>(list.Select(p => p.pid)); int asked = 0, denied = 0;
        EnumWindows((h, _) => { int pid; GetWindowThreadProcessId(h, out pid); if (set.Contains(pid) && RealWindow(h)) { PostMessage(h, 0x112, (IntPtr)0xF060, IntPtr.Zero); asked++; } return true; }, IntPtr.Zero);
        if (asked > 0) for (int i = 0; i < 30 && list.Any(Alive); i++) Thread.Sleep(200); // (it may be asking to save: then it stays)
        else
        {
            foreach (var p in list) { IntPtr h = OpenProcess(0x1001, false, p.pid); if (h == IntPtr.Zero) { if (Marshal.GetLastWin32Error() == 5) denied++; continue; } long c, x, k, u; if (GetProcessTimes(h, out c, out x, out k, out u) && c == p.create && !TerminateProcess(h, 0)) denied++; CloseHandle(h); }
            for (int i = 0; i < 10 && list.Any(Alive); i++) Thread.Sleep(100);
        }
        int left = list.Count(Alive);
        Say("{\"ok\":" + (list.Count > 0 && left == 0 ? "true" : "false") + ",\"closed\":" + (list.Count - left) + ",\"left\":" + left + (list.Count == 0 ? ",\"error\":\"gone\"" : left > 0 ? ",\"error\":\"" + (asked > 0 ? "open" : denied > 0 ? "admin" : "left") + "\"" : "") + "}");
        return 0;
    }
    static int Gentle(bool on, string[] ids)
    {
        int n = 0;
        foreach (var p in Named(ids))
        {
            IntPtr h = OpenProcess(0x1200, false, p.pid); if (h == IntPtr.Zero) continue;
            var t = new THROTTLE { version = 1, control = 1, state = on ? 1u : 0u }; SetProcessInformation(h, 4, ref t, 12); if (SetPriorityClass(h, on ? 0x40u : 0x20u)) n++; CloseHandle(h);
        }
        Say("{\"ok\":" + (n > 0 ? "true" : "false") + ",\"count\":" + n + "}"); return 0;
    }
    static int Trim()
    {
        PERF m; GetPerformanceInfo(out m, Marshal.SizeOf(typeof(PERF))); long was = (long)m.avail * (long)m.page; int front, n = 0; GetWindowThreadProcessId(GetForegroundWindow(), out front);
        var list = Family(); Proc f = list.FirstOrDefault(p => p.pid == front); Proc used = f == null ? null : Owner(f); var t0 = list.ToDictionary(p => p.pid, p => p.cpu); Thread.Sleep(1200);
        foreach (var p in Family())
        {
            long c; if (p.session != mySession || p.ram < 15 << 20 || used != null && Owner(p).pid == used.pid) continue;
            if (!t0.TryGetValue(p.pid, out c) || p.cpu - c > 200000) continue; // busy: it would only have to read everything back
            IntPtr h = OpenProcess(0x1100, false, p.pid); if (h == IntPtr.Zero) continue; if (EmptyWorkingSet(h)) n++; CloseHandle(h);
        }
        Thread.Sleep(800); GetPerformanceInfo(out m, Marshal.SizeOf(typeof(PERF))); long now = (long)m.avail * (long)m.page;
        Say("{\"ok\":true,\"freed\":" + Math.Max(0, now - was) + ",\"count\":" + n + "}"); return 0;
    }

    // ---- what starts with Windows ----
    const string RUN = @"Software\Microsoft\Windows\CurrentVersion\Run", RUN32 = @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", OK = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\";
    const string STORE = @"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData";
    static RegistryKey Root(bool machine) { return RegistryKey.OpenBaseKey(machine ? RegistryHive.LocalMachine : RegistryHive.CurrentUser, RegistryView.Registry64); }
    static bool On(bool machine, string sub, string name) { using (var r = Root(machine)) using (var k = r.OpenSubKey(OK + sub)) { var b = k == null ? null : k.GetValue(name) as byte[]; return b == null || b.Length == 0 || (b[0] & 1) == 0; } }
    static string Exe(string cmd)
    {
        cmd = Environment.ExpandEnvironmentVariables(cmd ?? "").Trim(); if (cmd.StartsWith("\"")) { int e = cmd.IndexOf('"', 1); return e > 0 ? cmd.Substring(1, e - 1) : cmd.Trim('"'); }
        int x = cmd.IndexOf(".exe", StringComparison.OrdinalIgnoreCase); return x > 0 ? cmd.Substring(0, x + 4) : cmd.Split(' ')[0];
    }
    static string Company(string path) { try { return (FileVersionInfo.GetVersionInfo(path).CompanyName ?? "").Trim(); } catch { return ""; } }
    static string Shortcut(string lnk) { try { dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); return (string)sh.CreateShortcut(lnk).TargetPath; } catch { return ""; } }
    static string Entry(string kind, string name, string path, bool on, string title)
    {
        string co = path.Length > 0 && File.Exists(path) ? Company(path) : ""; if (title.Length == 0) title = path.Length > 0 && File.Exists(path) ? Title(path, path) : name;
        bool g = guarded.IsMatch(name + " " + path + " " + co), d = drivers.IsMatch(path + " " + co);
        return "{\"kind\":" + J(kind) + ",\"name\":" + J(name) + ",\"title\":" + J(title) + ",\"path\":" + J(path) + ",\"by\":" + J(co) + ",\"on\":" + (on ? "true" : "false") + (g ? ",\"guard\":1" : d ? ",\"guard\":2" : "") + (path.Length > 0 && !path.StartsWith("ms-") && !File.Exists(path) ? ",\"missing\":1" : "") + "}";
    }
    static int Startup()
    {
        var o = new List<string>();
        foreach (var x in new[] { new[] { "Run", RUN, "Run" }, new[] { "MRun", RUN, "Run" }, new[] { "MRun32", RUN32, "Run32" } })
            using (var r = Root(x[0][0] == 'M')) using (var k = r.OpenSubKey(x[1])) if (k != null) foreach (string n in k.GetValueNames()) if (n.Length > 0) o.Add(Entry(x[0], n, Exe(Convert.ToString(k.GetValue(n))), On(x[0][0] == 'M', x[2], n), ""));
        foreach (bool all in new[] { false, true })
        {
            string dir = Environment.GetFolderPath(all ? Environment.SpecialFolder.CommonStartup : Environment.SpecialFolder.Startup); if (!Directory.Exists(dir)) continue;
            foreach (string f in Directory.GetFiles(dir)) { string n = Path.GetFileName(f); if (n.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase)) continue; string t = n.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) ? Shortcut(f) : f; o.Add(Entry(all ? "MFolder" : "Folder", n, t, On(all, "StartupFolder", n), Path.GetFileNameWithoutExtension(f))); }
        }
        using (var r = Root(false)) using (var k = r.OpenSubKey(STORE)) if (k != null) foreach (string pkg in k.GetSubKeyNames())
            using (var p = k.OpenSubKey(pkg)) foreach (string task in p.GetSubKeyNames()) using (var t = p.OpenSubKey(task))
            {
                object s = t.GetValue("State"); if (!(s is int) || (int)s > 2) continue; // (3 and 4 are set by an administrator's policy)
                string home, title = StoreName(pkg, out home); if (title.Length == 0) continue; // no longer installed
                o.Add(Entry("Store", pkg + "|" + task, "", (int)s == 2, title).Replace("\"path\":\"\"", "\"path\":\"\",\"home\":" + J(home)));
            }
        Say("{\"items\":[" + string.Join(",", o) + "]}"); return 0;
    }
    static string StoreName(string family, out string home)
    {
        home = ""; int cut = family.LastIndexOf('_'); if (cut < 0) return ""; string id = family.Substring(0, cut), pub = family.Substring(cut + 1);
        using (var r = Root(false)) using (var k = r.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"))
        {
            if (k == null) return "";
            foreach (string full in k.GetSubKeyNames()) if (full.StartsWith(id + "_", StringComparison.OrdinalIgnoreCase) && full.EndsWith("_" + pub, StringComparison.OrdinalIgnoreCase))
                using (var p = k.OpenSubKey(full))
                {
                    home = Convert.ToString(p.GetValue("PackageRootFolder")); string d = Convert.ToString(p.GetValue("DisplayName"));
                    if (d.StartsWith("ms-resource:")) d = "@{" + full + "?" + (d.StartsWith("ms-resource://") ? d : "ms-resource://" + id + "/" + (d.Contains("/") ? "" : "Resources/") + d.Substring(12).TrimStart('/')) + "}";
                    if (d.StartsWith("@")) { var b = new StringBuilder(512); d = SHLoadIndirectString(d, b, 512, IntPtr.Zero) == 0 ? b.ToString() : ""; }
                    return d.Length > 0 && !d.StartsWith("ms-") ? d : id.Substring(id.IndexOf('.') + 1);
                }
        }
        return "";
    }
    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] static extern int SHLoadIndirectString(string s, StringBuilder o, int n, IntPtr r);

    static int Set(string kind, bool on, string name, bool admin)
    {
        bool machine = kind[0] == 'M'; if (machine && !admin) return 5;
        if (kind == "Store")
        {
            var w = name.Split('|'); if (w.Length != 2 || name.Contains("\\")) return 2;
            using (var r = Root(false)) using (var k = r.OpenSubKey(STORE + "\\" + w[0] + "\\" + w[1], true)) { if (k == null || !(k.GetValue("State") is int) || (int)k.GetValue("State") > 2) return 2; k.SetValue("State", on ? 2 : 1, RegistryValueKind.DWord); return 0; }
        }
        string sub = kind == "MRun32" ? "Run32" : kind.EndsWith("Run") ? "Run" : "StartupFolder", path = "";
        if (kind.EndsWith("Folder")) { string f = Path.Combine(Environment.GetFolderPath(machine ? Environment.SpecialFolder.CommonStartup : Environment.SpecialFolder.Startup), Path.GetFileName(name)); if (!File.Exists(f)) return 2; path = Shortcut(f); }
        else using (var r = Root(machine)) using (var k = r.OpenSubKey(kind == "MRun32" ? RUN32 : RUN)) { object v = k == null ? null : k.GetValue(name); if (v == null) return 2; path = Exe(Convert.ToString(v)); }
        if (!on && guarded.IsMatch(name + " " + path + " " + (File.Exists(path) ? Company(path) : ""))) return 13;
        var b = new byte[12]; b[0] = (byte)(on ? 2 : 3); if (!on) BitConverter.GetBytes(DateTime.UtcNow.ToFileTimeUtc()).CopyTo(b, 4); // (Task Manager keeps when it was turned off)
        using (var r = Root(machine)) using (var k = r.CreateSubKey(OK + sub)) k.SetValue(name, b, RegistryValueKind.Binary);
        return 0;
    }

    // ---- services ----
    static string ImageOf(string name) { using (var r = Root(true)) using (var k = r.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + name)) return k == null ? "" : Exe(Convert.ToString(k.GetValue("ImagePath"))); }
    /** 0: may be changed. 1: security. 2: a driver. 3: Windows' own, or part of a Store app. */
    static int Hands(string name, string path)
    {
        string p = path.ToLowerInvariant(), co = File.Exists(path) ? Company(path) : "";
        if (p.Length == 0 || p.StartsWith(windows) || p.StartsWith("\\systemroot") || p.StartsWith("system32")) return drivers.IsMatch(name + " " + p) ? 2 : 3;
        if (guarded.IsMatch(name + " " + p + " " + co)) return 1;
        if (p.Contains("\\windowsapps\\") || co.StartsWith("Microsoft") || Regex.IsMatch(name + " " + Path.GetFileName(p), "updat", RegexOptions.IgnoreCase)) return 3; // (updaters keep browsers safe)
        return drivers.IsMatch(p + " " + co) ? 2 : 0;
    }
    static int PidOf(IntPtr scm, string name)
    {
        IntPtr s = OpenService(scm, name, 4); if (s == IntPtr.Zero) return 0; IntPtr b = Marshal.AllocHGlobal(64);
        try { int need; return QueryServiceStatusEx(s, 0, b, 64, out need) ? Marshal.ReadInt32(b, 28) : 0; } finally { Marshal.FreeHGlobal(b); CloseServiceHandle(s); }
    }
    static int Services()
    {
        var o = new List<string>(); int security = 0, driver = 0; IntPtr scm = OpenSCManager(null, null, 1); var list = Processes(); var by = new Dictionary<int, Proc>(); foreach (var p in list) by[p.pid] = p;
        foreach (var s in ServiceController.GetServices())
        {
            string path = ImageOf(s.ServiceName); int h = Hands(s.ServiceName, path); bool run = s.Status == ServiceControllerStatus.Running;
            if (h == 1 && run) security++; if (h == 2 && run) driver++; if (h != 0) continue;
            int start = 3; bool late = false;
            using (var r = Root(true)) using (var k = r.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + s.ServiceName)) { object v = k.GetValue("Start"); start = v is int ? (int)v : 3; v = k.GetValue("DelayedAutostart"); late = v is int && (int)v == 1; }
            long mem = 0; int pid = run ? PidOf(scm, s.ServiceName) : 0; if (!run && start != 2) continue; // it neither runs nor starts by itself: nothing to manage
            if (pid > 0) foreach (var p in list) { Proc q = p; for (int i = 0; i < 12 && q != null; i++) { if (q.pid == pid) { mem += p.priv; break; } Proc up; q = by.TryGetValue(q.parent, out up) && up.create <= q.create && up.pid != q.pid ? up : null; } }
            string needs = ""; try { needs = string.Join(", ", s.DependentServices.Where(d => d.Status == ServiceControllerStatus.Running).Select(d => d.DisplayName)); } catch { }
            o.Add("{\"name\":" + J(s.ServiceName) + ",\"title\":" + J(s.DisplayName) + ",\"path\":" + J(path) + ",\"by\":" + J(Company(path)) + ",\"run\":" + (run ? "true" : "false") + ",\"start\":" + J(start == 2 ? late ? "delayed" : "auto" : start == 4 ? "off" : "manual") + ",\"m\":" + mem + ",\"needs\":" + J(needs) + "}");
        }
        CloseServiceHandle(scm);
        Say("{\"items\":[" + string.Join(",", o) + "],\"security\":" + security + ",\"drivers\":" + driver + "}"); return 0;
    }

    // ---- with the administrator's permission ----
    static int Service(string name, string to)
    {
        if (!Regex.IsMatch(name, @"^[^\\/]{1,250}$") || Hands(name, ImageOf(name)) != 0) return 13;
        IntPtr scm = OpenSCManager(null, null, 1), s = OpenService(scm, name, 2);
        if (s == IntPtr.Zero) return Marshal.GetLastWin32Error();
        try
        {
            if (!ChangeServiceConfig(s, 0xffffffff, to == "manual" ? 3u : 2u, 0xffffffff, null, null, IntPtr.Zero, null, null, null, null)) return Marshal.GetLastWin32Error();
            int late = to == "delayed" ? 1 : 0; if (to != "manual") ChangeServiceConfig2(s, 3, ref late);
        }
        finally { CloseServiceHandle(s); CloseServiceHandle(scm); }
        using (var c = new ServiceController(name))
        {
            if (to == "manual") { if (c.Status != ServiceControllerStatus.Stopped) { c.Stop(); c.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(25)); } }
            else if (c.Status == ServiceControllerStatus.Stopped) { c.Start(); c.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(25)); }
        }
        return 0;
    }
    /** Windows Search with hundreds of stuck helpers: stop it, end what stays behind, start it again. */
    static int Search()
    {
        using (var c = new ServiceController("WSearch"))
        {
            if (c.Status != ServiceControllerStatus.Stopped) { try { c.Stop(); c.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30)); } catch (System.ServiceProcess.TimeoutException) { } }
            foreach (string n in new[] { "SearchProtocolHost", "SearchFilterHost" }) foreach (var p in Process.GetProcessesByName(n)) try { p.Kill(); } catch { }
            c.Refresh(); if (c.Status == ServiceControllerStatus.Stopped) { c.Start(); c.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30)); }
        }
        return 0;
    }
    static int Admin(string[] a)
    {
        if (a.Length == 1 && a[0] == "search") return Search();
        if (a.Length == 3 && a[0] == "service" && (a[2] == "manual" || a[2] == "auto" || a[2] == "delayed")) return Service(a[1], a[2]);
        if (a.Length == 4 && a[0] == "set" && (a[1] == "MRun" || a[1] == "MRun32" || a[1] == "MFolder")) return Set(a[1], a[2] == "1", a[3], true);
        return 2;
    }
    static string Quote(string s) { return "\"" + Regex.Replace(Regex.Replace(s, @"(\\*)""", "$1$1\\\""), @"(\\+)$", "$1$1") + "\""; }
    static int Elevate(string[] a)
    {
        try
        {
            var i = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "admin " + string.Join(" ", a.Select(Quote))) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden };
            using (var p = Process.Start(i)) { if (!p.WaitForExit(110000)) { Say("{\"ok\":false,\"error\":\"slow\"}"); return 0; } int c = p.ExitCode; Say("{\"ok\":" + (c == 0 ? "true" : "false") + (c == 0 ? "" : ",\"error\":\"" + (c == 13 ? "protected" : "failed") + "\",\"code\":" + c) + "}"); }
        }
        catch (Win32Exception e) { Say("{\"ok\":false,\"error\":\"" + (e.NativeErrorCode == 1223 ? "no" : "failed") + "\"}"); }
        return 0;
    }

    static int Main(string[] a)
    {
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)));
        string v = a.Length > 0 ? a[0] : "";
        try
        {
            if (v == "watch") { int host = 0; if (a.Length > 1) int.TryParse(a[1], out host); Watch(host); return 0; }
            if (v == "startup") return Startup();
            if (v == "services") return Services();
            if (v == "bin") { var b = new BIN { cb = Marshal.SizeOf(typeof(BIN)) }; SHQueryRecycleBin(null, ref b); Say("{\"size\":" + b.size + ",\"items\":" + b.items + "}"); return 0; }
            if (v == "emptybin") { int r = SHEmptyRecycleBin(IntPtr.Zero, null, 7); Say("{\"ok\":" + (r == 0 ? "true" : "false") + "}"); return 0; }
            if (v == "close" && a.Length > 1) return Close(a.Skip(1).ToArray());
            if (v == "gentle" && a.Length > 2) return Gentle(a[1] == "1", a.Skip(2).ToArray());
            if (v == "space" && a.Length == 2) return Space.Run(a[1], Say, J);
            if (v == "trim") return Trim();
            if (v == "set" && a.Length == 4) { int r = Set(a[1], a[2] == "1", a[3], false); Say("{\"ok\":" + (r == 0 ? "true" : "false") + (r == 0 ? "" : ",\"error\":\"" + (r == 13 ? "protected" : r == 5 ? "admin" : "gone") + "\"") + "}"); return 0; }
            if (v == "elevate" && a.Length > 1) return Elevate(a.Skip(1).ToArray());
            if (v == "admin") return Admin(a.Skip(1).ToArray());
        }
        catch (Exception e) { if (v != "admin") Say("{\"ok\":false,\"error\":\"failed\",\"why\":" + J(e.GetType().Name + ": " + e.Message) + "}"); return 1; }
        return 2;
    }
}
