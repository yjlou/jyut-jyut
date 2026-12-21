import browser from 'webextension-polyfill';
import { getJyutpingList } from 'to-jyutping';

import MessageManager from '../MessageManager';
import {
    getSettings,
    languageName,
    type HotkeyMessage,
    type SpeakMessage,
    type TranslateRequestMessage,
    type TranslationMessage,
    CONSENT_KEY,
} from '../settings';

// chrome.tts is not covered by webextension-polyfill; use the Chrome API directly.
declare const chrome: any;

/* Communicate with content script */

browser.runtime.onConnect.addListener(port => {
    const mm: MessageManager<{ convert(msg: string): [string, string | null][] }> = new MessageManager(port);
    mm.registerHandler('convert', getJyutpingList);
});

/* Text to speech (Cantonese) */

async function speak(text: string) {
    if (!text) return;
    const s = await getSettings();
    const options: Record<string, unknown> = { lang: 'zh-HK', rate: s.ttsRate };
    if (s.ttsVoice) options['voiceName'] = s.ttsVoice;
    chrome.tts.stop();
    chrome.tts.speak(text, options);
}

/* Translation (Google Translate public endpoint, no API key) */

const MAX_TRANSLATE_CHARS = 4500;

async function requestTranslation(text: string, sl: string, tl: string): Promise<string> {
    const url =
        'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t' +
        `&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`翻譯服務回應 HTTP ${res.status}`);
    const data = await res.json();
    const segments: unknown[] = Array.isArray(data?.[0]) ? data[0] : [];
    return segments.map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
}

async function translate(text: string): Promise<string> {
    const s = await getSettings();
    const input = text.slice(0, MAX_TRANSLATE_CHARS);
    try {
        return await requestTranslation(input, s.sourceLang, s.targetLang);
    } catch (e) {
        // If the chosen source language is rejected, fall back to auto-detect once.
        if (s.sourceLang !== 'auto') return requestTranslation(input, 'auto', s.targetLang);
        throw e;
    }
}

/* Context menus */

const MENU_INJECT = 'do-inject-jyutping';
const MENU_ANNOTATE = 'annotate-selection';
const MENU_SPEAK = 'speak-cantonese';
const MENU_TRANSLATE = 'translate-selection';

/* Keyboard shortcuts (manifest "commands"; users change them at chrome://extensions/shortcuts) */
const CMD_TOGGLE = 'toggle-page';
const CMD_ANNOTATE = 'annotate-selection';
const CMD_SPEAK = 'speak-selection';
const CMD_TRANSLATE = 'translate-selection';

/** Current shortcut for a command, e.g. "Alt+S" / "⌃S"; '' if unassigned. */
async function shortcutOf(command: string): Promise<string> {
    try {
        const all = await browser.commands.getAll();
        return all.find(c => c.name === command)?.shortcut ?? '';
    } catch {
        return '';
    }
}

const withShortcut = (title: string, key: string) => (key ? `${title}　(${key})` : title);
const translateTitle = (code: string) => `🌐 翻譯成${languageName(code)}`;

async function buildMenus() {
    await browser.contextMenus.removeAll();
    const s = await getSettings();
    const [toggleKey, annotateKey, speakKey, translateKey] = await Promise.all([
        shortcutOf(CMD_TOGGLE),
        shortcutOf(CMD_ANNOTATE),
        shortcutOf(CMD_SPEAK),
        shortcutOf(CMD_TRANSLATE),
    ]);
    browser.contextMenus.create({
        id: MENU_INJECT,
        title: withShortcut('標註／移除此頁粵拼', toggleKey),
        contexts: ['page'],
    });
    browser.contextMenus.create({
        id: MENU_ANNOTATE,
        title: withShortcut('🔤 為選取文字標註／移除粵拼', annotateKey),
        contexts: ['selection'],
    });
    browser.contextMenus.create({ id: MENU_SPEAK, title: withShortcut('🔊 用粵語唸出來', speakKey), contexts: ['selection'] });
    browser.contextMenus.create({
        id: MENU_TRANSLATE,
        title: withShortcut(translateTitle(s.targetLang), translateKey),
        contexts: ['selection'],
    });
}

buildMenus();

browser.storage.onChanged.addListener(async (changes, area) => {
    const change = changes['targetLang'];
    if (area === 'local' && change && typeof change.newValue === 'string') {
        const key = await shortcutOf(CMD_TRANSLATE);
        browser.contextMenus.update(MENU_TRANSLATE, { title: withShortcut(translateTitle(change.newValue), key) });
    }
});

/* ------------------------------------------------------------------ */
/* Content script: on-demand injection + dynamic registration          */
/* ------------------------------------------------------------------ */
/*
 * The manifest asks for NO site access at install time. The content script
 * (dist/content.js + content.css, built by scripts/build-content.js) gets onto
 * a page in two ways:
 *  1. On demand, through activeTab, when the user clicks the toolbar icon,
 *     uses the right-click menu or presses a shortcut on that tab. It is
 *     injected in "manual" mode: it does not annotate the page by itself.
 *  2. Automatically, on sites the user has granted access to (all sites for
 *     「自動判斷／強迫開啟」, or a single site for 「此網站：一律開啟」), via
 *     chrome.scripting.registerContentScripts.
 */

const CONTENT_JS = 'content.js';
const CONTENT_CSS = 'content.css';
const REGISTRATION_ID = 'jyut-jyut-auto';
const TRANSLATE_ORIGIN = 'https://translate.googleapis.com/*';
const OPTIONS_PAGE = browser.runtime.getManifest().options_ui?.page ?? 'options.html';

/** Site origins the user has granted (optional host permissions). */
async function grantedSiteOrigins(): Promise<string[]> {
    const { origins = [] } = await chrome.permissions.getAll();
    return (origins as string[]).filter(o => o !== TRANSLATE_ORIGIN);
}

/** Keep the registered content script in step with the granted origins. */
async function syncRegistration() {
    const matches = await grantedSiteOrigins();
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [REGISTRATION_ID] });
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [REGISTRATION_ID] });
    if (!matches.length) return;
    await chrome.scripting.registerContentScripts([
        {
            id: REGISTRATION_ID,
            matches,
            js: [CONTENT_JS],
            css: [CONTENT_CSS],
            allFrames: true,
            runAt: 'document_end',
            persistAcrossSessions: true,
        },
    ]);
}

async function injectInto(target: { tabId: number; allFrames?: boolean; frameIds?: number[] }, manual: boolean) {
    // Tell the content script whether it was injected on demand (manual) before it starts.
    await chrome.scripting.executeScript({
        target,
        func: (m: boolean) => {
            (globalThis as { __jyutJyutManual?: boolean }).__jyutJyutManual = m;
        },
        args: [manual],
    });
    await chrome.scripting.insertCSS({ target, files: [CONTENT_CSS] });
    await chrome.scripting.executeScript({ target, files: [CONTENT_JS] });
}

/**
 * Inject the content script into a tab. All frames when we may; with only
 * activeTab, cross-origin frames are off limits, so fall back to the top frame.
 */
async function injectContentScript(tabId: number, manual: boolean) {
    try {
        await injectInto({ tabId, allFrames: true }, manual);
    } catch {
        await injectInto({ tabId, frameIds: [0] }, manual);
    }
}

/** Send a message to a tab; if no content script answers, inject it (manual mode) and retry. */
async function sendWithRecovery(tabId: number, msg: object, frameId?: number): Promise<unknown> {
    const options = frameId === undefined ? undefined : { frameId };
    try {
        return await browser.tabs.sendMessage(tabId, msg, options);
    } catch {
        try {
            await injectContentScript(tabId, true);
            return await browser.tabs.sendMessage(tabId, msg, options);
        } catch {
            // Pages where extensions cannot run (chrome://, Web Store, PDF viewer),
            // or no access (no user gesture and no permission for this site).
            return undefined;
        }
    }
}

function sendToFrame(tabId: number, frameId: number | undefined, msg: TranslationMessage) {
    return sendWithRecovery(tabId, msg, frameId);
}

/** Inject into already-open tabs of sites we have access to (after install/update or a new grant). */
async function injectIntoOpenTabs() {
    if (!(await grantedSiteOrigins()).length) return;
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
        if (tab.id === undefined || tab.discarded) continue;
        // Fails silently on tabs we have no access to.
        injectContentScript(tab.id, false).catch(() => {});
    }
}

browser.runtime.onInstalled.addListener(async details => {
    await syncRegistration().catch(() => {});
    await injectIntoOpenTabs();
    if (details.reason === 'install') {
        browser.tabs.create({ url: browser.runtime.getURL(OPTIONS_PAGE) + '?welcome=1' });
    }
});
browser.runtime.onStartup.addListener(() => syncRegistration().catch(() => {}));
chrome.permissions.onAdded.addListener(async () => {
    await syncRegistration();
    await injectIntoOpenTabs();
});
chrome.permissions.onRemoved.addListener(() => syncRegistration());


/** 標註／移除目前網頁的粵拼（工具列按鈕、Alt+J、右鍵選單）。 */
function togglePage(tabId: number) {
    return sendWithRecovery(tabId, { name: 'toggle-page' }, 0);
}

async function runTranslation(tabId: number, frameId: number | undefined, text: string) {
    if (!text) return;
    const s = await getSettings();
    const base = {
        name: 'show-translation' as const,
        text,
        jyutping: getJyutpingList(text),
        targetLangName: languageName(s.targetLang),
    };
    // Prominent disclosure: nothing is sent until the user agrees once.
    const consent = (await browser.storage.local.get(CONSENT_KEY))[CONSENT_KEY] === true;
    if (!consent) {
        await sendToFrame(tabId, frameId, { ...base, state: 'consent' });
        return;
    }
    await sendToFrame(tabId, frameId, { ...base, state: 'loading' });
    try {
        const translation = await translate(text);
        await sendToFrame(tabId, frameId, { ...base, state: 'done', translation });
    } catch (e) {
        const raw = String((e as Error)?.message ?? e);
        const error = /failed to fetch|networkerror/i.test(raw) ? '無法連線到 Google 翻譯，請檢查網路連線。' : raw;
        await sendToFrame(tabId, frameId, { ...base, state: 'error', error });
    }
}

browser.contextMenus.onClicked.addListener(async (info, tab) => {
    const tabId = tab?.id ?? 0;
    const text = (info.selectionText ?? '').trim();

    if (info.menuItemId === MENU_INJECT) {
        togglePage(tabId);
    } else if (info.menuItemId === MENU_ANNOTATE) {
        const msg: HotkeyMessage = { name: 'hotkey', action: 'annotate' };
        sendWithRecovery(tabId, msg, info.frameId);
    } else if (info.menuItemId === MENU_SPEAK) {
        speak(text);
    } else if (info.menuItemId === MENU_TRANSLATE) {
        runTranslation(tabId, info.frameId, text);
    }
});

/* Hotkeys: ask every frame of the tab; the frame that holds the selection answers
   with a 'speak' or 'translate' message (handled below). */
browser.commands.onCommand.addListener(async (command, tab) => {
    const tabId = tab?.id ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;
    if (tabId === undefined) return;
    if (command === CMD_TOGGLE) {
        togglePage(tabId);
        return;
    }
    const action =
        command === CMD_SPEAK ? 'speak' : command === CMD_TRANSLATE ? 'translate' : command === CMD_ANNOTATE ? 'annotate' : null;
    if (!action) return;
    const msg: HotkeyMessage = { name: 'hotkey', action };
    sendWithRecovery(tabId, msg);
});

/* Requests from content scripts (hotkeys, 🔊 button in the popup card) and the options page (試聽) */

browser.runtime.onMessage.addListener((msg: unknown, sender) => {
    const m = msg as SpeakMessage | TranslateRequestMessage;
    if (!m || typeof m !== 'object') return undefined;
    if (m.name === 'speak') {
        speak(m.text);
    } else if (m.name === 'translate' && sender.tab?.id !== undefined) {
        runTranslation(sender.tab.id, sender.frameId, m.text);
    } else if (m.name === 'translate-consent' && sender.tab?.id !== undefined) {
        const tabId = sender.tab.id;
        browser.storage.local.set({ [CONSENT_KEY]: true }).then(() => runTranslation(tabId, sender.frameId, m.text));
    } else if (m.name === 'refresh-menus') {
        buildMenus();
    } else if (m.name === 'popup-detection' && typeof m.tabId === 'number') {
        // The popup was opened (activeTab granted): make sure the page can answer.
        return sendWithRecovery(m.tabId, { name: 'get-detection' }, 0);
    } else if (m.name === 'popup-toggle' && typeof m.tabId === 'number') {
        return togglePage(m.tabId);
    }
    return undefined;
});
