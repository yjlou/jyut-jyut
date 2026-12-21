# 閱粵伴讀 Jyut Jyut

為網頁上的粵語標註粵拼，並可用右鍵或快捷鍵朗讀、翻譯選取的文字。
Jyutping on Cantonese web pages, plus Cantonese read-aloud and translation of selected text.

> 本專案修改自 [CanCLID/inject-jyutping](https://github.com/CanCLID/inject-jyutping)（BSD 2-Clause）。
> 粵拼資料來自 [to-jyutping](https://github.com/CanCLID/to-jyutping)。本專案並非 CanCLID 官方產品。
> Forked from CanCLID/inject-jyutping (BSD 2-Clause). Not an official CanCLID product.

## 功能

- **一鍵標註（不需任何網站權限）**：工具列「標註此頁粵拼」或快捷鍵（Windows/Linux `Alt+J`，Mac `Control+J`），用 `activeTab` 只存取當下分頁。
- **只標選取的字**：選取後按 `Alt+R`（Mac `Control+R`）或右鍵，只為選取的字標粵拼，再按一次移除。（預設不用 `Alt+E`：在 Windows／Linux 它是 Chrome 開啟選單的快捷鍵。）
- **自動標註（選用）**：使用者在設定或工具列按「允許」後，以 `optional_host_permissions` 取得網站權限，再用 `chrome.scripting.registerContentScripts` 動態註冊；可只授權個別網站。

- **自動判斷粵語網頁**：語言標籤為 `yue`、`zh-HK`、`zh-MO` 時開啟；`zh-TW`、`zh-CN`、`zh-Hans` 不開啟；其他情況（沒有標籤、`zh`、`en`…）看內容中粵語口語特有字是否 ≥ 5 個且 ≥ 2%。內容晚載入的網頁會持續判斷。也可設為「強迫開啟」或「關閉」。
- **單一網站設定**：工具列視窗可設「一律開啟／一律不開啟」，並顯示本頁的判斷理由。
- **不重複標註**：網頁已附粵拼（如「海(hoi2)」、成串拼音、`<ruby>`）時不再標註。
- **粵拼位置**：文字上方或下方，即時切換。
- **朗讀**：右鍵或快捷鍵（Windows/Linux `Alt+S`，Mac `Control+S`），使用 `chrome.tts`。
- **翻譯**：右鍵或快捷鍵（Windows/Linux `Alt+W`，Mac `Control+W`），顯示原文＋粵拼＋翻譯；16 種目標語言。第一次使用前徵求同意。

## 開發

```bash
npm ci
npm run build   # 輸出在 dist/；chrome://extensions →「載入未封裝項目」選 dist/
```

- 判斷邏輯：`src/content_scripts/detect.ts`
- 翻譯目標語言清單：`src/settings.ts` 的 `LANGUAGES`
- 內容腳本不寫在 manifest 裡，而是由 `scripts/build-content.js`（esbuild）打包成 `dist/content.js`、`content.css`，再由背景程式依需要注入或註冊。
- 打包時會自動把 `LICENSE` 與 `THIRD_PARTY_NOTICES.txt` 放進 `dist/`（BSD-2 第 2 條要求）。

## 隱私

見 [PRIVACY.md](PRIVACY.md)。

## 授權

BSD 2-Clause，見 [LICENSE](LICENSE)；第三方元件見 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
