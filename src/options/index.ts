import browser from 'webextension-polyfill';

import { CONSENT_KEY, getSettings, LANGUAGES, saveSettings, type RubyPosition, type SpeakMessage } from '../settings';

declare const chrome: any;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const targetLang = $<HTMLSelectElement>('targetLang');
const sourceLang = $<HTMLSelectElement>('sourceLang');
const ttsVoice = $<HTMLSelectElement>('ttsVoice');
const ttsRate = $<HTMLInputElement>('ttsRate');
const ttsRateValue = $<HTMLOutputElement>('ttsRateValue');
const ttsSample = $<HTMLInputElement>('ttsSample');
const ttsTest = $<HTMLButtonElement>('ttsTest');
const voiceHint = $<HTMLParagraphElement>('voiceHint');
const saved = $<HTMLParagraphElement>('saved');
const preview = document.querySelector('.preview') as HTMLElement;
const positionRadios = document.querySelectorAll<HTMLInputElement>('input[name="rubyPosition"]');

let savedTimer = 0;
async function save(patch: Parameters<typeof saveSettings>[0]) {
    await saveSettings(patch);
    saved.textContent = '已儲存 ✓';
    clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => (saved.textContent = ''), 1500);
}

function setPreview(pos: RubyPosition) {
    preview.querySelectorAll('ruby').forEach(r => (r.style.rubyPosition = pos));
}

function isCantoneseVoice(v: { lang?: string; voiceName?: string }) {
    const lang = (v.lang ?? '').toLowerCase();
    const name = v.voiceName ?? '';
    return lang.startsWith('zh-hk') || lang.startsWith('yue') || lang === 'zh-yue' || /粵|粤|Cantonese/i.test(name);
}

function loadVoices(selected: string): Promise<void> {
    return new Promise(resolve => {
        chrome.tts.getVoices((voices: { voiceName?: string; lang?: string; remote?: boolean }[]) => {
            const canto = voices.filter(isCantoneseVoice);
            ttsVoice.replaceChildren(new Option('自動（瀏覽器依 zh-HK 挑選）', ''));
            for (const v of canto) {
                if (!v.voiceName) continue;
                const label = `${v.voiceName}${v.lang ? `（${v.lang}）` : ''}${v.remote ? '・線上' : ''}`;
                ttsVoice.append(new Option(label, v.voiceName));
            }
            ttsVoice.value = canto.some(v => v.voiceName === selected) ? selected : '';
            voiceHint.textContent = canto.length
                ? `找到 ${canto.length} 個粵語語音。標「線上」的需要網路連線。`
                : '找不到粵語語音。Windows：設定 → 時間與語言 → 語音 → 新增「中文（香港）」語音；macOS：系統設定 → 輔助使用 → 朗讀內容 → 系統語音 → 管理語音 → 中文（香港）。';
            resolve();
        });
    });
}

(async () => {
    const s = await getSettings();

    for (const [code, name] of LANGUAGES) targetLang.append(new Option(name, code));
    targetLang.value = s.targetLang;
    sourceLang.value = s.sourceLang;

    positionRadios.forEach(r => (r.checked = r.value === s.rubyPosition));
    setPreview(s.rubyPosition);

    ttsRate.value = String(s.ttsRate);
    ttsRateValue.textContent = `${s.ttsRate}×`;
    await loadVoices(s.ttsVoice);
})();

positionRadios.forEach(r =>
    r.addEventListener('change', () => {
        const pos = r.value as RubyPosition;
        setPreview(pos);
        save({ rubyPosition: pos });
    })
);
targetLang.addEventListener('change', () => save({ targetLang: targetLang.value }));
sourceLang.addEventListener('change', () => save({ sourceLang: sourceLang.value }));
ttsVoice.addEventListener('change', () => save({ ttsVoice: ttsVoice.value }));
ttsRate.addEventListener('input', () => (ttsRateValue.textContent = `${ttsRate.value}×`));
ttsRate.addEventListener('change', () => save({ ttsRate: Number(ttsRate.value) }));
ttsTest.addEventListener('click', () => {
    const m: SpeakMessage = { name: 'speak', text: ttsSample.value };
    browser.runtime.sendMessage(m);
});

