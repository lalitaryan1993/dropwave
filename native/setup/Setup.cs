// DropWave Hub's Windows installer: one window with one button, real progress, and "Open" at the end.
// It carries the NSIS installer that electron-builder makes (the "core") and runs it silently, so
// everything it does (files, shortcuts, firewall rule, right-click menu, uninstaller) stays in one place:
// build/installer.nsh. Built by scripts/build-setup.cjs with the C# compiler that is part of Windows.
//
//   (nothing)     the window, waits for Install
//   --updated     started by DropWave's updater: installs at once, then opens DropWave
//   /S            no window at all (updates on quit, scripts): everything is handed to the core as it is
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

static class Program
{
    internal static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
    internal static Stream Open(string name) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(name); }
    internal static string Text(string name) { using (var r = new StreamReader(Open(name))) return r.ReadToEnd(); }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Any(a => a.Equals("/S", StringComparison.OrdinalIgnoreCase)))
        {
            string dir = Core.TempDir();
            try { string at; if (SetupWindow.Installed(out at) != null) Core.CloseApp(at, 4000); return Core.Run(dir, RawArgs(), null); }
            catch { return 2; }
            finally { Core.Clean(dir); }
        }
        bool first;
        using (new Mutex(true, "DropWaveHubSetup", out first))
        {
            if (!first) return 0;
            new Application().Run(new SetupWindow(args.Contains("--updated")).Window);
        }
        return 0;
    }

    // The arguments exactly as typed: NSIS wants /D=C:\Some Folder last and without quotes.
    static string RawArgs()
    {
        string c = Environment.CommandLine;
        int i = c.StartsWith("\"") ? c.IndexOf('"', 1) + 1 : c.IndexOf(' ');
        return i <= 0 || i >= c.Length ? "" : c.Substring(i).Trim();
    }
}

static class Core
{
    internal static string TempDir()
    {
        string d = Path.Combine(Path.GetTempPath(), "dropwave-setup-" + Guid.NewGuid().ToString("N").Substring(0, 12));
        Directory.CreateDirectory(d);
        return d;
    }

    internal static void Clean(string d)
    {
        for (int i = 0; i < 5; i++) { try { if (Directory.Exists(d)) Directory.Delete(d, true); return; } catch { Thread.Sleep(300); } }
    }

    internal static long Size(string d)
    {
        long n = 0;
        try { foreach (var f in new DirectoryInfo(d).EnumerateFiles("*", SearchOption.AllDirectories)) { try { n += f.Length; } catch { } } } catch { }
        return n;
    }

    // Closes everything that runs from DropWave's folder, so its files can be replaced. The core's own check
    // misses DropWave when a single process of it is left, which is exactly how 1.17.0 looks when it hangs
    // while quitting. waitMs: time to leave by itself first (an update: it is quitting already).
    // Returns the name of something that would not close, or null.
    internal static string CloseApp(string target, int waitMs)
    {
        string root = Path.GetFullPath(target).TrimEnd('\\') + "\\";
        int me = Process.GetCurrentProcess().Id;
        var until = DateTime.UtcNow.AddMilliseconds(waitMs);
        var limit = until.AddSeconds(20);
        for (int round = 0; ; round++)
        {
            var left = new List<Process>();
            foreach (var p in Process.GetProcesses())
            {
                string path = null;
                try { if (p.Id > 4 && p.Id != me) path = p.MainModule.FileName; } catch { } // system processes don't tell
                if (path != null && path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) left.Add(p); else p.Dispose();
            }
            if (left.Count == 0) { if (round > 0) Thread.Sleep(400); return null; }
            if (DateTime.UtcNow > limit) return left[0].ProcessName;
            if (DateTime.UtcNow >= until)
                foreach (var p in left) { try { p.Kill(); p.WaitForExit(3000); } catch { } }
            foreach (var p in left) p.Dispose();
            Thread.Sleep(250);
        }
    }

