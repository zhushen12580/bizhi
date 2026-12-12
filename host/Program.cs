// 字符海壁纸宿主：把网页放到桌面图标后面，并在不需要时暂停。
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using Timer = System.Windows.Forms.Timer;

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Contains("--check")) return Coverage.Check() ? 0 : 1;
        bool first;
        using (new Mutex(true, "bizhi-ascii-sea", out first))
        {
            if (!first) return 0;
            Application.Run(new Wallpaper());
        }
        return 0;
    }
}

/// <summary>判断桌面是否被挡住：每块屏幕都有窗口盖满时才算。</summary>
static class Coverage
{
    public static bool AllCovered(IEnumerable<Rectangle> screens, ICollection<Rectangle> windows)
    {
        return screens.All(s => windows.Any(w => w.Contains(s)));
    }

    /// <summary>有窗口占满某块屏幕的全部区域（含任务栏位置），说明在全屏看视频、玩游戏或演示。</summary>
    public static bool AnyFullscreen(IEnumerable<Rectangle> screens, ICollection<Rectangle> windows)
    {
        return screens.Any(s => windows.Any(w => w.Contains(s)));
    }

    public static bool Check()
    {
        var one = new[] { new Rectangle(0, 0, 1920, 1040) };
        var two = new[] { new Rectangle(0, 0, 1920, 1040), new Rectangle(1920, 0, 1920, 1040) };
        var maximized = new Rectangle(-8, -8, 1936, 1056);
        var fullscreen = new Rectangle(0, 0, 1920, 1080);
        var small = new Rectangle(100, 100, 800, 600);
        return Coverage.AllCovered(one, new[] { maximized })
            && Coverage.AllCovered(one, new[] { fullscreen, small })
            && !Coverage.AllCovered(one, new[] { small })
            && !Coverage.AllCovered(one, new Rectangle[0])
            && !Coverage.AllCovered(two, new[] { maximized })
            && Coverage.AllCovered(two, new[] { maximized, new Rectangle(1920, 0, 1920, 1080) })
            && Coverage.AnyFullscreen(two, new[] { new Rectangle(1920, 0, 1920, 1040) })
            && !Coverage.AnyFullscreen(two, new[] { small });
    }
}

