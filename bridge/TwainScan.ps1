# FilmLab TWAIN helper — drives scanner drivers like Canon ScanGear directly, including the
# film backlight (transparency unit). TWAIN drivers are 32-bit, so the bridge runs this
# script in 32-bit PowerShell. Prints one line of JSON.
param(
  [switch]$List,
  [switch]$Caps,
  [string]$Source = '',
  [string]$Out = '',
  [double]$Dpi = 300,
  [int]$Depth = 24,
  [ValidateSet('transmissive', 'reflective')][string]$Light = 'transmissive',
  [string]$Region = '',
  [switch]$ShowUI
)
$ErrorActionPreference = 'Stop'

function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 5)) }

if ([IntPtr]::Size -ne 4) { Out-Json @{ ok = $false; error = 'TwainScan.ps1 must run in 32-bit PowerShell (SysWOW64).' }; exit 1 }

$code = @'
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace FilmLabTwain {
  [StructLayout(LayoutKind.Sequential, Pack = 2, CharSet = CharSet.Ansi)]
  public struct TwVersion { public ushort MajorNum; public ushort MinorNum; public ushort Language; public ushort Country; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 34)] public string Info; }
  [StructLayout(LayoutKind.Sequential, Pack = 2, CharSet = CharSet.Ansi)]
  public class TwIdentity {
    public uint Id; public TwVersion Version; public ushort ProtocolMajor; public ushort ProtocolMinor; public uint SupportedGroups;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 34)] public string Manufacturer;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 34)] public string ProductFamily;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 34)] public string ProductName;
  }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwUserInterface { public ushort ShowUI; public ushort ModalUI; public IntPtr hParent; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwEvent { public IntPtr EventPtr; public ushort Message; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwPendingXfers { public ushort Count; public uint EOJ; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwFix32 {
    public short Whole; public ushort Frac;
    public double Value() { return Whole + Frac / 65536.0; }
    public static TwFix32 From(double v) { TwFix32 f; int x = (int)Math.Round(v * 65536.0); f.Whole = (short)(x >> 16); f.Frac = (ushort)(x & 0xFFFF); return f; }
  }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwImageInfo {
    public TwFix32 XRes; public TwFix32 YRes; public int Width; public int Length; public short Spp;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 8)] public short[] Bps;
    public short BitsPerPixel; public ushort Planar; public short PixelType; public ushort Compression;
  }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwFrame { public TwFix32 Left; public TwFix32 Top; public TwFix32 Right; public TwFix32 Bottom; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwImageLayout { public TwFrame Frame; public uint DocumentNumber; public uint PageNumber; public uint FrameNumber; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwSetupMemXfer { public uint MinBufSize; public uint MaxBufSize; public uint Preferred; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwMemory { public uint Flags; public uint Length; public IntPtr TheMem; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwImageMemXfer { public ushort Compression; public uint BytesPerRow; public uint Columns; public uint Rows; public uint XOffset; public uint YOffset; public uint BytesWritten; public TwMemory Memory; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwCapability { public ushort Cap; public ushort ConType; public IntPtr hContainer; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] public struct TwStatus { public ushort ConditionCode; public ushort Reserved; }
  [StructLayout(LayoutKind.Sequential)] public struct WinMsg { public IntPtr hwnd; public int message; public IntPtr wParam; public IntPtr lParam; public int time; public int x; public int y; }

  public static class N {
    const string D = "twain_32.dll";
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Parent([In, Out] TwIdentity o, IntPtr z, uint dg, ushort dat, ushort msg, ref IntPtr hwnd);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Ident([In, Out] TwIdentity o, IntPtr z, uint dg, ushort dat, ushort msg, [In, Out] TwIdentity ds);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort DsmStatus([In, Out] TwIdentity o, IntPtr z, uint dg, ushort dat, ushort msg, ref TwStatus s);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Cap([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwCapability c);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort UI([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwUserInterface u);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Event([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwEvent e);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Pending([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwPendingXfers p);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Info([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwImageInfo i);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Layout([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwImageLayout l);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Setup([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwSetupMemXfer s);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Mem([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwImageMemXfer m);
    [DllImport(D, EntryPoint = "DSM_Entry")] public static extern ushort Status([In, Out] TwIdentity o, [In, Out] TwIdentity ds, uint dg, ushort dat, ushort msg, ref TwStatus s);
    [DllImport("kernel32.dll")] public static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
    [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h);
    [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h);
    [DllImport("kernel32.dll")] public static extern IntPtr GlobalFree(IntPtr h);
  }

  public static class W {
    delegate bool EP(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
    public static bool RaiseScanGear() {
      int me = System.Diagnostics.Process.GetCurrentProcess().Id;
      bool found = false;
      EnumWindows(delegate (IntPtr h, IntPtr l) {
        int p; GetWindowThreadProcessId(h, out p);
        if (p != me || !IsWindowVisible(h)) return true;
        StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        if (sb.ToString().StartsWith("ScanGear")) {
          ShowWindow(h, 9);
          SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 3);
          SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 3);
          SetForegroundWindow(h);
          found = true;
        }
        return true;
      }, IntPtr.Zero);
      return found;
    }
  }

  public class Twain : IMessageFilter {
    const uint DG_CONTROL = 1, DG_IMAGE = 2;
    TwIdentity app, ds;
    IntPtr hwnd, msgPtr;
    Form form;
    bool dsmOpen, dsOpen, enabled;
    public List<string> Notes = new List<string>();
    string error;
    bool cancelled;
    byte[] data; int imgW, imgH, imgSpp, imgBits; double imgDpi;

    public Twain() {
      form = new Form();
      form.ShowInTaskbar = false;
      form.Text = "FilmLab";
      hwnd = form.Handle;
      msgPtr = Marshal.AllocHGlobal(64);
      app = new TwIdentity();
      app.Version.MajorNum = 1; app.Version.MinorNum = 0; app.Version.Language = 13; app.Version.Country = 1; app.Version.Info = "1.0";
      app.ProtocolMajor = 1; app.ProtocolMinor = 9; app.SupportedGroups = 3;
      app.Manufacturer = "FilmLab"; app.ProductFamily = "FilmLab"; app.ProductName = "FilmLab Scanner Bridge";
      ushort rc = N.Parent(app, IntPtr.Zero, DG_CONTROL, 4, 0x301, ref hwnd);
      if (rc != 0) throw new Exception("Could not start TWAIN (twain_32.dll). rc=" + rc);
      dsmOpen = true;
    }

    public List<string> Sources() {
      List<string> list = new List<string>();
      TwIdentity id = new TwIdentity();
      ushort rc = N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 4, id);
      while (rc == 0) { list.Add(id.ProductName); id = new TwIdentity(); rc = N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 5, id); }
      return list;
    }

    public void Open(string name) {
      TwIdentity id = new TwIdentity();
      TwIdentity found = null, fallback = null;
      ushort rc = N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 4, id);
      while (rc == 0) {
        if (name.Length > 0 && id.ProductName.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0) { found = id; break; }
        if (fallback == null && id.ProductName.IndexOf("WIA", StringComparison.OrdinalIgnoreCase) < 0) fallback = id;
        id = new TwIdentity();
        rc = N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 5, id);
      }
      ds = found ?? fallback;
      if (ds == null) throw new Exception("No TWAIN scanner driver found" + (name.Length > 0 ? " matching '" + name + "'" : "") + ".");
      rc = N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 0x401, ds);
      if (rc != 0) throw new Exception("Could not open the scanner driver '" + ds.ProductName + "'. Is the scanner on and not used by another program? " + Cond(true));
      dsOpen = true;
    }

    string Cond(bool dsm) {
      TwStatus s = new TwStatus();
      if (dsm || ds == null) N.DsmStatus(app, IntPtr.Zero, DG_CONTROL, 8, 1, ref s); else N.Status(app, ds, DG_CONTROL, 8, 1, ref s);
      return "(TWAIN condition " + s.ConditionCode + ")";
    }

    public bool SetOne(ushort cap, ushort type, uint val) {
      IntPtr h = N.GlobalAlloc(0x42, (UIntPtr)8);
      IntPtr p = N.GlobalLock(h);
      Marshal.WriteInt16(p, 0, (short)type);
      Marshal.WriteInt32(p, 2, (int)val);
      N.GlobalUnlock(h);
      TwCapability c = new TwCapability(); c.Cap = cap; c.ConType = 5; c.hContainer = h;
      ushort rc = N.Cap(app, ds, DG_CONTROL, 1, 6, ref c);
      N.GlobalFree(h);
      return rc == 0;
    }
    static uint Fix(double v) { TwFix32 f = TwFix32.From(v); return (uint)(ushort)f.Whole | ((uint)f.Frac << 16); }

    static double ReadVal(IntPtr p, int off, ushort t) {
      switch (t) {
        case 7: { short w = Marshal.ReadInt16(p, off); ushort fr = (ushort)Marshal.ReadInt16(p, off + 2); return w + fr / 65536.0; }
        case 0: return (sbyte)Marshal.ReadByte(p, off);
        case 3: return Marshal.ReadByte(p, off);
        case 1: return Marshal.ReadInt16(p, off);
        case 4: case 6: return (ushort)Marshal.ReadInt16(p, off);
        case 2: return Marshal.ReadInt32(p, off);
        default: return (uint)Marshal.ReadInt32(p, off);
      }
    }
    static int Size(ushort t) { switch (t) { case 0: case 3: return 1; case 1: case 4: case 6: return 2; default: return 4; } }

    // Returns all allowed values (enumeration), {min,max} (range) or {value}.
    public double[] GetCap(ushort cap) { return GetCapMsg(cap, 1); }
    public double[] GetCapMsg(ushort cap, ushort msg) {
      TwCapability c = new TwCapability(); c.Cap = cap; c.ConType = 0xFFFF;
      if (N.Cap(app, ds, DG_CONTROL, 1, msg, ref c) != 0 || c.hContainer == IntPtr.Zero) return null;
      IntPtr p = N.GlobalLock(c.hContainer);
      double[] res;
      try {
        ushort t = (ushort)Marshal.ReadInt16(p, 0);
        if (c.ConType == 6) res = new double[] { ReadVal(p, 2, t), ReadVal(p, 6, t) };
        else if (c.ConType == 3) {
          int n = Marshal.ReadInt32(p, 2);
          res = new double[n];
          for (int i = 0; i < n; i++) res[i] = ReadVal(p, 6 + i * Size(t), t);
        }
        else if (c.ConType == 4) {
          int n = Marshal.ReadInt32(p, 2);
          res = new double[n];
          for (int i = 0; i < n; i++) res[i] = ReadVal(p, 14 + i * Size(t), t);
        } else res = new double[] { ReadVal(p, 2, t) };
      } finally { N.GlobalUnlock(c.hContainer); N.GlobalFree(c.hContainer); }
      return res;
    }

    public string DumpCaps() {
      StringBuilder sb = new StringBuilder();
      double[] caps = GetCap(0x1005);
      if (caps == null) return "no CAP_SUPPORTEDCAPS";
      foreach (double cd in caps) {
        ushort cap = (ushort)cd;
        TwCapability c = new TwCapability(); c.Cap = cap; c.ConType = 0xFFFF;
        string desc = "?";
        if (N.Cap(app, ds, DG_CONTROL, 1, 1, ref c) == 0 && c.hContainer != IntPtr.Zero) {
          IntPtr p = N.GlobalLock(c.hContainer);
          ushort ty = (ushort)Marshal.ReadInt16(p, 0);
          N.GlobalUnlock(c.hContainer); N.GlobalFree(c.hContainer);
          double[] v = GetCap(cap);
          desc = "con=" + c.ConType + " type=" + ty + " vals=" + (v == null ? "-" : string.Join(",", Array.ConvertAll(v, x => x.ToString("0.###"))));
        }
        sb.AppendLine(string.Format("0x{0:X4} {1}", cap, desc));
      }
      return sb.ToString();
    }

    public string Scan(string outPath, bool transmissive, double dpi, int depth, double[] region, bool showUI) {
      double[] lp = GetCap(0x1130);
      if (lp != null) Notes.Add("lightpaths=" + string.Join("/", Array.ConvertAll(lp, x => x.ToString())));
      bool lpOk = SetOne(0x1130, 4, transmissive ? 1u : 0u);
      Notes.Add("lightpath " + (transmissive ? "transmissive" : "reflective") + (lpOk ? " set" : " NOT set"));
      if (transmissive && !lpOk && !showUI) { showUI = true; Notes.Add("driver needs its own window for film"); }
      outBase = outPath;
      if (transmissive) { if (SetOne(0x1167, 4, 0)) Notes.Add("filmtype positive"); }
      SetOne(0x0102, 4, 0);
      bool gray = depth == 8 || depth == 16;
      SetOne(0x0101, 4, gray ? 1u : 2u);
      int bps = (depth == 48 || depth == 16) ? 16 : 8;
      // Standard drivers want bits per channel (16), Canon wants bits per pixel (48).
      double[] bdAllowed = GetCap(0x112B);
      bool perPixel = bdAllowed != null && Array.Exists(bdAllowed, v => v == 24 || v == 48);
      if (!SetOne(0x112B, 4, perPixel ? (uint)(gray ? bps : depth) : (uint)bps)) Notes.Add("bitdepth " + depth + " refused");
      double[] res = GetCap(0x1118);
      if (res != null) Notes.Add("xres=" + string.Join("/", Array.ConvertAll(res, x => x.ToString())));
      if (!SetOne(0x1118, 7, Fix(dpi)) || !SetOne(0x1119, 7, Fix(dpi))) {
        // choose the nearest allowed resolution
        if (res != null && res.Length > 0) {
          double best = res[0];
          if (res.Length == 2 && res[1] > res[0]) best = Math.Max(res[0], Math.Min(res[1], dpi));
          else foreach (double r in res) if (Math.Abs(r - dpi) < Math.Abs(best - dpi)) best = r;
          SetOne(0x1118, 7, Fix(best)); SetOne(0x1119, 7, Fix(best));
          Notes.Add("dpi adjusted to " + best);
        }
      }
      SetOne(0x0103, 4, 2);   // memory transfer (keeps 16-bit data)
      SetOne(0x0001, 1, showUI ? 0xFFFFu : 1u);   // driver window: as many frames as you select
      SetOne(0x100B, 6, 1);   // show progress indicator

      TwImageLayout lay = new TwImageLayout();
      N.Layout(app, ds, DG_IMAGE, 0x0102, 7, ref lay);           // reset to the full area of this light path
      if (N.Layout(app, ds, DG_IMAGE, 0x0102, 1, ref lay) == 0) {
        double L = lay.Frame.Left.Value(), T = lay.Frame.Top.Value(), R = lay.Frame.Right.Value(), B = lay.Frame.Bottom.Value();
        Notes.Add(string.Format("area {0:0.###},{1:0.###} - {2:0.###},{3:0.###} in", L, T, R, B));
        if (region != null) {
          TwImageLayout nl = lay;
          nl.Frame.Left = TwFix32.From(L + region[0] * (R - L));
          nl.Frame.Top = TwFix32.From(T + region[1] * (B - T));
          nl.Frame.Right = TwFix32.From(L + (region[0] + region[2]) * (R - L));
          nl.Frame.Bottom = TwFix32.From(T + (region[1] + region[3]) * (B - T));
          ushort lrc = N.Layout(app, ds, DG_IMAGE, 0x0102, 6, ref nl);
          Notes.Add("region " + (lrc == 0 || lrc == 2 ? "set" : "refused"));
        }
      }

      TwUserInterface ui = new TwUserInterface(); ui.ShowUI = (ushort)(showUI ? 1 : 0); ui.ModalUI = 1; ui.hParent = hwnd;
      ushort rc = N.UI(app, ds, DG_CONTROL, 9, 0x502, ref ui);
      if (rc != 0) throw new Exception("The scanner driver would not start scanning " + Cond(false));
      enabled = true;
      Application.AddMessageFilter(this);
      if (showUI) {
        // ScanGear tends to open behind the browser: bring it to the front a few times
        int tries = 0;
        Timer ft = new Timer(); ft.Interval = 400;
        ft.Tick += delegate { if (++tries > 25) { ft.Stop(); return; } if (W.RaiseScanGear()) { if (tries > 3) ft.Stop(); } };
        ft.Start();
      }
      Timer t = new Timer(); t.Interval = 45 * 60 * 1000; t.Tick += delegate { error = "Timed out waiting for the scanner."; Finish(); }; t.Start();
      Application.Run();
      t.Stop();
      if (error != null && Files.Count == 0) throw new Exception(error);
      if (Files.Count == 0) throw new Exception(cancelled ? "Scan cancelled." : "No image was received from the scanner.");
      return string.Format("{0} image(s), last {1}x{2} {3}x{4}-bit", Files.Count, imgW, imgH, imgSpp, imgBits);
    }
    public List<string> Files = new List<string>();
    string outBase;

    void TransferAll() {
      for (int guard = 0; guard < 100; guard++) {
        int left = TransferOne();
        if (cancelled || data == null) break;
        string path = Files.Count == 0 ? outBase : Path.Combine(Path.GetDirectoryName(outBase), Path.GetFileNameWithoutExtension(outBase) + "_" + (Files.Count + 1) + ".tif");
        WriteTiff(path, data, imgW, imgH, imgSpp, imgBits, imgDpi);
        Files.Add(path);
        data = null;
        if (left == 0) break;
      }
    }

    public bool PreFilterMessage(ref Message m) {
      if (!enabled) return false;
      WinMsg wm = new WinMsg(); wm.hwnd = m.HWnd; wm.message = m.Msg; wm.wParam = m.WParam; wm.lParam = m.LParam;
      Marshal.StructureToPtr(wm, msgPtr, false);
      TwEvent ev = new TwEvent(); ev.EventPtr = msgPtr;
      ushort rc = N.Event(app, ds, DG_CONTROL, 2, 0x601, ref ev);
      if (rc == 5) return false;
      if (ev.Message == 0x101) { try { TransferAll(); } catch (Exception e) { error = e.Message; } Finish(); }
      else if (ev.Message == 0x102) { cancelled = true; Finish(); }
      return true;
    }

    void Finish() {
      if (enabled) {
        TwUserInterface ui = new TwUserInterface(); ui.hParent = hwnd;
        N.UI(app, ds, DG_CONTROL, 9, 0x501, ref ui);
        enabled = false;
      }
      Application.RemoveMessageFilter(this);
      Application.ExitThread();
    }

    // Transfers one image; returns how many more are pending.
    int TransferOne() {
      int pending = 0;
      TwImageInfo info = new TwImageInfo(); info.Bps = new short[8];
      if (N.Info(app, ds, DG_IMAGE, 0x0101, 1, ref info) != 0) throw new Exception("Could not read image info " + Cond(false));
      imgSpp = info.Spp; imgBits = info.Bps[0]; imgW = info.Width; imgDpi = info.XRes.Value();
      if (imgBits != 8 && imgBits != 16) throw new Exception("Unsupported bit depth from scanner: " + imgBits);
      TwSetupMemXfer su = new TwSetupMemXfer();
      N.Setup(app, ds, DG_CONTROL, 6, 1, ref su);
      uint size = su.Preferred;
      if (size == 0 || size == 0xFFFFFFFF) size = su.MaxBufSize;
      if (size == 0 || size == 0xFFFFFFFF || size > 64u * 1024 * 1024) size = 4u * 1024 * 1024;
      if (size < su.MinBufSize) size = su.MinBufSize;
      IntPtr buf = Marshal.AllocHGlobal((int)size);
      int rowBytes = (imgW * imgSpp * imgBits + 7) / 8;
      MemoryStream ms = new MemoryStream(info.Length > 0 ? info.Length * rowBytes : 16 * 1024 * 1024);
      try {
        while (true) {
          TwImageMemXfer mx = new TwImageMemXfer();
          mx.Compression = 0xFFFF; mx.BytesPerRow = mx.Columns = mx.Rows = mx.XOffset = mx.YOffset = mx.BytesWritten = 0xFFFFFFFF;
          mx.Memory.Flags = 1 | 8; mx.Memory.Length = size; mx.Memory.TheMem = buf;
          ushort rc = N.Mem(app, ds, DG_IMAGE, 0x0103, 1, ref mx);
          if (rc == 0 || rc == 6) {
            int stripRow = (int)((mx.Columns * imgSpp * imgBits + 7) / 8);
            int xoff = (int)(mx.XOffset * imgSpp * imgBits / 8);
            byte[] row = new byte[stripRow];
            for (int r = 0; r < mx.Rows; r++) {
              Marshal.Copy(new IntPtr(buf.ToInt64() + (long)r * mx.BytesPerRow), row, 0, stripRow);
              ms.Position = (long)(mx.YOffset + r) * rowBytes + xoff;
              ms.Write(row, 0, Math.Min(stripRow, rowBytes - xoff));
            }
            if (rc == 6) break;
          } else if (rc == 3) { cancelled = true; break; }
          else throw new Exception("Transfer failed " + Cond(false));
        }
      } finally {
        Marshal.FreeHGlobal(buf);
        TwPendingXfers px = new TwPendingXfers();
        N.Pending(app, ds, DG_CONTROL, 5, 0x701, ref px);
        pending = px.Count;
        if (cancelled && px.Count != 0) { N.Pending(app, ds, DG_CONTROL, 5, 7, ref px); pending = 0; }
      }
      if (cancelled) return 0;
      imgH = (int)(ms.Length / rowBytes);
      if (info.Length > 0) imgH = Math.Min(imgH, info.Length);
      data = ms.GetBuffer();
      return pending;
    }

    static void WriteTiff(string path, byte[] px, int w, int h, int spp, int bits, double dpi) {
      int bytes = w * h * spp * (bits / 8);
      using (FileStream fs = new FileStream(path, FileMode.Create))
      using (BinaryWriter bw = new BinaryWriter(fs)) {
        int entries = 12;
        int ifd = 8, extra = ifd + 2 + entries * 12 + 4;
        int bpsOff = extra, xres = extra + 8, yres = extra + 16, dataOff = extra + 24;
        bw.Write((ushort)0x4949); bw.Write((ushort)42); bw.Write((uint)ifd);
        bw.Write((ushort)entries);
        Action<ushort, ushort, uint, uint> tag = delegate (ushort t, ushort ty, uint cnt, uint val) { bw.Write(t); bw.Write(ty); bw.Write(cnt); if (ty == 3 && cnt == 1) { bw.Write((ushort)val); bw.Write((ushort)0); } else bw.Write(val); };
        tag(256, 4, 1, (uint)w); tag(257, 4, 1, (uint)h);
        if (spp == 1) tag(258, 3, 1, (uint)bits); else tag(258, 3, 3, (uint)bpsOff);
        tag(259, 3, 1, 1); tag(262, 3, 1, spp == 1 ? 1u : 2u); tag(273, 4, 1, (uint)dataOff);
        tag(277, 3, 1, (uint)spp); tag(278, 4, 1, (uint)h); tag(279, 4, 1, (uint)bytes);
        tag(282, 5, 1, (uint)xres); tag(283, 5, 1, (uint)yres); tag(296, 3, 1, 2);
        bw.Write((uint)0);
        bw.Write((ushort)bits); bw.Write((ushort)bits); bw.Write((ushort)bits); bw.Write((ushort)0);
        uint d = (uint)Math.Max(1, Math.Round(dpi));
        bw.Write(d); bw.Write((uint)1); bw.Write(d); bw.Write((uint)1);
        bw.Write(px, 0, bytes);
      }
    }

    public void Close() {
      if (dsOpen) { N.Ident(app, IntPtr.Zero, DG_CONTROL, 3, 0x402, ds); dsOpen = false; }
      if (dsmOpen) { N.Parent(app, IntPtr.Zero, DG_CONTROL, 4, 0x302, ref hwnd); dsmOpen = false; }
      form.Dispose();
    }
  }
}
'@

try {
  Add-Type -TypeDefinition $code -ReferencedAssemblies System.Windows.Forms, System.Drawing
  $tw = New-Object FilmLabTwain.Twain
  try {
    if ($Caps) { $tw.Open($Source); [Console]::Out.WriteLine($tw.DumpCaps()) }
    elseif ($List) {
      Out-Json @{ ok = $true; sources = @($tw.Sources()) }
    } else {
      if (-not $Out) { throw 'Missing -Out path.' }
      $tw.Open($Source)
      $reg = $null
      if ($Region) { $reg = [double[]]($Region.Split(',') | ForEach-Object { [double]::Parse($_, [Globalization.CultureInfo]::InvariantCulture) }) }
      $info = $tw.Scan($Out, ($Light -eq 'transmissive'), $Dpi, $Depth, $reg, [bool]$ShowUI)
      Out-Json @{ ok = $true; files = @($tw.Files); info = $info; notes = @($tw.Notes) }
    }
  } finally { $tw.Close() }
} catch {
  $msg = $_.Exception.Message
  if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
  Out-Json @{ ok = $false; error = $msg; notes = @($(if ($tw) { $tw.Notes } else { @() })) }
  exit 1
}
