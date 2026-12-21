# 閱粵伴讀 Jyut Jyut

邊讀網頁，邊學粵語。為網頁上的漢字標註粵拼（香港語言學學會粵語拼音方案），並可朗讀、翻譯選取的文字。

Read Cantonese on the web with Jyutping. Annotate a page or just the text you select, hear it read aloud in Cantonese, and see a translation.

> 本專案修改自 [CanCLID/inject-jyutping](https://github.com/CanCLID/inject-jyutping)（BSD 2-Clause），粵拼資料來自 [to-jyutping](https://github.com/CanCLID/to-jyutping)。本專案並非 CanCLID 官方產品。
> Forked from CanCLID/inject-jyutping (BSD 2-Clause). Not an official CanCLID product.

## 安裝

- **Chrome 線上應用程式商店**：（上架後補上連結）
- **自行安裝開發版**：下載或建置 `dist/`（見下方「開發」），到 `chrome://extensions` 開啟「開發人員模式」，按「載入未封裝項目」選擇 `dist` 資料夾。

## 快速上手

安裝後**不需要給任何網站權限**就能用。下面的操作都只會存取你當下操作的那一個分頁。

| 想做什麼 | 怎麼做 | Windows / Linux | Mac |
|---|---|---|---|
| 整頁標上粵拼（再按一次移除） | 點工具列圖示 →「標註此頁粵拼」，或在網頁上按右鍵 | `Alt+J` | `Control+J` |
| 只為選取的字標粵拼（再按一次移除） | 選取文字 → 右鍵「為選取文字標註／移除粵拼」 | `Alt+R` | `Control+R` |
| 用粵語唸出選取的文字 | 選取文字 → 右鍵「用粵語唸出來」 | `Alt+S` | `Control+S` |
| 翻譯選取的文字 | 選取文字 → 右鍵「翻譯成…」 | `Alt+W` | `Control+W` |

- 快捷鍵可以在 `chrome://extensions/shortcuts` 更改，也可以從設定頁的「變更快捷鍵」進去。
- Mac 用的是 Control 鍵（不是 ⌘ 或 Option）：Option+字母在 Mac 上會打出特殊符號（例如 Option+S = ß）。
- 沒有預設 `Alt+E`：在 Windows / Linux 上它是 Chrome 開啟選單的快捷鍵。

## 自動標註（選用）

想讓粵語網頁一打開就自動標上粵拼，需要你另外允許擴充功能讀取網站內容。網頁文字只在你的電腦上處理，不會傳送出去，而且隨時可以撤回。

- **所有網站**：在設定頁「網站存取權限」，或工具列小視窗的提示中按「允許」。之後可選擇：
  - **自動判斷**：只在粵語網頁自動標註（判斷規則見下方）。
  - **強迫開啟**：所有網頁都自動標註。
  - **關閉**：不自動標註，只在你按「標註此頁」時標註。
- **只開個別網站**：在該網站打開工具列小視窗，把「此網站」設成「一律開啟」，只會請求那一個網站的權限。設成「一律不開啟」則永遠不在該網站自動標註。
- **遇到粵語網站時的建議**：還沒開自動標註時，如果你打開工具列小視窗的網頁看起來是粵語網頁，小視窗頂端會問「要以後打開就自動標上粵拼嗎？」，按「自動標註這個網站」就只為該網站授權；按「不用了」則不再詢問。你按 `Alt+J` 標註粵語網頁時，網頁下方也會提示一次（每個網站只提示一次）。「自動標註」選「關閉」時不會出現這些建議。
- 已允許的網站可以在設定頁逐一撤回。

### 自動判斷的規則

1. 網頁本身已附粵拼（例如「海(hoi2)」、成串拼音或 `<ruby>` 標註）→ 不標註，避免重複。
2. 語言標籤是粵語或港澳（`yue`、`zh-HK`、`zh-Hant-HK`、`zh-MO`；讀取 `<html lang>`、`<body lang>`、`content-language`、`og:locale`）→ 標註。
3. 語言標籤是其他中文地區（`zh-TW`、`zh-CN`、`zh-Hans`…）→ 不標註。
4. 其他情況（沒有標籤、只有 `zh`、或標成 `en` 等）→ 看內容：粵語口語特有字（嘅、咗、喺、佢、啲、唔…）至少 5 個且佔漢字 2% 以上才標註。內容晚載入的網頁會持續判斷。

工具列小視窗會顯示「本頁判斷結果」：讀到的語言標籤、判斷結果與理由。判斷不準時，用「此網站」設定修正即可。

## 其他設定

- **粵拼位置**：文字上方或下方，即時切換。
- **調形顯示**：用聲調符號標示調形（沿用原版功能）。
- **翻譯**：預設翻成繁體中文，可改成英文、日文、韓文等 16 種語言。第一次翻譯前會先詢問是否同意把選取的文字送到 Google 翻譯。
- **朗讀**：使用電腦上的粵語語音，可選語音、調整語速、試聽。找不到粵語語音時：
  - Windows：設定 → 時間與語言 → 語音 → 新增「中文（香港）」語音
  - macOS：系統設定 → 輔助使用 → 朗讀內容 → 系統語音 → 管理語音 → 中文（香港）
  - Ubuntu：Chrome 使用 speech-dispatcher，預設語音可能沒有粵語，可在設定頁選 Chrome 提供的線上語音（如有）。

## 權限與隱私

| 權限 | 用途 |
|---|---|
| `activeTab` | 你按工具列圖示、右鍵或快捷鍵時，存取當下那一個分頁 |
| `scripting` | 把擴充功能自己的程式放進那個分頁，或放進你允許的網站 |
| `contextMenus` | 右鍵選單 |
| `storage` | 在你的瀏覽器裡儲存設定 |
| `tts` | 用電腦上的語音朗讀 |
| `translate.googleapis.com` | 你按「翻譯」並同意後，把選取的文字送到 Google 翻譯 |
| 選用：所有網站或個別網站 | 只有你按「允許」後才有，用於自動標註 |

詳見 [PRIVACY.md](PRIVACY.md)。

## 開發

```bash
npm ci
npm run build   # 輸出在 dist/
```

- 建置流程：Parcel 打包背景程式、工具列小視窗與設定頁；內容腳本**不寫在 manifest 裡**，由 `scripts/build-content.js`（esbuild）打包成 `dist/content.js`、`dist/content.css`，再由背景程式依需要注入（`activeTab`）或為已授權的網站動態註冊（`chrome.scripting.registerContentScripts`）。
- 打包時會自動把 `LICENSE` 與 `THIRD_PARTY_NOTICES.txt` 放進 `dist/`（BSD-2 第 2 條要求）。

| 檔案 | 內容 |
|---|---|
| `src/background_scripts/index.ts` | 右鍵選單、快捷鍵、注入與動態註冊、朗讀、翻譯 |
| `src/content_scripts/index.ts` | 在網頁上標註／移除粵拼、選取文字標註、自動判斷的套用 |
| `src/content_scripts/detect.ts` | 粵語網頁判斷規則、已附粵拼的偵測 |
| `src/content_scripts/translationPopup.ts` | 翻譯小卡、提示訊息 |
| `src/popup/` | 工具列小視窗 |
| `src/options/` | 設定頁（權限、粵拼、翻譯、朗讀、快捷鍵） |
| `src/settings.ts` | 設定預設值、翻譯語言清單 `LANGUAGES`、訊息型別 |

## 授權

BSD 2-Clause，見 [LICENSE](LICENSE)；第三方元件見 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
