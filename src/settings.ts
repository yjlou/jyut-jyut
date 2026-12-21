import browser from 'webextension-polyfill';

export type RubyPosition = 'over' | 'under';

/**
 * 整頁注入粵拼的模式：
 *  auto  = 網頁語言標籤是粵語／港澳（yue、zh-HK、zh-MO），或沒有標籤但內容是口語粵文
 *  force = 所有網頁都開啟
 *  off   = 永遠不開啟（仍可用右鍵「注入粵拼」手動開啟單一頁面）
 */
export type InjectMode = 'auto' | 'force' | 'off';

export const INJECT_MODES: InjectMode[] = ['auto', 'force', 'off'];

/** Read the mode, migrating the old on/off `enabled` flag if that is all that is stored. */
export function resolveInjectMode(stored: Record<string, unknown>): InjectMode {
    const mode = stored['injectMode'];
    if (typeof mode === 'string' && (INJECT_MODES as string[]).includes(mode)) return mode as InjectMode;
    return stored['enabled'] === false ? 'off' : 'auto';
}

/** 單一網站設定：on = 一律開啟，off = 一律不開啟；沒有記錄 = 跟隨上方模式。 */
export type SiteOverride = 'on' | 'off';
export type SiteOverrides = Record<string, SiteOverride>;

export function readSiteOverrides(stored: Record<string, unknown>): SiteOverrides {
    const v = stored['siteOverrides'];
    return v && typeof v === 'object' ? (v as SiteOverrides) : {};
}

/** 已經提示過「這個網站看起來是粵語網頁」的網站：popup 按「不用了」／網頁上提示過一次。 */
export const AUTO_PROMPT_DISMISSED = 'autoPromptDismissed';
export const AUTO_HINT_SHOWN = 'autoHintShown';

export function readHostSet(stored: Record<string, unknown>, key: string): Record<string, true> {
    const v = stored[key];
    return v && typeof v === 'object' ? (v as Record<string, true>) : {};
}

export interface Settings {
    /** 粵拼顯示在漢字上方 (over) 或下方 (under) */
    rubyPosition: RubyPosition;
    /** 翻譯目標語言（Google 翻譯語言代碼） */
    targetLang: string;
    /** 翻譯來源語言：yue = 粵語，auto = 自動偵測 */
    sourceLang: string;
    /** 朗讀語音名稱；空字串 = 讓瀏覽器依 zh-HK 自動挑選 */
    ttsVoice: string;
    /** 朗讀語速 (0.5 – 1.5) */
    ttsRate: number;
}

export const DEFAULTS: Settings = {
    rubyPosition: 'over',
    targetLang: 'zh-TW',
    sourceLang: 'yue',
    ttsVoice: '',
    ttsRate: 0.9,
};

/** 可選的翻譯目標語言。想加語言，在這裡加一行即可。 */
export const LANGUAGES: [code: string, name: string][] = [
    ['zh-TW', '繁體中文'],
    ['zh-CN', '簡體中文'],
    ['en', '英文'],
    ['ja', '日文'],
    ['ko', '韓文'],
    ['vi', '越南文'],
    ['th', '泰文'],
    ['id', '印尼文'],
    ['ms', '馬來文'],
    ['tl', '菲律賓文'],
    ['fr', '法文'],
    ['de', '德文'],
    ['es', '西班牙文'],
    ['pt', '葡萄牙文'],
    ['it', '義大利文'],
    ['ru', '俄文'],
];

export function languageName(code: string): string {
    return LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
}

export async function getSettings(): Promise<Settings> {
    const stored = await browser.storage.local.get(Object.keys(DEFAULTS));
    return { ...DEFAULTS, ...stored } as Settings;
}

export function saveSettings(patch: Partial<Settings>): Promise<void> {
    return browser.storage.local.set(patch);
}

/* Messages exchanged between background and content scripts */

export interface TranslationMessage {
    name: 'show-translation';
    text: string;
    jyutping: [string, string | null][];
    targetLangName: string;
    /** 'consent' = 第一次使用，先徵求同意；'loading' 先顯示視窗；'done' / 'error' 再填入結果 */
    state: 'consent' | 'loading' | 'done' | 'error';
    translation?: string;
    error?: string;
}

export interface SpeakMessage {
    name: 'speak';
    text: string;
}

export interface HotkeyMessage {
    name: 'hotkey';
    action: 'speak' | 'translate' | 'annotate';
}

export type TranslateRequestMessage =
    | { name: 'translate'; text: string; tabId?: undefined }
    | { name: 'translate-consent'; text: string; tabId?: undefined }
    | { name: 'refresh-menus'; text?: undefined; tabId?: undefined }
    | { name: 'popup-detection' | 'popup-toggle'; tabId: number; text?: undefined };

/** 使用者是否已同意「把選取的文字送到 Google 翻譯」（第一次翻譯時詢問，可在設定頁撤回） */
export const CONSENT_KEY = 'translateConsent';
