# 字符海 · bizhi

用 ASCII 字符畫一片會回應你的海。移動滑鼠，水母的觸手會跟著擺動。點一下水面，魚群會在漣漪中散開。

**[線上體驗](https://zhushen12580.github.io/bizhi/)** · [每 15 秒換一幕](https://zhushen12580.github.io/bizhi/?rotate=15000) · [建置桌布](#建置桌布) · [回報問題](https://github.com/zhushen12580/bizhi/issues)

| 1 · 浮光水母 | 2 · 淺礁巡遊 |
| :--- | :--- |
| ![藍紫色水母在光波中舒展觸手](docs/jelly.jpg) | ![鯊魚與成群小魚在珊瑚礁上方巡遊](docs/reef.jpg) |
| 劃過觸手留下光跡。點一下放出光波，水母會由近到遠依次發亮、上浮。 | 點擊空白處，用氣泡引來鯊魚。直接點牠，牠就會受驚游開。 |
| **3 · 藍潮俯瞰** | **4 · 極光月海** |
| ![從上方看魚群繞過鯊魚和水面漣漪](docs/shoal.jpg) | ![極光、滿月與海面上的金色倒影](docs/aurora.jpg) |
| 滑過魚群留下尾跡，點擊海面激起漣漪，看看小魚往哪裡躲。 | 點天空劃出流星，或點水面，讓波紋穿過月光的倒影。 |

四個場景都由 TypeScript 與 WebGL2 即時繪製。網頁版可直接體驗，無需安裝、登入或提供 API 金鑰。若要讓海洋在桌面圖示後方播放，請建置對應平台的桌布程式。

## 網頁操作

用支援 WebGL2 的瀏覽器開啟[線上版](https://zhushen12580.github.io/bizhi/)。控制列會自動隱藏，將滑鼠移到畫面底部或輕觸螢幕即可喚回。若系統已開啟「減少動態效果」，請先按播放。

| 按鍵 | 操作 |
| --- | --- |
| `1` 至 `4` | 固定上方對應的場景 |
| `0` | 恢復自動輪換，預設每 10 分鐘換一幕 |
| `N` | 跳到下一幕並恢復輪換 |
| 空白鍵 | 暫停或播放 |

網頁不會更改桌布設定。若想離線使用，可依照[本機建置與測試](#本機建置與測試)的步驟產生單一 HTML 檔案。

## 建置桌布

目前提供原始碼建置。兩個平台都需要支援 WebGL2 的顯示環境、Node.js（建議 22）與 npm。在終端機執行以下指令，再依平台繼續。

```sh
git clone https://github.com/zhushen12580/bizhi.git
cd bizhi
npm ci
```

### Windows 11 24H2 或更新版本 · x64

需要 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) 和 Windows 內建的 .NET Framework 64 位元 C# 編譯器。首次建置會從 NuGet 下載指定版本的 WebView2 SDK。

請在 Windows PowerShell 中建置並啟動。

```powershell
.\build.ps1
.\dist\bizhi.exe
```

右鍵點擊系統匣的「字符海壁纸」即可操作。移動程式時，請將 `bizhi.exe`、`Microsoft.Web.WebView2.Core.dll` 和 `WebView2Loader.dll` 放在一起。重新建置前請先退出程式，或用 `.\build.ps1 -OutDir dist\test` 輸出到另一個資料夾。

### macOS 13 或更新版本 · 實驗性支援

適用於 Apple Silicon 和 Intel。需要 Xcode Command Line Tools，尚未安裝時可執行 `xcode-select --install`。安裝完成後，回到專案根目錄建置並開啟應用程式。

```bash
bash build-macos.sh
open dist/bizhi.app
```

點選選單列的「字符海」即可操作。若系統已開啟「減少動態效果」，可取消勾選「暂停」開始播放。腳本會為目前的處理器架構建置整個 `bizhi.app`，並驗證本機臨時簽名。應用程式未經 Apple 公證，原生桌面整合仍待 Mac 實機驗證。

### 桌布功能與限制

預設從浮光水母開始，每 10 分鐘淡入淡出換場。選擇固定場景後，下次啟動會沿用設定。桌布選單的「下一个视角」會保留目前的固定或輪換模式。退出程式即可回到原有桌面。

| 功能 | Windows | macOS |
| --- | --- | --- |
| 桌面宿主 | C# 與 WebView2 | Swift、AppKit 與 WKWebView |
| 多螢幕 | 一幅畫面鋪滿虛擬桌面 | 每個螢幕獨立繪製，共用選單 |
| 自動暫停 | 鎖定、使用電池或所有螢幕都被視窗遮住 | 顯示器休眠、切換使用者或系統判定個別桌布完全不可見 |
| 透明鯊魚覆蓋層、選單內開機自啟 | 可選，預設關閉 | 未提供 |

<details>
<summary>Windows 相容性與覆蓋層</summary>

桌布掛載依賴 Windows Explorer 的視窗結構，系統更新可能影響相容性。每塊螢幕都要各有一個視窗覆蓋工作區，才會判定整個桌面被遮住。為保留透明主題效果，Zed 視窗不計入遮擋。

啟用「海覆盖在窗口上」後，當桌面被遮住時，透明鯊魚會浮在應用程式上方，滑鼠操作可穿透。偵測到無邊框全螢幕視窗時會隱藏。覆蓋層會嘗試排除螢幕擷取，實際效果取決於系統與擷取工具。

</details>

<details>
<summary>本機設定與資料位置</summary>

- Windows 的 WebView2 使用者資料存放於 `%LOCALAPPDATA%\bizhi`。
- Windows 場景與覆蓋層選項存放於 `HKEY_CURRENT_USER\Software\bizhi`。開機自啟會在 `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run` 寫入 `bizhi`，可從系統匣關閉。
- macOS 場景選項由 UserDefaults 儲存於 `io.github.zhushen12580.bizhi`。

</details>

## 本機建置與測試

只開發網頁時，完成上方的 `npm ci` 後即可執行以下指令，不需要安裝桌面平台的編譯工具。

```sh
npm run check
npm run build:web
```

在瀏覽器中開啟 `.build/site/index.html` 即可離線預覽。兩個桌面建置腳本也會產生相同的 `preview.html`。直接開啟 `web/index.html` 只會讀到尚未嵌入程式碼的範本。

- `npm run check` 執行型別檢查，並驗證場景切換、字符格尺寸、長時間模擬與滑鼠互動。
- `npm run bundle` 僅輸出 JavaScript。[`build-web.cjs`](build-web.cjs) 負責將程式和授權聲明嵌入網頁。
- Windows 建置會執行遮擋邏輯自檢，也可手動執行 `.\dist\bizhi.exe --check`。
- [GitHub Pages 工作流程](.github/workflows/pages.yml) 在 `main` 的網頁、依賴或建置設定變更時執行檢查，只發布 `.build/site/`。也可在 [Actions](https://github.com/zhushen12580/bizhi/actions/workflows/pages.yml) 手動部署。

## 參與開發

場景繪製與互動在 [web/](web/)，魚群和鯊魚模擬在 [web/sim/](web/sim/)。桌面視窗與系統選單分別在 [host/](host/) 和 [macos/](macos/)。

歡迎[回報問題](https://github.com/zhushen12580/bizhi/issues/new)或提交 Pull Request。回報時請附上系統版本、瀏覽器或桌布版本、螢幕配置與重現步驟。若是顯示問題，截圖或短片很有幫助。

提交場景改動前請執行 `npm run check`，並在瀏覽器確認切換場景、暫停及互動。若有 Mac，也歡迎回報桌面圖示拖曳、多螢幕切換、睡眠喚醒和重新啟動後的場景設定是否正常。

## 授權與致謝

本專案採用 [MIT License](LICENSE)。模擬、部分俯視鯊魚造型與字符柵格化程式碼改編自 `stackedlol/ascii-sharks`，原作者為 drewdi。衍生部分請保留[原版權與 MIT 授權聲明](web/sim/LICENSE)。

Microsoft WebView2 SDK、Runtime 與 npm 依賴各自適用其授權條款。