sealed class Wallpaper : ApplicationContext
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string AppName = "bizhi";
    const string OptionsKey = @"Software\bizhi";
    const string OverlayValue = "Overlay";
    const string SceneValue = "Scene";
    readonly ToolStripMenuItem scenes = new ToolStripMenuItem("场景");
    int scene = -1;

    readonly NativeWindow host = new NativeWindow();
    readonly NotifyIcon tray = new NotifyIcon();
    readonly Timer watch = new Timer { Interval = 1000 };
    readonly Timer mouse = new Timer { Interval = 33 };
    readonly ToolStripMenuItem pauseItem = new ToolStripMenuItem("暂停");
    readonly ToolStripMenuItem overlayItem = new ToolStripMenuItem("海覆盖在窗口上") { CheckOnClick = true };
    CoreWebView2Environment environment;
    CoreWebView2Controller controller;
    Overlay overlay;
    Rectangle bounds;
    bool attaching, locked, paused, wasDown, creatingOverlay;
    string lastMouse;

    public Wallpaper()
    {
        var menu = new ContextMenuStrip();
        string[] names = { "自动轮换（10 分钟）", "浮光水母", "浅礁巡游", "蓝潮俯瞰", "极光月海" };
        using (var key = Registry.CurrentUser.OpenSubKey(OptionsKey))
        {
            if (key != null) scene = (int)key.GetValue(SceneValue, -1);
        }
        if (scene < -1 || scene >= names.Length - 1) scene = -1;
        for (int i = 0; i < names.Length; i++)
        {
            int index = i - 1;
            scenes.DropDownItems.Add(new ToolStripMenuItem(names[i], null, (s, e) => SelectScene(index)) { Checked = scene == index });
        }
        menu.Items.Add(scenes);
        menu.Items.Add("下一个视角", null, (s, e) =>
        {
            if (scene < 0) Post("{\"next\":true}");
            else SelectScene((scene + 1) % (names.Length - 1));
        });
        pauseItem.CheckOnClick = true;
        pauseItem.Click += (s, e) => UpdatePause();
        menu.Items.Add(pauseItem);
        overlayItem.Checked = IsOverlayOn();
        overlayItem.Click += (s, e) => { SaveOverlay(overlayItem.Checked); UpdatePause(); };
        menu.Items.Add(overlayItem);
        var autoStart = new ToolStripMenuItem("开机自启") { CheckOnClick = true, Checked = IsAutoStart() };
        autoStart.Click += (s, e) => SetAutoStart(autoStart.Checked);
        menu.Items.Add(autoStart);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出", null, (s, e) => Quit());
        tray.ContextMenuStrip = menu;
        tray.Icon = MakeIcon();
        tray.Text = "字符海壁纸";
        tray.Visible = true;

        SystemEvents.SessionSwitch += OnSessionSwitch;
        watch.Tick += (s, e) => Watch();
        mouse.Tick += (s, e) => ForwardMouse();
        Attach();
        watch.Start();
    }

    /// <summary>Win11 24H2 起图标层直接挂在 Progman 下，壁纸窗口要插在它和 WorkerW 之间。</summary>
    // ponytail: 只支持这种新桌面结构；更老的 Windows 要改挂到 DefView 之后的兄弟 WorkerW。
    async void Attach()
    {
        if (attaching) return;
        attaching = true;
        try
        {
            IntPtr progman = Native.FindWindow("Progman", null);
            IntPtr result;
            Native.SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(1), 0, 1000, out result);
            IntPtr defView = Native.FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (defView == IntPtr.Zero) return; // 资源管理器还没就绪，下一秒再试。

            CloseWebView();
            bounds = SystemInformation.VirtualScreen;
            host.CreateHandle(new CreateParams
            {
                Parent = progman,
                Style = Native.WS_CHILD | Native.WS_VISIBLE | Native.WS_CLIPCHILDREN,
                ExStyle = Native.WS_EX_LAYERED | Native.WS_EX_NOACTIVATE,
                Width = bounds.Width,
                Height = bounds.Height,
            });
            Native.SetLayeredWindowAttributes(host.Handle, 0, 255, Native.LWA_ALPHA);
            Native.SetWindowPos(host.Handle, defView, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
            IntPtr workerW = Native.FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
            if (workerW != IntPtr.Zero) Native.SetWindowPos(workerW, host.Handle, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);

            if (environment == null) environment = await CreateEnvironment();
            controller = await environment.CreateCoreWebView2ControllerAsync(host.Handle);
            controller.Bounds = new Rectangle(0, 0, bounds.Width, bounds.Height);
            controller.DefaultBackgroundColor = Color.Black;
            var web = controller.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.ProcessFailed += (s, e) => { if (controller != null) controller.CoreWebView2.NavigateToString(Page(scene)); };
            web.NavigateToString(Page(scene));
            paused = false;
            lastMouse = null;
            mouse.Start();
            if (overlay != null) overlay.Fit(bounds);
            UpdatePause();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            Fail("没有找到 Microsoft Edge WebView2 运行时。\n请从 https://go.microsoft.com/fwlink/p/?LinkId=2124703 安装后重新打开。");
        }
        catch (Exception e)
        {
            Fail("壁纸启动失败：\n" + e.Message);
        }
        finally
        {
            attaching = false;
        }
    }

    static Task<CoreWebView2Environment> CreateEnvironment()
    {
        // 窗口在图标层后面，浏览器会误判为被遮挡而停止绘制，需要关掉这项判断。
        var options = new CoreWebView2EnvironmentOptions("--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows");
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AppName);
        return CoreWebView2Environment.CreateAsync(null, data, options);
    }

    static string Page(int initialScene = -1)
    {
        using (var stream = typeof(Wallpaper).Assembly.GetManifestResourceStream("index.html"))
        using (var reader = new StreamReader(stream, Encoding.UTF8))
            return reader.ReadToEnd().Replace("{{initialScene}}", initialScene.ToString());
    }

    void CloseWebView()
    {
        mouse.Stop();
        // 父窗口已被销毁（资源管理器重启）时关闭会抛异常，此时控制器本来就作废了。
        try { if (controller != null) controller.Close(); }
        catch (COMException) { }
        catch (InvalidOperationException) { }
        controller = null;
        if (host.Handle != IntPtr.Zero) host.DestroyHandle();
    }

    void Watch()
    {
        // 资源管理器重启会销毁我们的窗口，分辨率变化要重新铺满，都走重新挂载。
        if (!attaching && (!Native.IsWindow(host.Handle) || SystemInformation.VirtualScreen.Size != bounds.Size)) Attach();
        UpdatePause();
    }

    void UpdatePause()
    {
        if (controller == null) return;
        bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
        bool stopped = pauseItem.Checked || locked || onBattery;
        var windows = new List<Rectangle>();
        var borderless = new List<Rectangle>();
        Native.EnumWindows((h, l) =>
        {
            Rectangle rect;
            bool noCaption;
            if (!Native.IsOpaqueAppWindow(h, out rect, out noCaption)) return true;
            windows.Add(rect);
            if (noCaption) borderless.Add(rect);
            return true;
        }, IntPtr.Zero);
        bool covered = Coverage.AllCovered(Screen.AllScreens.Select(s => s.WorkingArea), windows);
        // 任务栏自动隐藏时，最大化窗口同样占满整屏，所以全屏还要看有没有标题栏。
        bool fullscreen = Coverage.AnyFullscreen(Screen.AllScreens.Select(s => s.Bounds), borderless);

        bool pause = stopped || covered;
        if (pause != paused)
        {
            paused = pause;
            // 网页不可见时浏览器会停掉动画循环，CPU 和显卡都不再工作。
            controller.IsVisible = !pause;
            mouse.Enabled = !pause;
        }
        // 桌面被盖满时壁纸已暂停，这层海接替它显示，所以任何时刻只有一片海在消耗资源。
        SyncOverlay(overlayItem.Checked && !stopped && covered && !fullscreen);
    }

    async void SyncOverlay(bool show)
    {
        if (overlay == null)
        {
            if (!show || creatingOverlay || environment == null) return;
            creatingOverlay = true;
            try
            {
                overlay = await Overlay.CreateAsync(environment, bounds, Page());
            }
            catch (Exception e)
            {
                // 这层只是附加效果，失败时关掉开关即可，壁纸本身继续运行。
                overlayItem.Checked = false;
                SaveOverlay(false);
                MessageBox.Show("海覆盖层启动失败，已自动关闭这个开关：\n" + e.Message, "字符海壁纸", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            finally
            {
                creatingOverlay = false;
            }
            UpdatePause();
            return;
        }
        if (!overlayItem.Checked)
        {
            overlay.Close();
            overlay = null;
            return;
        }
        overlay.SetVisible(show);
    }

    static bool IsOverlayOn()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(OptionsKey))
            return key != null && (int)key.GetValue(OverlayValue, 0) == 1;
    }

    static void SaveOverlay(bool on)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(OptionsKey))
            key.SetValue(OverlayValue, on ? 1 : 0, RegistryValueKind.DWord);
    }

    void SelectScene(int index)
    {
        scene = index;
        for (int i = 0; i < scenes.DropDownItems.Count; i++)
            ((ToolStripMenuItem)scenes.DropDownItems[i]).Checked = i == scene + 1;
        using (var key = Registry.CurrentUser.CreateSubKey(OptionsKey))
            key.SetValue(SceneValue, scene, RegistryValueKind.DWord);
        Post("{\"scene\":" + scene + "}");
    }

    void ForwardMouse()
    {
        if (controller == null) return;
        Native.POINT p;
        if (!Native.GetCursorPos(out p)) return;
        bool over = Native.IsDesktopClass(Native.WindowFromPoint(p));
        Native.ScreenToClient(host.Handle, ref p);
        bool down = Native.GetAsyncKeyState(Native.VK_LBUTTON) < 0;
        bool click = over && down && !wasDown;
        wasDown = down;
        string json = string.Format("{{\"x\":{0},\"y\":{1},\"over\":{2},\"click\":{3}}}", p.X, p.Y, over ? "true" : "false", click ? "true" : "false");
        if (json == lastMouse) return;
        lastMouse = json;
        Post(json);
    }

    void Post(string json)
    {
        if (controller != null) controller.CoreWebView2.PostWebMessageAsJson(json);
    }

    void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
    {
        if (e.Reason == SessionSwitchReason.SessionLock) locked = true;
        if (e.Reason == SessionSwitchReason.SessionUnlock) locked = false;
        UpdatePause();
    }

    static bool IsAutoStart()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(RunKey))
            return key != null && key.GetValue(AppName) != null;
    }

    static void SetAutoStart(bool on)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) key.SetValue(AppName, "\"" + Application.ExecutablePath + "\"");
            else key.DeleteValue(AppName, false);
        }
    }

    static Icon MakeIcon()
    {
        using (var bitmap = new Bitmap(16, 16))
        using (var g = Graphics.FromImage(bitmap))
        using (var fin = new SolidBrush(Color.FromArgb(159, 220, 236)))
        {
            g.Clear(Color.FromArgb(2, 7, 13));
            g.FillPolygon(fin, new[] { new Point(4, 2), new Point(13, 13), new Point(2, 13) });
            return Icon.FromHandle(bitmap.GetHicon());
        }
    }

    void Fail(string message)
    {
        MessageBox.Show(message, "字符海壁纸", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Quit();
    }

    void Quit()
    {
        watch.Stop();
        SystemEvents.SessionSwitch -= OnSessionSwitch;
        tray.Visible = false;
        if (overlay != null) overlay.Close();
        CloseWebView();
        ExitThread();
    }
}

