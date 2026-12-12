# 字符海 · bizhi

以 ASCII 字符描繪水母、鯊魚與極光的動態桌布。使用 TypeScript + WebGL2 即時繪製，Windows 由 C# / WebView2、macOS 由 Swift / AppKit / WKWebView 顯示在桌面圖示後方。也可以單獨開啟建置後的 `preview.html`，在瀏覽器裡離線體驗。

## 四個場景

| 場景 | 互動 |
| --- | --- |
| 浮光水母 | 移動滑鼠撥動觸手並留下光跡。點擊放出光波，水母會依距離先後發亮、上浮。 |
| 淺礁巡遊 | 點擊水中冒出氣泡，引來最近的鯊魚。直接點擊鯊魚會讓牠受驚游開。 |
| 藍潮俯瞰 | 划過魚群留下尾跡，點擊激起漣漪、驚散小魚。 |
| 極光月海 | 點擊天空劃出流星，點擊水面讓波紋在月光倒影間擴散。 |

## 功能

- 預設從浮光水母開始，每 10 分鐘淡入淡出輪換。從 Windows 系統匣或 macOS 選單列選擇一個場景即可固定，下次啟動仍會保留。
- 五種鯊魚造型、魚群游動與捕食、尾跡及海面波紋。
- 兩個平台都支援手動暫停和多螢幕。Windows 以一幅畫面鋪滿虛擬桌面，macOS 每個螢幕各自繪製，選單操作套用到所有螢幕。
- Windows 在鎖定螢幕、使用電池或所有螢幕桌面均被視窗遮住時暫停。macOS 在顯示器休眠、切換到其他使用者時暫停，並依系統回報的遮擋狀態暫停完全不可見的桌布。
- Windows 可選開機自啟與透明鯊魚覆蓋層。覆蓋層在桌面被遮住時浮在應用程式上方，滑鼠穿透、不搶焦點，偵測到無邊框全螢幕時隱藏。

## 系統需求與限制

兩個平台都需要支援 WebGL2 的顯示環境。從原始碼建置需要 Node.js（建議 22 或更新版本）與 npm。

- **macOS 13 或更新版本，Apple Silicon 或 Intel**。使用系統內建的 WebKit，建置需要 Xcode Command Line Tools（含 Swift 編譯器）。目前為實驗性支援，仍待 Mac 實機驗證。
- **Windows 11 24H2 或更新版本，x64**。需要 Microsoft Edge WebView2 Runtime，若缺少，啟動時會顯示安裝提示。建置需要 Windows PowerShell 與 Windows 內建的 .NET Framework 64 位元 C# 編譯器。

Windows 桌面視窗掛載依賴 Explorer 的內部結構，未來 Windows 更新可能影響相容性。遮擋偵測以單一視窗覆蓋每塊螢幕為判斷條件，並非逐像素可見性分析；目前對 Zed 視窗保留透明桌面效果，不計入遮擋。

## 從原始碼建置

### macOS

在 Mac 的終端機進入專案根目錄。若尚未安裝命令列工具，先執行 `xcode-select --install` 並等待安裝完成。

```bash
npm ci
bash build-macos.sh
open dist/bizhi.app
```

腳本會執行型別檢查與模擬自檢、打包網頁、編譯目前架構的應用程式，並產生 `dist/preview.html`。此版本使用本機臨時簽名，未經 Apple 公證。移動時請複製整個 `bizhi.app`。重新建置前請從選單列退出舊版。

### Windows

