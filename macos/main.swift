import AppKit
import WebKit

@main
@MainActor
final class Wallpaper: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    static func main() {
        let app = NSApplication.shared
        let wallpaper = Wallpaper()
        app.delegate = wallpaper
        withExtendedLifetime(wallpaper) { app.run() }
    }

    private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let scenes = NSMenu()
    private let names = ["浮光水母", "浅礁巡游", "蓝潮俯瞰", "极光月海"]
    private var scene = -1
    private var paused = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    private var asleep = false
    private var inactive = false
    private var stopped: Bool { paused || asleep || inactive }
    private var desktops: [(window: NSWindow, web: WKWebView)] = []
    private var mouseMonitor: Any?
    private weak var hovered: WKWebView?
    private var lastMove = 0.0
    private var lastWindow = -1
    private var overDesktop = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let saved = UserDefaults.standard.object(forKey: "Scene") as? Int, names.indices.contains(saved) {
            scene = saved
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "场景", action: nil, keyEquivalent: "").submenu = scenes
        for (i, name) in (["自动轮换（10 分钟）"] + names).enumerated() {
            let item = scenes.addItem(withTitle: name, action: #selector(selectScene(_:)), keyEquivalent: "")
            item.target = self
            item.tag = i - 1
            item.state = item.tag == scene ? .on : .off
        }
        menu.addItem(withTitle: "下一个视角", action: #selector(nextScene), keyEquivalent: "").target = self
        let pause = menu.addItem(withTitle: "暂停", action: #selector(togglePause(_:)), keyEquivalent: "")
        pause.target = self
        pause.state = paused ? .on : .off
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q").target = NSApp
        status.button?.title = "字符海"
        status.menu = menu

        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.screensDidSleepNotification, NSWorkspace.screensDidWakeNotification,
                     NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
            center.addObserver(self, selector: #selector(activityChanged(_:)), name: name, object: nil)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(activityChanged(_:)),
                                               name: NSWindow.didChangeOcclusionStateNotification, object: nil)
        rebuild()
        mouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .leftMouseDown]) { [weak self] event in
            self?.forwardMouse(event)
        }
    }

    func applicationDidChangeScreenParameters(_ notification: Notification) {
        rebuild()
    }

    private func rebuild() {
        guard let page = Bundle.main.url(forResource: "index", withExtension: "html") else {
            fail("找不到内嵌网页，请重新构建应用。")
            return
        }
        for (window, web) in desktops {
            web.navigationDelegate = nil
            window.close()
        }
        desktops.removeAll()
        hovered = nil
        lastWindow = -1
        for screen in NSScreen.screens {
            let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.hasShadow = false
            window.ignoresMouseEvents = true
            window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) - 1)
            window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
            window.backgroundColor = .black

            let config = WKWebViewConfiguration()
            let source = "window.bizhiMac = {scene:\(scene), paused:\(stopped)};"
            config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            let web = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size), configuration: config)
            web.underPageBackgroundColor = .black
            web.navigationDelegate = self
            window.contentView = web
            desktops.append((window, web))
            window.orderFrontRegardless()
            web.loadFileURL(page, allowingReadAccessTo: page)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // 加载期间可能已切换场景或暂停，首次绘制后再同步一次。
        guard let window = webView.window else { return }
        webView.evaluateJavaScript("window.bizhiMac.receive({scene:\(scene), paused:\(shouldPause(window))})") { [weak self] _, error in
            if error != nil, let self = self, self.desktops.contains(where: { $0.web === webView }) {
                self.fail("无法启动壁纸，请确认系统支持 WebGL2。")
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    private func fail(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "字符海壁纸"
        alert.informativeText = message
        alert.runModal()
        NSApp.terminate(nil)
    }

    private func post(_ fields: String, to web: WKWebView) {
        if !web.isLoading {
            web.evaluateJavaScript("window.bizhiMac.receive({\(fields)})", completionHandler: nil)
        }
    }

    @objc private func selectScene(_ item: NSMenuItem) {
        scene = item.tag
        for option in scenes.items { option.state = option.tag == scene ? .on : .off }
        UserDefaults.standard.set(scene, forKey: "Scene")
        for (_, web) in desktops { post("scene:\(scene)", to: web) }
    }

    @objc private func nextScene() {
        if scene < 0 {
            for (_, web) in desktops { post("next:true", to: web) }
        } else {
            selectScene(scenes.items[1 + (scene + 1) % names.count])
        }
    }

    private func shouldPause(_ window: NSWindow) -> Bool {
        stopped || !window.occlusionState.contains(.visible)
    }

    private func updatePlayback() {
        for (window, web) in desktops { post("paused:\(shouldPause(window))", to: web) }
    }

    @objc private func togglePause(_ item: NSMenuItem) {
        paused.toggle()
        item.state = paused ? .on : .off
        updatePlayback()
    }

    @objc private func activityChanged(_ note: Notification) {
        switch note.name {
        case NSWorkspace.screensDidSleepNotification: asleep = true
        case NSWorkspace.screensDidWakeNotification: asleep = false
        case NSWorkspace.sessionDidResignActiveNotification: inactive = true
        case NSWorkspace.sessionDidBecomeActiveNotification: inactive = false
        case NSWindow.didChangeOcclusionStateNotification:
            guard let window = note.object as? NSWindow, desktops.contains(where: { $0.window === window }) else { return }
        default: return
        }
        updatePlayback()
    }

    // 窗口本身穿透鼠标，只在命中桌面或图标层时转发。移入普通窗口时清除上次悬停。
    private func forwardMouse(_ event: NSEvent) {
        let click = event.type == .leftMouseDown
        guard !stopped, click || event.timestamp - lastMove >= 1.0 / 30 else { return }
        lastMove = event.timestamp
        let point = NSEvent.mouseLocation
        let number = NSWindow.windowNumber(at: point, belowWindowWithWindowNumber: 0)
        if number != lastWindow {
            lastWindow = number
            overDesktop = number <= 0
            if number > 0,
               let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, CGWindowID(number)) as? [[String: Any]],
               let level = info.first?[kCGWindowLayer as String] as? Int {
                overDesktop = level <= Int(CGWindowLevelForKey(.desktopIconWindow))
            }
        }
        let target = overDesktop ? desktops.first(where: { $0.window.frame.contains(point) }) : nil
        if hovered !== target?.web {
            if let old = hovered { post("x:0,y:0,over:false", to: old) }
            hovered = target?.web
        }
        guard let (window, web) = target, !shouldPause(window) else { return }
        let x = (point.x - window.frame.minX) * window.backingScaleFactor
        let y = (window.frame.maxY - point.y) * window.backingScaleFactor
        post("x:\(x),y:\(y),over:true,click:\(click)", to: web)
    }
}