static class Native
{
    public const int WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000, WS_CLIPCHILDREN = 0x02000000;
    public const int WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000, WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80;
    public const int WS_EX_TOPMOST = 0x8, WS_EX_NOREDIRECTIONBITMAP = 0x200000;
    public const uint WS_POPUP = 0x80000000;
    public const int SW_HIDE = 0;
    public const uint WDA_EXCLUDEFROMCAPTURE = 0x11;
    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public const uint LWA_ALPHA = 2, SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40;
    public const int VK_LBUTTON = 1;
    const int GWL_EXSTYLE = -20, GWL_STYLE = -16, WS_CAPTION = 0x00C00000, DWMWA_CLOAKED = 14, DWMWA_EXTENDED_FRAME_BOUNDS = 9;

    public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int command);
    [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc proc, IntPtr l);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT value, int size);

    static string ClassOf(IntPtr h)
    {
        var name = new StringBuilder(64);
        GetClassName(h, name, name.Capacity);
        return name.ToString();
    }

    public static bool IsDesktopClass(IntPtr h)
    {
        string name = ClassOf(h);
        return name == "SysListView32" || name == "SHELLDLL_DefView" || name == "Progman" || name == "WorkerW";
    }

    /// <summary>排除隐藏、最小化、已隐身的窗口，以及透明覆盖层这类盖满屏幕但看不见的窗口。</summary>
    public static bool IsOpaqueAppWindow(IntPtr h, out Rectangle rect, out bool noCaption)
    {
        rect = Rectangle.Empty;
        noCaption = (GetWindowLong(h, GWL_STYLE) & WS_CAPTION) != WS_CAPTION;
        if (!IsWindowVisible(h) || IsIconic(h) || GetWindowTextLength(h) == 0 || IsDesktopClass(h)) return false;
        // Zed 用了透明主题，最大化时也要继续透出流动的海。
        if (ClassOf(h) == "Zed::Window") return false;
        int ex = GetWindowLong(h, GWL_EXSTYLE);
        if ((ex & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)) != 0) return false;
        int cloaked;
        if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) return false;
        RECT r;
        if (DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0) return false;
        rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        return true;
    }
}
