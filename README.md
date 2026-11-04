# 字符海 · bizhi

以 ASCII 字符描繪海洋與鯊魚的 Windows 動態桌布。使用 TypeScript + WebGL2 繪製，由 C# / WebView2 宿主掛載到桌面圖示後方。

## 功能

- 水下側視、海面俯瞰、月夜海平線三種視角，每 10 分鐘淡入淡出輪換，也可從系統匣手動切換。
- 五種鯊魚造型、魚群游動與捕食、尾跡及海面波紋。
- 桌面滑鼠互動：點擊水面吸引鯊魚、點擊鯊魚使其受驚；水下產生氣泡，夜海天空可觸發流星。
- 手動暫停、鎖定螢幕、使用電池或所有螢幕桌面均被視窗遮住時暫停桌布。
- 可選的透明鯊魚覆蓋層：桌面被遮住時浮在應用程式上方，滑鼠穿透、不搶焦點；偵測到無邊框全螢幕時隱藏。
- 系統匣控制、可選開機自啟，以及多螢幕虛擬桌面鋪滿。

## 系統需求與限制

- **Windows 11 24H2 或更新版本，x64**。目前宿主依賴這一代的桌面視窗結構，不支援舊版 Windows，也不支援 macOS / Linux。
- Microsoft Edge WebView2 Runtime；若缺少，啟動時會顯示安裝提示。
- 支援 WebGL2 的顯示環境。
- 從原始碼建置需要 Node.js（建議 22 或更新版本）與 npm，以及 Windows PowerShell、Windows 內建的 .NET Framework 64 位元 C# 編譯器。

桌面視窗掛載依賴 Windows Explorer 的內部結構，未來 Windows 更新可能影響相容性。遮擋偵測以單一視窗覆蓋每塊螢幕為判斷條件，並非逐像素可見性分析；目前對 Zed 視窗保留透明桌面效果，不計入遮擋。

## 從原始碼建置

重新建置前，請先從系統匣退出正在執行的桌布，以免 `dist\bizhi.exe` 被占用。

在 Windows PowerShell 執行：

```powershell
git clone https://github.com/zhushen12580/bizhi.git
cd bizhi
npm ci
.\build.ps1
```

建置腳本會執行 TypeScript 型別檢查、模擬自檢、網頁打包、C# 編譯及宿主遮擋邏輯自檢。首次建置會從 NuGet 下載固定版本的 Microsoft WebView2 SDK，因此需要網路。

輸出位於 `dist/`：

```text
bizhi.exe
Microsoft.Web.WebView2.Core.dll
WebView2Loader.dll
```

執行 `dist\bizhi.exe` 即可啟動。移動程式時，請將這三個檔案一起移動，不要只複製 EXE。此倉庫不包含預先編譯的執行檔。

若系統執行原則禁止 PowerShell 腳本，請先檢閱 `build.ps1`，再依照自己的安全政策允許執行。

## 操作

右鍵點擊系統匣中的「字符海壁紙」圖示：

| 選單 | 功能 |
| --- | --- |
| 下一個視角 | 切換至下一個場景 |
| 暫停 | 暫停或恢復桌布 |
| 海覆蓋在視窗上 | 開關透明鯊魚覆蓋層，預設關閉 |
| 開機自啟 | 開關目前使用者的開機啟動項目 |
| 退出 | 關閉程式 |

選單實際文字為簡體中文。覆蓋層會嘗試使用 Windows 的排除擷取功能，使其不出現在截圖或螢幕分享中；效果取決於擷取工具與系統支援。

## 開發與驗證

```powershell
npm run check
npm run bundle
.\dist\bizhi.exe --check
```

`npm run check` 涵蓋視角輪換、字符格尺寸、場景繪製、長時間模擬穩定性與滑鼠互動邏輯。`npm run bundle` 只打包 JavaScript；完整內嵌網頁與宿主請使用 `build.ps1`。宿主自檢需要先完成建置，且不會啟動桌布。

```text
host/          C# 系統匣、桌面掛載、遮擋偵測與透明覆蓋層
web/           TypeScript 場景、字符渲染、互動與自檢
web/sim/       鯊魚與魚群模擬，以及第三方授權
build.ps1      Windows 建置入口
```

## 本機資料

- WebView2 使用者資料存放於 `%LOCALAPPDATA%\bizhi`。
- 覆蓋層選項存放於 `HKEY_CURRENT_USER\Software\bizhi`。
- 啟用開機自啟時，會在 `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run` 寫入名為 `bizhi` 的啟動項目；可從系統匣關閉。

程式載入內嵌網頁，不需帳號或 API 金鑰。`node_modules/`、`.build/`、`dist/` 與本機設定不納入版本控制。

## 授權與致謝

本專案採用 [MIT License](LICENSE)。

模擬與部分俯視鯊魚造型、字符柵格化程式碼改編自 `stackedlol/ascii-sharks`；原始版權為 **Copyright (c) 2026 drewdi**，其 MIT 授權保留於 [web/sim/LICENSE](web/sim/LICENSE)。衍生部分仍須保留原版權及授權聲明，不因根目錄授權而移除。

Microsoft WebView2 SDK / Runtime 與 npm 建置依賴由各自的授權條款規範，不由本專案 MIT 授權重新授權。
