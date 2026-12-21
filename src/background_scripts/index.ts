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
const MENU_SPEAK = 'speak-cantonese';
const MENU_TRANSLATE = 'translate-selection';

/* Keyboard shortcuts (manifest "commands"; users change them at chrome://extensions/shortcuts) */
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
    const [speakKey, translateKey] = await Promise.all([shortcutOf(CMD_SPEAK), shortcutOf(CMD_TRANSLATE)]);
    browser.contextMenus.create({
        id: MENU_INJECT,
        title: browser.i18n.getMessage('contextMenuItemDoInjectJyutping'),
        contexts: ['page'],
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

/**
 * Inject this extension's content script into a tab. Needed for tabs that were
 * open before the extension was installed / updated / reloaded: their old
 * content script is disconnected and no longer receives messages.
 */
async function injectContentScript(tabId: number, allFrames = true) {
    const cs = browser.runtime.getManifest().content_scripts?.[0];
    if (!cs?.js) return;
    const target = { tabId, allFrames };
    if (cs.css?.length) await chrome.scripting.insertCSS({ target, files: cs.css });
    await chrome.scripting.executeScript({ target, files: cs.js });
}

/** Send a message to a tab; if no content script answers, inject it once and retry. */
async function sendWithRecovery(tabId: number, msg: object, frameId?: number): Promise<boolean> {
    const options = frameId === undefined ? undefined : { frameId };
    try {
        await browser.tabs.sendMessage(tabId, msg, options);
        return true;
    } catch {
        try {
            await injectContentScript(tabId);
            await browser.tabs.sendMessage(tabId, msg, options);
            return true;
        } catch {
            // Pages where extensions cannot run: chrome://, Chrome Web Store, PDF viewer.
            return false;
        }
    }
}

function sendToFrame(tabId: number, frameId: number | undefined, msg: TranslationMessage) {
    return sendWithRecovery(tabId, msg, frameId);
}

/* After install / update / reload, bring already-open tabs up to date. */
browser.runtime.onInstalled.addListener(async () => {
    const tabs = await browser.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'] });
    for (const tab of tabs) {
        if (tab.id !== undefined && !tab.discarded) injectContentScript(tab.id).catch(() => {});
    }
});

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
        sendWithRecovery(tabId, { name: 'do-inject-jyutping' });
    } else if (info.menuItemId === MENU_SPEAK) {
        speak(text);
    } else if (info.menuItemId === MENU_TRANSLATE) {
        runTranslation(tabId, info.frameId, text);
    }
});

/* Hotkeys: ask every frame of the tab; the frame that holds the selection answers
   with a 'speak' or 'translate' message (handled below). */
browser.commands.onCommand.addListener(async (command, tab) => {
    const action = command === CMD_SPEAK ? 'speak' : command === CMD_TRANSLATE ? 'translate' : null;
    const tabId = tab?.id ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;
    if (!action || tabId === undefined) return;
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
    }
    return undefined;
});
