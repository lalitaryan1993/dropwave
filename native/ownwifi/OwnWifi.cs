// DropWave's own Wi-Fi: lets a phone connect straight to this PC when there is no router.
// Uses a Wi-Fi Direct group that ordinary phones join like any Wi-Fi ("legacy" mode), so it needs no
// internet, no network and no administrator (Windows' Mobile hotspot refuses to start without a network).
//   DropWaveWifi.exe <name> <password>
// Prints one line per change:  started <ip> | joined <count> | left <count> | error <reason>
// Stops when its input closes, so it can never outlive DropWave.
using System;
using System.Collections.Generic;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;
using Windows.Devices.Enumeration;
using Windows.Devices.WiFiDirect;
using Windows.Security.Credentials;

static class OwnWifi
{
    static readonly object Gate = new object();
    static readonly Dictionary<string, WiFiDirectDevice> Joined = new Dictionary<string, WiFiDirectDevice>();
    static WiFiDirectAdvertisementPublisher pub;
    static WiFiDirectConnectionListener listener;

    static void Say(string s) { lock (Gate) { Console.Out.WriteLine(s); Console.Out.Flush(); } }

    static HashSet<string> Addresses()
    {
        var all = new HashSet<string>();
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            foreach (var a in n.GetIPProperties().UnicastAddresses)
                if (a.Address.AddressFamily == AddressFamily.InterNetwork && n.OperationalStatus == OperationalStatus.Up) all.Add(n.Id + "|" + n.Description + "|" + a.Address);
        return all;
    }

    // The group's own address: on the "Microsoft Wi-Fi Direct Virtual Adapter", never a 169.254 one.
    static string GroupIp()
    {
        foreach (var s in Addresses())
        {
            var p = s.Split('|');
            if (p[1].IndexOf("Wi-Fi Direct Virtual", StringComparison.OrdinalIgnoreCase) >= 0 && !p[2].StartsWith("169.254.")) return p[2];
        }
        return null;
    }

    static void OnRequest(WiFiDirectConnectionListener l, WiFiDirectConnectionRequestedEventArgs e)
    {
        try
        {
            var info = e.GetConnectionRequest().DeviceInformation;
            var op = WiFiDirectDevice.FromIdAsync(info.Id);
            op.Completed = (o, st) =>
            {
                try
                {
                    var d = o.GetResults();
                    if (d == null) return;
                    int n;
                    lock (Gate) { Joined[d.DeviceId] = d; n = Joined.Count; }
                    d.ConnectionStatusChanged += (x, _) =>
                    {
                        if (x.ConnectionStatus != WiFiDirectConnectionStatus.Disconnected) return;
                        int left;
                        lock (Gate) { Joined.Remove(x.DeviceId); left = Joined.Count; }
                        Say("left " + left);
                    };
                    Say("joined " + n);
                }
                catch (Exception ex) { Say("note " + ex.Message.Replace("\r", " ").Replace("\n", " ")); }
            };
        }
        catch (Exception ex) { Say("note " + ex.Message.Replace("\r", " ").Replace("\n", " ")); }
    }

    static int Main(string[] a)
    {
        if (a.Length < 2 || a[1].Length < 8) { Say("error usage"); return 2; }
        var done = new ManualResetEvent(false);
        var code = 0;
        try
        {
            listener = new WiFiDirectConnectionListener(); // without one, Windows turns every phone away
            listener.ConnectionRequested += OnRequest;
            pub = new WiFiDirectAdvertisementPublisher();
            pub.Advertisement.IsAutonomousGroupOwnerEnabled = true;
            pub.Advertisement.LegacySettings.IsEnabled = true;
            pub.Advertisement.LegacySettings.Ssid = a[0];
            pub.Advertisement.LegacySettings.Passphrase = new PasswordCredential { Password = a[1] };
            pub.StatusChanged += (p, e) =>
            {
                if (e.Status == WiFiDirectAdvertisementPublisherStatus.Started)
                    ThreadPool.QueueUserWorkItem(_ =>
                    {
                        for (var i = 0; i < 60; i++) { var ip = GroupIp(); if (ip != null) { Say("started " + ip); return; } Thread.Sleep(250); }
                        Say("error address"); code = 1; done.Set();
                    });
                else if (e.Status == WiFiDirectAdvertisementPublisherStatus.Aborted)
                {
                    // RadioNotAvailable: Wi-Fi is off or there is no adapter. ResourceInUse: another app has it.
                    Say("error " + e.Error); code = 1; done.Set();
                }
            };
            pub.Start();
            var input = new Thread(() => { try { while (Console.In.ReadLine() != null) { } } catch { } done.Set(); });
            input.IsBackground = true; input.Start();
            done.WaitOne();
        }
        catch (Exception ex) { Say("error " + ex.Message.Replace("\r", " ").Replace("\n", " ")); code = 1; }
        try { if (pub != null) pub.Stop(); } catch { }
        Thread.Sleep(300);
        return code;
    }
}