    // Unpacks the core into dir and runs it. progress: 0..1 while the core is being written out.
    internal static int Run(string dir, string args, Action<double> progress)
    {
        string exe = Path.Combine(dir, "DropWave-Setup-core.exe");
        using (var s = Program.Open("core"))
        using (var o = File.Create(exe))
        {
            var b = new byte[1 << 20]; int n; long at = 0;
            while ((n = s.Read(b, 0, b.Length)) > 0) { o.Write(b, 0, n); at += n; if (progress != null) progress((double)at / s.Length); }
        }
        var p = new ProcessStartInfo(exe, args) { UseShellExecute = false, WorkingDirectory = dir };
        // Its own temp folder, so the window can see how far the unpacking is.
        p.EnvironmentVariables["TEMP"] = dir; p.EnvironmentVariables["TMP"] = dir;
        using (var x = Process.Start(p)) { x.WaitForExit(); return x.ExitCode; }
    }
}

class SetupWindow
{
    internal readonly Window Window;
    readonly bool updating;
#if DEMO
    const bool Demoing = true;
#else
    const bool Demoing = false;
#endif
    string target;
    bool working;
    double shown, goal;

    static readonly string[][] Slides = {
        new[] { "\uE724", "Send anything, any size", "Photos, films and folders to phones, PCs and TVs on your Wi-Fi. Pause, and go on later." },
        new[] { "\uE8EA", "Your phone on this PC", "Photos, notifications, calls and your phone\u2019s screen, right here on the desktop." },
        new[] { "\uE749", "Print and scan from the phone", "Pages go straight to this PC\u2019s printer. The phone\u2019s camera is the scanner." },
        new[] { "\uE72E", "Nothing leaves your home", "No account, no cloud, no ads. Free and open source." },
    };

    T Get<T>(string name) where T : class { return Window.FindName(name) as T; }

    internal SetupWindow(bool updated)
    {
        updating = updated;
        Window = (Window)XamlReader.Parse(Program.Text("window"));
        var icon = new BitmapImage(); icon.BeginInit(); icon.StreamSource = Program.Open("icon"); icon.CacheOption = BitmapCacheOption.OnLoad; icon.EndInit();
        Window.Icon = icon;
        foreach (var n in new[] { "Logo", "LogoSmall" }) Get<Image>(n).Source = icon;
        Get<TextBlock>("Ver").Text = "Version " + Program.Version;

        string old = Installed(out target);
        if (old != null)
        {
            bool same = old == Program.Version;
            Get<TextBlock>("Sub").Text = same ? "Version " + old + " is already on this PC. You can repair it." : "Version " + old + " is on this PC. Your settings and history stay.";
            Get<TextBlock>("GoText").Text = same ? "Repair" : "Update";
        }
        Get<TextBox>("Folder").Text = target;

        Get<Grid>("Bar").MouseLeftButtonDown += delegate { Window.DragMove(); };
        Get<Button>("Min").Click += delegate { Window.WindowState = WindowState.Minimized; };
        Get<Button>("Close").Click += delegate { Window.Close(); };
        Window.Closing += (s, e) => { if (working) e.Cancel = true; }; // half an install helps nobody
        Window.KeyDown += (s, e) => { if (e.Key == Key.Escape) Window.Close(); };
        Get<Button>("Go").Click += delegate { Start(); };
        Get<Button>("Options").Click += delegate { Toggle(); };
        Get<Button>("Change").Click += delegate { Pick(); };
        Get<Button>("Open").Click += delegate { Launch(); Window.Close(); };
        Get<Button>("Again").Click += delegate { Show("Welcome"); };
        Window.Loaded += delegate { Get<Button>("Go").Focus(); if (updating) Start(); };
        Show("Welcome");
#if DEMO
        Pictures();
#endif
    }

#if DEMO
    // setup-demo.exe --shots <folder>: saves a picture of every page, for checking the look.
    void Pictures()
    {
        var a = Environment.GetCommandLineArgs(); int at = Array.IndexOf(a, "--shots");
        if (at < 0) return;
        var steps = new Queue<KeyValuePair<double, Action>>();
        Action<double, Action> then = (s, f) => steps.Enqueue(new KeyValuePair<double, Action>(s, f));
        Action<string> shot = n => {
            var r = new RenderTargetBitmap(1200, 810, 144, 144, System.Windows.Media.PixelFormats.Pbgra32); r.Render(Window);
            var e = new PngBitmapEncoder(); e.Frames.Add(BitmapFrame.Create(r));
            using (var o = File.Create(Path.Combine(a[at + 1], "setup-" + n + ".png"))) e.Save(o);
        };
        then(1, () => { shot("welcome"); Toggle(); });
        then(1, () => { shot("options"); Start(); });
        then(6.5, () => shot("working"));
        then(7, () => { shot("done"); Get<TextBlock>("Why").Text = "Windows stopped the installation (code 2). Close DropWave if it is open, then try again."; Show("Failed"); });
        then(1, () => { shot("failed"); Window.Close(); });
        var t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(steps.Peek().Key) };
        t.Tick += delegate { var s = steps.Dequeue(); s.Value(); if (steps.Count == 0) t.Stop(); else t.Interval = TimeSpan.FromSeconds(steps.Peek().Key); };
        t.Start();
    }
