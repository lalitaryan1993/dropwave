// What takes the space on a drive: every folder's real size, then only the large ones as a tree (JSON). Reads names and sizes, never contents.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Space
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)]
    struct FOUND { public uint attr; public long made, used, changed; public uint high, low, tag, r1; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string alt; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileEx(string p, int info, out FOUND f, int op, IntPtr filter, int flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool FindNextFile(IntPtr h, out FOUND f);
    [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetCompressedFileSize(string p, out uint high);

    class Dir { public Dir up; public string name; public long size, changed; public int files, waiting = 1; public List<Dir> dirs; public List<Big> big; }
    class Big { public string name; public long size, changed; }
    const long Keep = 50L << 20;
    static long files, bytes, shut; static int open; static string at = "";
    static readonly Stack<Dir> todo = new Stack<Dir>();

    static string PathOf(Dir d) { var s = new Stack<string>(); for (; d != null; d = d.up) s.Push(d.name); return string.Join("\\", s); }
    /** A folder is done when it and all below it are: then its size goes to the one above. */
    static void Done(Dir d)
    {
        while (d != null && Interlocked.Decrement(ref d.waiting) == 0)
        {
            if (d.dirs != null) d.dirs.RemoveAll(x => x.size < Keep);
            Dir up = d.up; if (up != null) lock (up) { up.size += d.size; up.files += d.files; if (d.changed > up.changed) up.changed = d.changed; }
            d = up;
        }
    }
    static void Look(Dir d)
    {
        string path = PathOf(d); at = path; FOUND f; IntPtr h = FindFirstFileEx(@"\\?\" + path + @"\*", 1, out f, 0, IntPtr.Zero, 2);
        if (h == new IntPtr(-1)) { if (Marshal.GetLastWin32Error() == 5) Interlocked.Increment(ref shut); Done(d); return; }
        long size = 0, last = 0; int n = 0; var below = new List<Dir>();
        do
        {
            if (f.name == "." || f.name == "..") continue;
            if ((f.attr & 0x10) != 0) { if ((f.attr & 0x400) == 0) below.Add(new Dir { up = d, name = f.name }); continue; } // (a link's contents are counted where they really are)
            long s = ((long)f.high << 32) | f.low; n++;
            if ((f.attr & 0x441000) != 0) s = 0; // a cloud file that isn't on this PC
            else if ((f.attr & 0xA00) != 0) { uint hi, lo = GetCompressedFileSize(@"\\?\" + path + "\\" + f.name, out hi); if (lo != 0xFFFFFFFF || Marshal.GetLastWin32Error() == 0) s = ((long)hi << 32) | lo; }
            size += s; if (f.changed > last) last = f.changed;
            if (s >= Keep) { if (d.big == null) d.big = new List<Big>(); d.big.Add(new Big { name = f.name, size = s, changed = f.changed }); }
        } while (FindNextFile(h, out f));
        FindClose(h);
        lock (d) { d.size += size; d.files += n; if (last > d.changed) d.changed = last; d.dirs = below; d.waiting += below.Count; }
        Interlocked.Add(ref files, n); Interlocked.Add(ref bytes, size);
        if (below.Count > 0) lock (todo) { open += below.Count; foreach (var b in below) todo.Push(b); Monitor.PulseAll(todo); }
        Done(d);
    }
    static void Work()
    {
        while (true)
        {
            Dir d; lock (todo) { while (todo.Count == 0) { if (open == 0) return; Monitor.Wait(todo); } d = todo.Pop(); }
            try { Look(d); } catch { Done(d); }
            lock (todo) if (--open == 0) Monitor.PulseAll(todo);
        }
    }
    static long Unix(long t) { return t <= 0 ? 0 : t / 10000000 - 11644473600; }
    static void Tell(StringBuilder o, Dir d, int depth, Func<string, string> j)
    {
        o.Append("{\"n\":").Append(j(d.name)).Append(",\"s\":").Append(d.size).Append(",\"f\":").Append(d.files).Append(",\"t\":").Append(Unix(d.changed)).Append(",\"c\":["); bool first = true;
        if (depth < 12) foreach (var x in (d.dirs ?? new List<Dir>()).OrderByDescending(x => x.size).Take(60)) { if (!first) o.Append(','); first = false; Tell(o, x, depth + 1, j); }
        foreach (var b in (d.big ?? new List<Big>()).OrderByDescending(x => x.size).Take(60)) { if (!first) o.Append(','); first = false; o.Append("{\"n\":").Append(j(b.name)).Append(",\"s\":").Append(b.size).Append(",\"t\":").Append(Unix(b.changed)).Append('}'); }
        o.Append("]}");
    }
    public static int Run(string root, Action<string> say, Func<string, string> j)
    {
        root = Path.GetFullPath(root).TrimEnd('\\'); if (!Directory.Exists(root + "\\")) { say("{\"ok\":false,\"error\":\"gone\"}"); return 0; }
        try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }
        new Thread(() => { while (Console.In.ReadLine() != null) { } Environment.Exit(0); }) { IsBackground = true }.Start(); // stops with the page
        var top = new Dir { name = root }; todo.Push(top); open = 1; var clock = Stopwatch.StartNew();
        var all = Enumerable.Range(0, 4).Select(_ => new Thread(Work) { IsBackground = true }).ToList(); all.ForEach(t => t.Start());
        while (all.Any(t => t.IsAlive)) { say("{\"t\":\"p\",\"files\":" + Interlocked.Read(ref files) + ",\"bytes\":" + Interlocked.Read(ref bytes) + ",\"at\":" + j(at) + "}"); all.ForEach(t => t.Join(100)); }
        var o = new StringBuilder("{\"t\":\"done\",\"ok\":true,\"ms\":").Append(clock.ElapsedMilliseconds).Append(",\"shut\":").Append(shut).Append(",\"tree\":"); Tell(o, top, 0, j); say(o.Append('}').ToString());
        return 0;
    }
}
