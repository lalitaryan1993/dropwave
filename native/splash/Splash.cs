// The start screen: logo and a moving bar, up in a moment while DropWave loads (its own windows need
// Chromium's helper processes first, which takes many seconds on a PC whose antivirus checks each one).
// main.cjs starts it and closes it by closing its stdin; it also ends when DropWave ends, or after 40 s.
// Splash.exe <light|dark> [picture.png: save what it looks like and leave]
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

class Splash : Form
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int n);

    readonly Image logo = Image.FromStream(Assembly.GetExecutingAssembly().GetManifestResourceStream("icon"));
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly bool dark;
    readonly float k;

    Splash(bool dark)
    {
        this.dark = dark;
        using (var g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
        Text = "DropWave Hub"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; DoubleBuffered = true;
        StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size((int)(420 * k), (int)(270 * k));
        BackColor = dark ? Color.FromArgb(11, 13, 20) : Color.White;
        var t = new System.Windows.Forms.Timer { Interval = 16 };
        t.Tick += delegate { Invalidate(new Rectangle(0, (int)(210 * k), Width, (int)(30 * k))); if (clock.Elapsed.TotalSeconds > 40) Close(); };
        t.Start();
    }

    protected override bool ShowWithoutActivation { get { return true; } }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); int round = 2; DwmSetWindowAttribute(Handle, 33, ref round, 4); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.ScaleTransform(k, k);
        g.DrawImage(logo, 170, 44, 80, 80);
        using (var f = new Font("Segoe UI", 22, FontStyle.Bold, GraphicsUnit.Pixel)) using (var b = new SolidBrush(dark ? Color.White : Color.FromArgb(21, 24, 39)))
        using (var c = new StringFormat { Alignment = StringAlignment.Center }) g.DrawString("DropWave Hub", f, b, new RectangleF(0, 142, 420, 40), c);
        double p = clock.ElapsedMilliseconds % 1400 / 1400.0; p = p * p * (3 - 2 * p);
        using (var track = Pill(120, 220, 180, 4)) using (var b = new SolidBrush(dark ? Color.FromArgb(38, 43, 60) : Color.FromArgb(226, 229, 238)))
        {
            g.FillPath(b, track); g.SetClip(track);
            using (var bar = Pill(60 + (float)p * 240, 220, 60, 4)) using (var v = new SolidBrush(Color.FromArgb(123, 107, 255))) g.FillPath(v, bar);
        }
    }

    static GraphicsPath Pill(float x, float y, float w, float h)
    {
        var p = new GraphicsPath(); p.AddArc(x, y, h, h, 90, 180); p.AddArc(x + w - h, y, h, h, 270, 180); p.CloseFigure(); return p;
    }

    [STAThread]
    static void Main(string[] a)
    {
        SetProcessDPIAware();
        var s = new Splash(a.Length == 0 || a[0] != "light");
        if (a.Length > 1) { using (var b = new Bitmap(s.ClientSize.Width, s.ClientSize.Height)) { Thread.Sleep(500); s.DrawToBitmap(b, s.ClientRectangle); b.Save(a[1]); } return; }
        s.Shown += delegate
        {
            Console.Out.WriteLine("shown"); Console.Out.Flush();
            var t = new Thread(() => { try { while (Console.In.Read() >= 0) { } } catch { } try { s.BeginInvoke((Action)s.Close); } catch { } }); t.IsBackground = true; t.Start();
        };
        Application.Run(s);
    }
}