/* 快捷鍵 */

async function showShortcuts() {
    const commands = await browser.commands.getAll();
    for (const c of commands) {
        const kbd = c.name ? document.getElementById(`key-${c.name}`) : null;
        if (!kbd) continue;
        kbd.textContent = c.shortcut || '未設定';
        kbd.classList.toggle('unset', !c.shortcut);
    }
    // Keep the shortcut hints in the right-click menu in sync.
    browser.runtime.sendMessage({ name: 'refresh-menus' });
}

showShortcuts();
// Coming back from chrome://extensions/shortcuts: show the new keys.
window.addEventListener('focus', showShortcuts);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && showShortcuts());

$<HTMLButtonElement>('editShortcuts').addEventListener('click', () => {
    browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

/* 翻譯資料傳送同意 */
const consentBox = $<HTMLInputElement>('translateConsent');
browser.storage.local.get(CONSENT_KEY).then(s => (consentBox.checked = s[CONSENT_KEY] === true));
consentBox.addEventListener('change', async () => {
    await browser.storage.local.set({ [CONSENT_KEY]: consentBox.checked });
    saved.textContent = '已儲存 ✓';
});

/* 網站存取權限（optional host permissions） */

const ALL_SITES = { origins: ['<all_urls>'] };
const TRANSLATE_ORIGIN = 'https://translate.googleapis.com/*';
const allStatus = $<HTMLSpanElement>('allStatus');
const allGrant = $<HTMLButtonElement>('allGrant');
const allRevoke = $<HTMLButtonElement>('allRevoke');
const siteList = $<HTMLSpanElement>('siteList');

async function showPermissions() {
    const all: boolean = await chrome.permissions.contains(ALL_SITES);
    allStatus.textContent = all ? '✅ 已允許（粵語網頁會自動標註）' : '尚未允許（只在你按「標註此頁」時標註）';
    allGrant.hidden = all;
    allRevoke.hidden = !all;
    const { origins = [] } = await chrome.permissions.getAll();
    const sites = (origins as string[]).filter(o => o !== TRANSLATE_ORIGIN && o !== '<all_urls>');
    siteList.replaceChildren();
    if (!sites.length) siteList.textContent = '（無）';
    for (const origin of sites) {
        const host = origin.replace(/^\w+:\/\//, '').replace(/\/\*$/, '');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = `${host} ✕`;
        btn.title = '撤回這個網站的存取權';
        btn.addEventListener('click', async () => {
            await chrome.permissions.remove({ origins: [origin] });
            showPermissions();
        });
        siteList.append(btn, ' ');
    }
}

allGrant.addEventListener('click', async () => {
    await chrome.permissions.request(ALL_SITES).catch(() => false);
    showPermissions();
});
allRevoke.addEventListener('click', async () => {
    await chrome.permissions.remove(ALL_SITES);
    showPermissions();
});
chrome.permissions.onAdded.addListener(showPermissions);
chrome.permissions.onRemoved.addListener(showPermissions);
showPermissions();

/* 第一次安裝：顯示歡迎說明 */
if (new URLSearchParams(location.search).has('welcome')) {
    $<HTMLElement>('welcome').hidden = false;
    browser.commands.getAll().then(cmds => {
        const key = cmds.find(c => c.name === 'toggle-page')?.shortcut;
        if (key) $<HTMLElement>('welcome-key').textContent = key;
        const annotateKey = cmds.find(c => c.name === 'annotate-selection')?.shortcut;
        if (annotateKey) $<HTMLElement>('welcome-key-annotate').textContent = annotateKey;
    });
}