重新建置前，請先從系統匣退出正在執行的桌布，以免 `dist\bizhi.exe` 被占用。若要保留執行中的版本，可以執行 `.\build.ps1 -OutDir dist\glow` 將新版輸出到另一個資料夾。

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
preview.html
```

執行 `dist\bizhi.exe` 即可啟動。程式同時只會執行一份，啟動新版前請先從系統匣退出舊版。移動程式時，請將兩個 DLL 與 EXE 放在一起。此倉庫不包含預先編譯的執行檔。

若系統執行原則禁止 PowerShell 腳本，請先檢閱 `build.ps1`，再依照自己的安全政策允許執行。

## 操作

在 macOS 點選選單列的「字符海」，在 Windows 右鍵點擊系統匣中的「字符海壁紙」。macOS 啟動時若已開啟「減少動態效果」，可取消勾選「暫停」開始播放。

| 選單 | 功能 |
| --- | --- |
| 場景 | 固定指定場景，或選擇自動輪換 |
| 下一個視角 | 切換至下一個場景，保留自動或固定模式 |
| 暫停 | 暫停或恢復桌布 |
| 海覆蓋在視窗上 | 僅 Windows，開關透明鯊魚覆蓋層，預設關閉 |
| 開機自啟 | 僅 Windows，開關目前使用者的開機啟動項目 |
| 退出 | 關閉程式 |

選單實際文字為簡體中文。覆蓋層會嘗試使用 Windows 的排除擷取功能，使其不出現在截圖或螢幕分享中；效果取決於擷取工具與系統支援。

### 瀏覽器預覽

用支援 WebGL2 的瀏覽器開啟 `preview.html`。控制列會自動隱藏，將滑鼠移到畫面底部或輕觸螢幕即可喚回。按 `1` 至 `4` 固定場景，`0` 恢復輪換，`N` 跳到下一幕並恢復輪換，空白鍵暫停或播放。預覽不會更改桌布設定。若系統偏好減少動態效果，畫面預設靜止，預覽可手動播放。

## 開發與驗證

macOS 執行 `bash build-macos.sh` 會驗證應用程式簽名。啟動後可檢查桌面圖示能否正常拖曳、點擊空白處是否觸發波紋、暫停時能否切換場景，以及重新啟動後是否保留固定場景。

Windows 可分別執行以下檢查。

```powershell
npm run check
npm run bundle
.\dist\bizhi.exe --check
```

`npm run check` 涵蓋視角輪換、字符格尺寸、場景繪製、長時間模擬穩定性與滑鼠互動邏輯。`npm run bundle` 只打包 JavaScript；完整內嵌網頁與宿主請使用 `build.ps1`。宿主自檢需要先完成建置，且不會啟動桌布。

```text
host/          C# 系統匣、桌面掛載、遮擋偵測與透明覆蓋層
macos/         Swift 選單列、桌面視窗、滑鼠互動與應用程式資訊
web/           TypeScript 場景、字符渲染、互動與自檢
web/sim/       鯊魚與魚群模擬，以及第三方授權
build.ps1      Windows 建置入口
build-macos.sh macOS 建置入口
```

## 本機資料

- macOS 的場景選項由 UserDefaults 儲存於 `io.github.zhushen12580.bizhi`。
- Windows 的 WebView2 使用者資料存放於 `%LOCALAPPDATA%\bizhi`。
- 場景與覆蓋層選項存放於 `HKEY_CURRENT_USER\Software\bizhi`。
- 啟用開機自啟時，會在 `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run` 寫入名為 `bizhi` 的啟動項目；可從系統匣關閉。

程式載入內嵌網頁，不需帳號或 API 金鑰。`node_modules/`、`.build/`、`dist/` 與本機設定不納入版本控制。

## 授權與致謝

本專案採用 [MIT License](LICENSE)。

模擬與部分俯視鯊魚造型、字符柵格化程式碼改編自 `stackedlol/ascii-sharks`；原始版權為 **Copyright (c) 2026 drewdi**，其 MIT 授權保留於 [web/sim/LICENSE](web/sim/LICENSE)。衍生部分仍須保留原版權及授權聲明，不因根目錄授權而移除。

Microsoft WebView2 SDK / Runtime 與 npm 建置依賴由各自的授權條款規範，不由本專案 MIT 授權重新授權。
