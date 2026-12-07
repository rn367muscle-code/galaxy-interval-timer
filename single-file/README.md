# 星軌計時器・單檔版

只需要 `星軌計時器.html`，不需要旁邊的任何檔案。Windows 可直接以 Chrome／Edge 開啟；iPhone 請使用能執行 JavaScript 的 Safari 網頁開啟方式，檔案 App 的預覽不一定能執行網頁程式。未實機驗證 iPhone 的檔案開啟流程。

CSS、五個 JavaScript 和四個圖示全部內嵌，不使用網路或外部檔案。保留原介面、合成音效，以及 `window.__timerTest.audioEvents`、`getState()`、`setSpeed(n)`；網址加上 `?fast=N` 可加速測試。

原始 JavaScript 是一般腳本，依原順序合併於 IIFE，無需 ES module 載入。單檔版移除 manifest 與 Service Worker 註冊，避免 file:// 的限制；favicon 與 Apple 圖示使用 data URI，因此不提供 PWA 安裝／快取流程。

設定優先使用 localStorage。若瀏覽器拒絕存取或儲存空間已滿，當次頁面改用記憶體保留設定；原介面的儲存失敗提示仍會出現，關閉或重新載入後記憶體資料會消失。不同檔案位置或瀏覽器的資料不一定共用。

螢幕常亮保留原本的支援檢查與請求例外處理，另防護釋放時的同步例外。來源沒有使用 captureStream。音效仍需使用者點擊；iOS 鎖屏與背景執行限制仍適用。

更新多檔來源後，在專案根目錄執行：

```powershell
node tools/build-single.cjs
```

建置只讀取原始檔並覆寫本資料夾的 HTML，不需要 npm 或下載套件。