#endif

    // The version that is installed now (null: none), and the folder to install into.
    internal static string Installed(out string dir)
    {
        const string un = "Uninstall DropWave.exe";
        dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "DropWave");
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            using (var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
            using (var all = hklm.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
            {
                if (all == null) continue;
                foreach (var n in all.GetSubKeyNames())
                    using (var k = all.OpenSubKey(n))
                    {
                        var cmd = k == null ? null : k.GetValue("UninstallString") as string;
                        int i = cmd == null ? -1 : cmd.IndexOf(un, StringComparison.OrdinalIgnoreCase);
                        if (i < 0) continue;
                        string path = cmd.Substring(0, i).Trim('"', ' ').TrimEnd('\\');
                        if (Directory.Exists(path)) dir = path;
                        return k.GetValue("DisplayVersion") as string ?? "?";
                    }
            }
        return null;
    }

    void Show(string page)
    {
        foreach (var n in new[] { "Welcome", "Working", "Done", "Failed" })
        {
            var g = Get<Grid>(n);
            g.Visibility = n == page ? Visibility.Visible : Visibility.Collapsed;
            if (n == page && SystemParameters.ClientAreaAnimation) g.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220)));
        }
        Get<Button>("Close").IsEnabled = page != "Working";
    }

    void Toggle()
    {
        var p = Get<Border>("Panel");
        bool open = p.Visibility != Visibility.Visible;
        p.Visibility = open ? Visibility.Visible : Visibility.Collapsed;
        Get<TextBlock>("Chevron").Text = open ? "\uE70E" : "\uE70D";
    }

    void Pick()
    {
        using (var d = new System.Windows.Forms.FolderBrowserDialog { Description = "Where should DropWave go?", SelectedPath = target })
        {
            if (d.ShowDialog() != System.Windows.Forms.DialogResult.OK) return;
            // Always a folder of its own: uninstalling removes the folder DropWave is in.
            string p = d.SelectedPath;
            if (!Path.GetFileName(p.TrimEnd('\\')).Equals("DropWave", StringComparison.OrdinalIgnoreCase)) p = Path.Combine(p, "DropWave");
            target = p; Get<TextBox>("Folder").Text = p;
        }
    }

    void Start()
    {
        if (working) return;
        working = true; shown = goal = 0;
        Get<TextBlock>("Title").Text = updating ? "Updating DropWave Hub" : "Installing DropWave Hub";
        Show("Working");
        Slide(0);
        int slide = 0;
        var slides = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
        slides.Tick += delegate { Slide(++slide % Slides.Length); };
        slides.Start();
        var tick = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(33) };
        tick.Tick += delegate { Draw(); };
        tick.Start();

        bool desktop = Get<CheckBox>("Desktop").IsChecked == true;
        var t = new Thread(() =>
        {
            string error = null;
            try { error = Demoing ? Demo() : Install(desktop); }
            catch (Exception e) { error = e.Message; }
            Window.Dispatcher.BeginInvoke((Action)(() =>
            {
                tick.Stop(); slides.Stop(); working = false;
                if (error != null) { Get<TextBlock>("Why").Text = error; Show("Failed"); return; }
                if (updating) { Launch(); Window.Close(); return; }
                Show("Done"); Get<Button>("Open").Focus();
            }));
        });
        t.IsBackground = true;
        t.Start();
    }

    string Demo()
    {
        for (int i = 0; i <= 100; i++) { Step(i / 100.0, i < 12 ? "Getting ready" : i < 70 ? "Unpacking" : i < 92 ? "Copying files" : "Finishing"); Thread.Sleep(90); }
        return null;
    }

    void Step(double to, string what)
    {
        Window.Dispatcher.BeginInvoke((Action)(() => { goal = Math.Max(goal, Math.Min(1, to)); Get<TextBlock>("Stage").Text = what; }));
    }

    // 0-12 %: the core is written out. 12-70 %: it unpacks into its temp folder. 70-95 %: files go to their place.
    string Install(bool desktop)
    {
        string dir = Core.TempDir();
        long total = long.Parse(Program.Text("size").Trim());
        bool running = false;
        int code = -1;
        Exception broke = null;
        string open = null;
        string args = "/S" + (updating ? " --updated" : "") + (desktop ? "" : " --no-desktop-shortcut") + " /D=" + target;
        var run = new Thread(() =>
        {
            try { Step(0.01, "Closing DropWave"); open = Core.CloseApp(target, updating ? 4000 : 0); if (open != null) return; code = Core.Run(dir, args, p => { Step(p * 0.12, "Getting ready"); if (p >= 1) running = true; }); }
            catch (Exception e) { broke = e; }
        });
        run.IsBackground = true;
        run.Start();
        long packed = 0, before = -1;
        while (!run.Join(250))
        {
            if (!running) continue;
            if (packed == 0) packed = new FileInfo(Path.Combine(dir, "DropWave-Setup-core.exe")).Length;
            double part = Math.Min(1, Math.Max(0, Core.Size(dir) - packed) / (double)total);
            if (part < 0.97 && before < 0) { Step(0.12 + part * 0.58, "Unpacking"); continue; }
            long there = Core.Size(target);
            if (before < 0) before = there < total * 0.9 ? there : 0;
            double copied = Math.Min(1, Math.Max(0, there - before) / (double)Math.Max(1, total - before));
            Step(0.70 + copied * 0.25, copied < 0.98 ? "Copying files" : "Finishing");
        }
        Core.Clean(dir);
        if (broke != null) return broke.Message;
        if (open != null) return open + " is still running and could not be closed. Restart the PC, then install again.";
        if (code != 0) return "Windows stopped the installation (code " + code + "). Close DropWave if it is open, then try again.";
        if (!File.Exists(Path.Combine(target, "DropWave.exe"))) return "The files did not arrive in " + target + ". Your antivirus may have stopped them.";
        Step(1, "Ready");
        Thread.Sleep(450);
        return null;
    }

    void Draw()
    {
        shown += (goal - shown) * 0.12;
        double v = Math.Min(1, shown);
        Get<Border>("Fill").Width = Math.Max(8, v * Get<Border>("Track").ActualWidth);
        Get<TextBlock>("Pct").Text = Math.Round(v * 100) + "%";
    }

    void Slide(int i)
    {
        Get<TextBlock>("SlideIcon").Text = Slides[i][0];
        Get<TextBlock>("SlideTitle").Text = Slides[i][1];
        Get<TextBlock>("SlideText").Text = Slides[i][2];
        if (SystemParameters.ClientAreaAnimation) Get<StackPanel>("SlideBox").BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(350)));
        var dots = Get<StackPanel>("Dots");
        for (int k = 0; k < dots.Children.Count; k++) dots.Children[k].Opacity = k == i ? 1 : 0.25;
    }

    // Through Explorer, so DropWave runs as the person and not as administrator (drag and drop would not work).
    void Launch()
    {
        if (Demoing) return;
        try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + Path.Combine(target, "DropWave.exe") + "\"") { UseShellExecute = false }); } catch { }
    }
}
