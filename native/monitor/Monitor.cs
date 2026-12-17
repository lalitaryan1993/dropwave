// DropWaveMonitor.exe: what this PC is doing, for DropWave's floating PC monitor (electron/monitor.cjs).
// One JSON line per tick on stdout; commands come in on stdin, one per line:
//   rate <ms>            how often to report
//   detail 0|1           also list the apps (and what each uses)
//   gpu 0|1              also read the graphics card
//   close <id> <key>     ask an app to close, as its X button does
//   kill <id> <key>      end it now
//   slow <id> 0|1 <key>  run it gently (Windows' efficiency mode), or back to normal
//   trim <id>            hand memory that apps hold but don't use back to Windows
// Answers to commands: {"t":"r","id":..,"ok":..,"error":..}. It ends when stdin closes.
// Runs without administrator rights, so Windows' own processes and elevated apps can't be touched.
// Windows' own C# compiler builds it (C# 5): scripts/build-monitor.cjs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Program
{
    const int SystemProcessInformation = 5;
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int need);
    [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [StructLayout(LayoutKind.Sequential)] struct MEMORYSTATUSEX { public uint len, load; public ulong total, avail, totalPage, availPage, totalVirt, availVirt, ext; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX m);
    [StructLayout(LayoutKind.Sequential)] struct POWER { public byte ac, flag, percent, saver; public int life, full; }
    [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out POWER p);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long create, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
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
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int size; public RECT mon, work; public int flags; }
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("iphlpapi.dll")] static extern int GetExtendedTcpTable(IntPtr buf, ref int size, bool order, int family, int cls, int res);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhOpenQuery(string src, IntPtr user, out IntPtr q);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhAddEnglishCounter(IntPtr q, string path, IntPtr user, out IntPtr c);
    [DllImport("pdh.dll")] static extern int PdhCollectQueryData(IntPtr q);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhGetFormattedCounterArray(IntPtr c, uint fmt, ref int size, out int count, IntPtr buf);
    [StructLayout(LayoutKind.Sequential)] struct PDHVAL { public int status; public int pad; public double v; }
    [DllImport("pdh.dll")] static extern int PdhGetFormattedCounterValue(IntPtr c, uint fmt, IntPtr type, out PDHVAL v);

    class Proc { public int pid, parent; public uint session; public string name; public long create, cpu, mem, io; }
    class App
    {
        public string key, path, name; public bool system, self, window, slow;
        public double cpu, gpu; public long mem, io; public int net;
        public List<Proc> procs = new List<Proc>();
    }

    static readonly object gate = new object();
    static int rate = 1500; static bool detail = false, gpuOn = false;
    static Dictionary<int, Proc> before = new Dictionary<int, Proc>();
    static Dictionary<string, App> apps = new Dictionary<string, App>(); // as last reported
    static readonly Dictionary<string, string> paths = new Dictionary<string, string>(); // pid:create -> exe
    static readonly Dictionary<string, string> titles = new Dictionary<string, string>(); // exe -> its own name
    static readonly HashSet<string> slowed = new HashSet<string>();
    static readonly string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows).ToLowerInvariant() + "\\";
    static int mySession, hostPid; static string hostKey = "";
    static readonly ManualResetEvent wake = new ManualResetEvent(false);

    static string J(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32 || (c >= 0xD800 && c <= 0xDFFF)) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
        return b.Append('"').ToString();
    }
    static string N(double v) { return (double.IsNaN(v) || double.IsInfinity(v) ? 0 : v).ToString("0.#", CultureInfo.InvariantCulture); }
    static void Say(string line) { lock (gate) { Console.Out.WriteLine(line); Console.Out.Flush(); } }

    static List<Proc> Processes()
    {
        var list = new List<Proc>();
        int size = 1 << 20, need;
        IntPtr buf = Marshal.AllocHGlobal(size);
        try
        {
            while (NtQuerySystemInformation(SystemProcessInformation, buf, size, out need) != 0)
            {
                if (size > 64 << 20) return list;
                Marshal.FreeHGlobal(buf); buf = IntPtr.Zero; size = Math.Max(size * 2, need + 65536); buf = Marshal.AllocHGlobal(size);
            }
            IntPtr p = buf;
            while (true)
            {
                int next = Marshal.ReadInt32(p, 0);
                int len = (ushort)Marshal.ReadInt16(p, 56);
                IntPtr str = Marshal.ReadIntPtr(p, 64);
                list.Add(new Proc
                {
                    pid = (int)Marshal.ReadInt64(p, 80), parent = (int)Marshal.ReadInt64(p, 88), session = (uint)Marshal.ReadInt32(p, 100),
                    name = len > 0 && str != IntPtr.Zero ? Marshal.PtrToStringUni(str, len / 2) : "", create = Marshal.ReadInt64(p, 32),
                    cpu = Marshal.ReadInt64(p, 40) + Marshal.ReadInt64(p, 48), mem = Marshal.ReadInt64(p, 8), // (private working set: Task Manager's "Memory")
                    io = Marshal.ReadInt64(p, 232) + Marshal.ReadInt64(p, 240)
                });
                if (next == 0) break;
                p = IntPtr.Add(p, next);
            }
        }
        finally { if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf); }
        return list;
    }

    static string PathOf(Proc p)
    {
        string k = p.pid + ":" + p.create, v;
        if (paths.TryGetValue(k, out v)) return v;
        v = "";
        IntPtr h = OpenProcess(0x1000, false, p.pid);
        if (h != IntPtr.Zero) { var b = new StringBuilder(1024); int n = b.Capacity; if (QueryFullProcessImageName(h, 0, b, ref n)) v = b.ToString(); CloseHandle(h); }
        if (paths.Count > 4000) paths.Clear();
        return paths[k] = v;
    }

    static string TitleOf(string path, string exe)
    {
        string v;
        if (titles.TryGetValue(path, out v)) return v;
        v = "";
        try { v = (FileVersionInfo.GetVersionInfo(path).FileDescription ?? "").Trim(); } catch { }
        if (v.Length == 0 || v.Length > 60) v = Path.GetFileNameWithoutExtension(exe);
        return titles[path] = v;
    }

    static Dictionary<int, bool> Windowed()
    {
        var set = new Dictionary<int, bool>();
        EnumWindows((h, _) =>
        {
            if (IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero && GetWindowTextLength(h) > 0) { int pid; GetWindowThreadProcessId(h, out pid); set[pid] = true; }
            return true;
        }, IntPtr.Zero);
        return set;
    }

    // Connections each process has open to addresses on the internet (not this PC or the home network).
    static Dictionary<int, int> Online()
    {
        var map = new Dictionary<int, int>();
        foreach (int family in new[] { 2, 23 })
        {
            int size = 0;
            GetExtendedTcpTable(IntPtr.Zero, ref size, false, family, 5, 0);
            IntPtr buf = Marshal.AllocHGlobal(size += 8192);
            try
            {
                if (GetExtendedTcpTable(buf, ref size, false, family, 5, 0) != 0) continue;
                int n = Marshal.ReadInt32(buf), row = family == 2 ? 24 : 56;
                for (int i = 0; i < n; i++)
                {
                    IntPtr r = IntPtr.Add(buf, 4 + i * row);
                    int state = Marshal.ReadInt32(r, family == 2 ? 0 : 48), pid = Marshal.ReadInt32(r, family == 2 ? 20 : 52);
                    if (state != 5) continue;
                    byte a = Marshal.ReadByte(r, family == 2 ? 12 : 24), b = Marshal.ReadByte(r, family == 2 ? 13 : 25);
                    bool near = family == 2 ? a == 127 || a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b < 32) || (a == 169 && b == 254) : a == 0 || a == 0xfe || a == 0xfc || a == 0xfd;
                    if (near) continue;
                    int c; map.TryGetValue(pid, out c); map[pid] = c + 1;
                }
            }
            finally { Marshal.FreeHGlobal(buf); }
        }
        return map;
    }

    // ---- counters Windows keeps itself: disk and graphics ----
    static IntPtr diskQ, diskIdle, diskBytes, gpuQ, gpuC;
    static void OpenDisk()
    {
        if (PdhOpenQuery(null, IntPtr.Zero, out diskQ) != 0) { diskQ = IntPtr.Zero; return; }
        PdhAddEnglishCounter(diskQ, "\\PhysicalDisk(_Total)\\% Idle Time", IntPtr.Zero, out diskIdle);
        PdhAddEnglishCounter(diskQ, "\\PhysicalDisk(_Total)\\Disk Bytes/sec", IntPtr.Zero, out diskBytes);
        PdhCollectQueryData(diskQ);
    }
    static double Pdh(IntPtr c) { PDHVAL v; return PdhGetFormattedCounterValue(c, 0x200, IntPtr.Zero, out v) == 0 && v.status <= 1 ? v.v : 0; }
    static double Gpu(Dictionary<int, double> per)
    {
        if (gpuQ == IntPtr.Zero)
        {
            if (PdhOpenQuery(null, IntPtr.Zero, out gpuQ) != 0) return -1;
            if (PdhAddEnglishCounter(gpuQ, "\\GPU Engine(*)\\Utilization Percentage", IntPtr.Zero, out gpuC) != 0) gpuC = IntPtr.Zero;
            PdhCollectQueryData(gpuQ);
            return 0;
        }
        if (gpuC == IntPtr.Zero) return -1;
        PdhCollectQueryData(gpuQ);
        int size = 0, n;
        PdhGetFormattedCounterArray(gpuC, 0x200, ref size, out n, IntPtr.Zero);
        if (size <= 0) return 0;
        IntPtr buf = Marshal.AllocHGlobal(size);
        var engines = new Dictionary<string, double>();
        try
        {
            if (PdhGetFormattedCounterArray(gpuC, 0x200, ref size, out n, buf) != 0) return 0;
            for (int i = 0; i < n; i++)
            {
                IntPtr it = IntPtr.Add(buf, i * 24);
                if (Marshal.ReadInt32(it, 8) > 1) continue;
                double v = BitConverter.Int64BitsToDouble(Marshal.ReadInt64(it, 16));
                if (v <= 0) continue;
                string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(it, 0)); // pid_123_luid_.._phys_0_eng_0_engtype_3D
                int cut = name.IndexOf("_luid"); int pid;
                if (cut < 5 || !int.TryParse(name.Substring(4, cut - 4), out pid)) continue;
                string eng = name.Substring(cut); double e; engines.TryGetValue(eng, out e); engines[eng] = e + v;
                double p; per.TryGetValue(pid, out p); per[pid] = Math.Max(p, v);
            }
        }
        finally { Marshal.FreeHGlobal(buf); }
        return engines.Count == 0 ? 0 : Math.Min(100, engines.Values.Max()); // (the busiest engine, as Task Manager shows it)
    }

    // ---- network: the cards that lead to a router ----
    static List<NetworkInterface> cards = new List<NetworkInterface>(); static DateTime cardsAt; static long lastIn = -1, lastOut; static string cardsKey = "";
    static void Net(out long got, out long sent)
    {
        if ((DateTime.UtcNow - cardsAt).TotalSeconds > 8)
        {
            cardsAt = DateTime.UtcNow;
            try
            {
                cards = NetworkInterface.GetAllNetworkInterfaces().Where(c => c.OperationalStatus == OperationalStatus.Up && c.NetworkInterfaceType != NetworkInterfaceType.Loopback && c.NetworkInterfaceType != NetworkInterfaceType.Tunnel
                    && !System.Text.RegularExpressions.Regex.IsMatch(c.Description, "Virtual|VPN|TAP|WireGuard|Wintun|Hyper-V|Tailscale", System.Text.RegularExpressions.RegexOptions.IgnoreCase)).ToList();
            }
            catch { cards = new List<NetworkInterface>(); }
            string k = string.Join(",", cards.Select(c => c.Id)); if (k != cardsKey) { cardsKey = k; lastIn = -1; }
        }
        got = sent = 0;
        foreach (var c in cards) { try { var s = c.GetIPStatistics(); got += s.BytesReceived; sent += s.BytesSent; } catch { } }
    }

    static bool FullScreen()
    {
        int st; if (SHQueryUserNotificationState(out st) == 0 && (st == 3 || st == 4)) return true;
        IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return false;
        var cn = new StringBuilder(64); GetClassName(h, cn, 64);
        string c = cn.ToString(); if (c == "WorkerW" || c == "Progman" || c == "Shell_TrayWnd" || c == "Windows.UI.Core.CoreWindow" || c == "XamlExplorerHostIslandWindow") return false;
        RECT r; var m = new MONITORINFO { size = Marshal.SizeOf(typeof(MONITORINFO)) };
        if (!GetWindowRect(h, out r) || !GetMonitorInfo(MonitorFromWindow(h, 2), ref m)) return false;
        return r.l <= m.mon.l && r.t <= m.mon.t && r.r >= m.mon.r && r.b >= m.mon.b;
    }

    static string Group(Proc p, Dictionary<int, Proc> all, out string path)
    {
        path = PathOf(p);
        string n = p.name.ToLowerInvariant();
        // Helpers that belong to the app that started them.
        if (n == "msedgewebview2.exe" || n == "conhost.exe" || n == "openconsole.exe" || n == "crashpad_handler.exe")
        {
            Proc q = p;
            for (int i = 0; i < 6; i++)
            {
                Proc up; if (!all.TryGetValue(q.parent, out up) || up.create > q.create) break;
                q = up; string un = up.name.ToLowerInvariant();
                if (un == n) continue;
                if (up.session != p.session || un == "explorer.exe" || un == "svchost.exe") break;
                path = PathOf(up); return path.Length > 0 ? path.ToLowerInvariant() : un;
            }
        }
        return path.Length > 0 ? path.ToLowerInvariant() : n;
    }

    static void Tick(Stopwatch clock, ref long idle0, ref long busy0, ref double at0)
    {
        double now = clock.Elapsed.TotalSeconds, dt = Math.Max(0.05, now - at0); at0 = now;
        long idle, kernel, user; GetSystemTimes(out idle, out kernel, out user);
        long all = kernel + user, dAll = all - busy0, dIdle = idle - idle0; busy0 = all; idle0 = idle;
        double cpu = dAll > 0 ? 100.0 * (dAll - dIdle) / dAll : 0;
        var m = new MEMORYSTATUSEX { len = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX)) }; GlobalMemoryStatusEx(ref m);
        long got, sent; Net(out got, out sent);
        double down = lastIn < 0 ? 0 : Math.Max(0, got - lastIn) / dt, up = lastIn < 0 ? 0 : Math.Max(0, sent - lastOut) / dt; lastIn = got; lastOut = sent;
        double disk = 0, diskBps = 0;
        if (diskQ != IntPtr.Zero && PdhCollectQueryData(diskQ) == 0) { disk = Math.Max(0, Math.Min(100, 100 - Pdh(diskIdle))); diskBps = Pdh(diskBytes); }
        var gpuBy = new Dictionary<int, double>(); double gpu = gpuOn || detail ? Gpu(gpuBy) : -1;
        POWER pw; GetSystemPowerStatus(out pw);
        var o = new StringBuilder("{\"t\":\"s\",\"cpu\":").Append(N(Math.Max(0, Math.Min(100, cpu)))).Append(",\"ram\":{\"used\":").Append(m.total - m.avail).Append(",\"total\":").Append(m.total).Append("},\"down\":").Append((long)down)
            .Append(",\"up\":").Append((long)up).Append(",\"disk\":").Append(N(disk)).Append(",\"diskBps\":").Append((long)diskBps).Append(",\"gpu\":").Append(N(gpu))
            .Append(",\"bat\":").Append(pw.percent > 100 || (pw.flag & 128) != 0 ? -1 : (int)pw.percent).Append(",\"plugged\":").Append(pw.ac == 1 ? "true" : "false").Append(",\"full\":").Append(FullScreen() ? "true" : "false");
        if (detail)
        {
            var list = Processes(); var byId = new Dictionary<int, Proc>(); foreach (var p in list) byId[p.pid] = p;
            var wins = Windowed(); var net = Online(); var groups = new Dictionary<string, App>();
            foreach (var p in list)
            {
                if (p.pid == 0) continue;
                string path, key = Group(p, byId, out path); App a;
                if (!groups.TryGetValue(key, out a))
                {
                    bool sys = p.session != mySession || path.Length == 0 || key.StartsWith(windows);
                    groups[key] = a = new App { key = key, path = path, system = sys, self = key == hostKey, slow = slowed.Contains(key) };
                    string exe = path.Length > 0 ? Path.GetFileName(path) : p.name;
                    a.name = exe.Equals("svchost.exe", StringComparison.OrdinalIgnoreCase) ? "Windows services" : path.Length > 0 ? TitleOf(path, exe) : Path.GetFileNameWithoutExtension(exe);
                }
                a.procs.Add(p); a.mem += p.mem;
                Proc q; if (before.TryGetValue(p.pid, out q) && q.create == p.create) { a.cpu += (p.cpu - q.cpu) / 1e7 / dt / Environment.ProcessorCount * 100; a.io += (long)(Math.Max(0, p.io - q.io) / dt); }
                int c; if (net.TryGetValue(p.pid, out c)) a.net += c;
                double g; if (gpuBy.TryGetValue(p.pid, out g)) a.gpu += g;
                if (wins.ContainsKey(p.pid)) a.window = true;
            }
            before = byId;
            lock (gate) apps = groups;
            var pick = new HashSet<App>(groups.Values.OrderByDescending(a => a.mem).Take(24));
            foreach (var a in groups.Values.Where(x => x.window)) pick.Add(a); // (whatever is open can always be found and closed)
            foreach (var a in groups.Values.OrderByDescending(x => x.cpu).Take(12)) pick.Add(a);
            foreach (var a in groups.Values.OrderByDescending(x => x.io).Take(10)) pick.Add(a);
            foreach (var a in groups.Values.Where(x => x.net > 0).OrderByDescending(x => x.net).Take(14)) pick.Add(a);
            foreach (var a in groups.Values.Where(x => x.gpu > 0.5).OrderByDescending(x => x.gpu).Take(8)) pick.Add(a);
            o.Append(",\"count\":").Append(list.Count).Append(",\"apps\":[").Append(string.Join(",", pick.Select(a => "{\"k\":" + J(a.key) + ",\"p\":" + J(a.path) + ",\"n\":" + J(a.name) + ",\"c\":" + N(a.cpu) + ",\"m\":" + a.mem + ",\"d\":" + a.io
                + ",\"g\":" + N(Math.Min(100, a.gpu)) + ",\"i\":" + a.net + ",\"x\":" + a.procs.Count + (a.system ? ",\"sys\":1" : "") + (a.self ? ",\"self\":1" : "") + (a.window ? ",\"w\":1" : "") + (a.slow ? ",\"slow\":1" : "") + "}"))).Append("]");
        }
        else before.Clear();
        Say(o.Append("}").ToString());
    }

    static bool Same(IntPtr h, Proc p) { long c, a, b, d; return GetProcessTimes(h, out c, out a, out b, out d) && c == p.create; } // (a number can be given to another program)

    static void Command(string line)
    {
        var w = line.Split(new[] { ' ' }, 3); int n;
        if (w[0] == "rate" && int.TryParse(w[1], out n)) { rate = Math.Max(500, Math.Min(10000, n)); wake.Set(); return; }
        if (w[0] == "detail") { detail = w[1] == "1"; wake.Set(); return; }
        if (w[0] == "gpu") { gpuOn = w[1] == "1"; return; }
        string id = w.Length > 1 ? w[1] : "0";
        Action<bool, string> done = (ok, extra) => Say("{\"t\":\"r\",\"id\":" + J(id) + ",\"ok\":" + (ok ? "true" : "false") + extra + "}");
        if (w[0] == "trim") { Trim(done); return; }
        string key = w.Length > 2 ? w[2] : ""; bool on = false;
        if (w[0] == "slow") { on = key.StartsWith("1 "); key = key.Length > 2 ? key.Substring(2) : ""; }
        App a; lock (gate) apps.TryGetValue(key, out a);
        if (a == null) { done(false, ",\"error\":\"gone\""); return; }
        if (a.system || a.self) { done(false, ",\"error\":\"protected\""); return; }
        if (w[0] == "close")
        {
            var ids = new HashSet<int>(a.procs.Select(p => p.pid)); int sent = 0;
            EnumWindows((h, _) => { int pid; GetWindowThreadProcessId(h, out pid); if (ids.Contains(pid) && IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero && GetWindowTextLength(h) > 0) { PostMessage(h, 0x112, (IntPtr)0xF060, IntPtr.Zero); /* WM_SYSCOMMAND, SC_CLOSE: what the X sends, so it asks to save as usual */ sent++; } return true; }, IntPtr.Zero);
            if (sent == 0) { done(false, ",\"error\":\"window\""); return; }
            for (int i = 0; i < 25 && a.procs.Any(p => Alive(p)); i++) Thread.Sleep(200);
            int left = a.procs.Count(p => Alive(p));
            done(left == 0, ",\"left\":" + left + (left > 0 ? ",\"error\":\"open\"" : "")); return;
        }
        int okay = 0, denied = 0;
        foreach (var p in a.procs)
        {
            IntPtr h = OpenProcess(w[0] == "kill" ? 0x1001u | 0x100000u : 0x1200u, false, p.pid);
            if (h == IntPtr.Zero) { if (Marshal.GetLastWin32Error() == 5) denied++; continue; }
            try
            {
                if (!Same(h, p)) continue;
                if (w[0] == "kill") { if (TerminateProcess(h, 1)) okay++; else denied++; }
                else { var t = new THROTTLE { version = 1, control = 1, state = on ? 1u : 0u }; SetProcessInformation(h, 4, ref t, 12); if (SetPriorityClass(h, on ? 0x40u : 0x20u)) okay++; else denied++; }
            }
            finally { CloseHandle(h); }
        }
        if (w[0] == "slow" && okay > 0) { if (on) slowed.Add(key); else slowed.Remove(key); }
        done(denied == 0 || okay > 0, denied > 0 && okay == 0 ? ",\"error\":\"admin\"" : "");
        wake.Set();
    }
    static bool Alive(Proc p) { IntPtr h = OpenProcess(0x1000, false, p.pid); if (h == IntPtr.Zero) return false; try { long c, x, k, u; return GetProcessTimes(h, out c, out x, out k, out u) && c == p.create && x == 0; } finally { CloseHandle(h); } }

    static void Trim(Action<bool, string> done)
    {
        var m = new MEMORYSTATUSEX { len = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX)) }; GlobalMemoryStatusEx(ref m); ulong before0 = m.avail;
        int front; GetWindowThreadProcessId(GetForegroundWindow(), out front);
        var list = Processes(); string frontName = list.Where(p => p.pid == front).Select(p => p.name).FirstOrDefault() ?? ""; int n = 0;
        foreach (var p in list)
        {
            // Not what is in use right now (it would only stutter), and nothing small.
            if (p.session != mySession || p.mem < 20 << 20 || p.name == frontName) continue;
            IntPtr h = OpenProcess(0x1100, false, p.pid); if (h == IntPtr.Zero) continue;
            if (EmptyWorkingSet(h)) n++; CloseHandle(h);
        }
        Thread.Sleep(900); GlobalMemoryStatusEx(ref m);
        done(true, ",\"freed\":" + (long)(m.avail > before0 ? m.avail - before0 : 0) + ",\"count\":" + n);
    }

    static void Main(string[] args)
    {
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false });
        SetProcessDPIAware();
        try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.AboveNormal; } catch { } // (a busy PC is when it is looked at)
        mySession = Process.GetCurrentProcess().SessionId;
        if (args.Length > 0 && int.TryParse(args[0], out hostPid)) { var host = Processes().FirstOrDefault(p => p.pid == hostPid); if (host != null) hostKey = PathOf(host).ToLowerInvariant(); }
        OpenDisk();
        var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        new Thread(() =>
        {
            string line;
            while ((line = reader.ReadLine()) != null) { string l = line.Trim(); if (l.Length == 0) continue; ThreadPool.QueueUserWorkItem(_ => { try { Command(l); } catch { } }); }
            Environment.Exit(0);
        }) { IsBackground = true }.Start();
        var clock = Stopwatch.StartNew(); long idle0, k0, u0; GetSystemTimes(out idle0, out k0, out u0); long busy0 = k0 + u0; double at0 = 0;
        while (true)
        {
            wake.Reset();
            wake.WaitOne(rate);
            if (wake.WaitOne(0)) Thread.Sleep(350); // asked for something new: answer soon, with a little time to measure
            try { Tick(clock, ref idle0, ref busy0, ref at0); } catch (IOException) { return; } catch (Exception e) { Debug.WriteLine(e); }
        }
    }
}
