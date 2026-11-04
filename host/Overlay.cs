// 盖在所有窗口上方的一层淡海：逐像素透明、鼠标穿透、不抢焦点。
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

sealed class Overlay
{
    // 只有 DirectComposition 能让网页的透明像素直接透到桌面，分层窗口的整窗透明度会把整屏压暗。
    const string MarkOverlayPage = "window.bizhiOverlay = true;";

    readonly NativeWindow window = new NativeWindow();
    CoreWebView2CompositionController controller;
    // 这三个 COM 对象必须一直被引用，否则会被回收，画面随之消失。
    IDCompositionDevice device;
    IDCompositionTarget target;
    IDCompositionVisual visual;
    bool visible;

    public static async Task<Overlay> CreateAsync(CoreWebView2Environment environment, Rectangle bounds, string page)
    {
        var overlay = new Overlay();
        await overlay.Start(environment, bounds, page);
        return overlay;
    }

    async Task Start(CoreWebView2Environment environment, Rectangle bounds, string page)
    {
        window.CreateHandle(new CreateParams
        {
            Style = unchecked((int)Native.WS_POPUP),
            ExStyle = Native.WS_EX_LAYERED | Native.WS_EX_TRANSPARENT | Native.WS_EX_TOPMOST | Native.WS_EX_TOOLWINDOW
                | Native.WS_EX_NOACTIVATE | Native.WS_EX_NOREDIRECTIONBITMAP,
            X = bounds.X,
            Y = bounds.Y,
            Width = bounds.Width,
            Height = bounds.Height,
        });
        Native.SetLayeredWindowAttributes(window.Handle, 0, 255, Native.LWA_ALPHA);
        // 截图、录屏和屏幕共享里不带这层海。
        Native.SetWindowDisplayAffinity(window.Handle, Native.WDA_EXCLUDEFROMCAPTURE);

        Guid iid = typeof(IDCompositionDevice).GUID;
        Marshal.ThrowExceptionForHR(DComp.DCompositionCreateDevice2(IntPtr.Zero, ref iid, out device));
        device.CreateTargetForHwnd(window.Handle, true, out target);
        device.CreateVisual(out visual);
        target.SetRoot(visual);

        controller = await environment.CreateCoreWebView2CompositionControllerAsync(window.Handle);
        controller.DefaultBackgroundColor = Color.Transparent;
        controller.Bounds = new Rectangle(0, 0, bounds.Width, bounds.Height);
        controller.RootVisualTarget = visual;
        device.Commit();

        var web = controller.CoreWebView2;
        web.Settings.AreDefaultContextMenusEnabled = false;
        web.Settings.AreDevToolsEnabled = false;
        web.Settings.IsStatusBarEnabled = false;
        web.ProcessFailed += (s, e) => web.NavigateToString(page);
        await web.AddScriptToExecuteOnDocumentCreatedAsync(MarkOverlayPage);
        web.NavigateToString(page);
        controller.IsVisible = false;
    }

    public void SetVisible(bool show)
    {
        if (show == visible) return;
        visible = show;
        controller.IsVisible = show;
        if (show)
        {
            // 隐藏期间可能有别的置顶窗口出现，每次显示都要重新排到最上面。
            Native.SetWindowPos(window.Handle, Native.HWND_TOPMOST, 0, 0, 0, 0,
                Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | Native.SWP_SHOWWINDOW);
        }
        else
        {
            Native.ShowWindow(window.Handle, Native.SW_HIDE);
        }
    }

    public void Fit(Rectangle bounds)
    {
        Native.SetWindowPos(window.Handle, Native.HWND_TOPMOST, bounds.X, bounds.Y, bounds.Width, bounds.Height, Native.SWP_NOACTIVATE);
        controller.Bounds = new Rectangle(0, 0, bounds.Width, bounds.Height);
    }

    public void Close()
    {
        controller.Close();
        window.DestroyHandle();
    }
}

static class DComp
{
    [DllImport("dcomp.dll")]
    public static extern int DCompositionCreateDevice2(IntPtr renderingDevice, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IDCompositionDevice device);
}

// 方法顺序必须与 dcomp.h 的虚表一致；只声明到用得上的那几个。
[ComImport, Guid("C37EA93A-E7AA-450D-B16F-9746CB0407F3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionDevice
{
    void Commit();
    void WaitForCommitCompletion();
    void GetFrameStatistics(IntPtr statistics);
    void CreateTargetForHwnd(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool topmost, out IDCompositionTarget target);
    void CreateVisual(out IDCompositionVisual visual);
}

[ComImport, Guid("eacdd04c-117e-4e17-88f4-d1b12b0e3d89"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionTarget
{
    void SetRoot(IDCompositionVisual visual);
}

[ComImport, Guid("4d93059d-097b-4651-9a60-f0f25116e2f3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionVisual
{
}
