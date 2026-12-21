import browser from 'webextension-polyfill';

import { readSiteOverrides, resolveInjectMode, type InjectMode, type SiteOverride } from '../settings';
import './index.css';

declare const chrome: any;

const i = browser.i18n.getMessage;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const togglePageButton = $<HTMLButtonElement>('toggle-page');
const permBanner = $<HTMLDivElement>('perm-banner');
const permGrant = $<HTMLButtonElement>('perm-grant');
const siteRow = $<HTMLDivElement>('site-row');
const siteLabel = $<HTMLSpanElement>('site-label');
const siteSelect = $<HTMLSelectElement>('site-select');
const pageDetection = $<HTMLDivElement>('page-detection');
const modeRadios = document.querySelectorAll<HTMLInputElement>('input[name="injectMode"]');
const contourDisplayNativeText = $<HTMLDivElement>('contour-display-native-text');
const contourDisplayCheckbox = $<HTMLInputElement>('contour-display-checkbox');
const positionSelect = $<HTMLSelectElement>('position-select');
const openOptions = $<HTMLAnchorElement>('open-options');
const refreshPromptText = $<HTMLParagraphElement>('refresh-prompt-text');

const ALL_SITES = { origins: ['<all_urls>'] };

let tabId: number | undefined;
let siteOrigin = ''; // e.g. https://www.hk01.com/*
let siteHost = '';
let mode: InjectMode = 'auto';

const hasAllSites = (): Promise<boolean> => chrome.permissions.contains(ALL_SITES);
const hasSite = async (): Promise<boolean> =>
    (await hasAllSites()) || (siteOrigin ? chrome.permissions.contains({ origins: [siteOrigin] }) : false);

/** Ask Chrome for access (must run inside a click handler). The popup may close while Chrome asks. */
function requestAccess(origins: string[]): Promise<boolean> {
    return chrome.permissions.request({ origins }).catch(() => false);
}

/* ---------- 標註此頁（activeTab：使用者點了工具列圖示，所以可以存取這個分頁） ---------- */

togglePageButton.addEventListener('click', async () => {
    if (tabId === undefined) return;
    await browser.runtime.sendMessage({ name: 'popup-toggle', tabId });
    setTimeout(showPageDetection, 150);
});

/* ---------- 自動標註模式 ---------- */

async function updateBanner() {
    permBanner.hidden = mode === 'off' || (await hasAllSites());
}

modeRadios.forEach(r =>
    r.addEventListener('change', async () => {
        mode = r.value as InjectMode;
        await browser.storage.local.set({ injectMode: mode });
        // Turning on automatic annotation asks for access right away (this click is the user gesture).
        if (mode !== 'off' && !(await hasAllSites())) await requestAccess(ALL_SITES.origins);
        await updateBanner();
        setTimeout(showPageDetection, 300);
    })
);

permGrant.addEventListener('click', async () => {
    await requestAccess(ALL_SITES.origins);
    await updateBanner();
    setTimeout(showPageDetection, 300);
});

/* ---------- 此網站 ---------- */

siteSelect.addEventListener('change', async () => {
    if (!siteHost) return;
    const value = siteSelect.value as SiteOverride | '';
    if (value === 'on' && !(await hasSite())) {
        // Only this one site: much narrower than all sites.
        const granted = await requestAccess([siteOrigin]);
        if (!granted) {
            siteSelect.value = (await currentOverride()) ?? '';
            return;
        }
    }
    const overrides = readSiteOverrides(await browser.storage.local.get('siteOverrides'));
    if (value) overrides[siteHost] = value;
    else delete overrides[siteHost];
    await browser.storage.local.set({ siteOverrides: overrides });
    setTimeout(showPageDetection, 300);
});

async function currentOverride(): Promise<SiteOverride | undefined> {
    return readSiteOverrides(await browser.storage.local.get('siteOverrides'))[siteHost];
}

/* ---------- 本頁判斷結果 ---------- */

interface PageDetection {
    inject: boolean;
    reason: string;
    tags: string[];
    injected: boolean;
    effectiveReason: string;
    site: string;
}

function line(text: string, className?: string) {
    const div = document.createElement('div');
    if (className) div.className = className;
    div.textContent = text;
    return div;
}

async function showPageDetection() {
    const unavailable = () => {
        siteRow.hidden = true;
        togglePageButton.disabled = true;
        pageDetection.textContent = '此頁無法使用擴充功能（例如 chrome:// 頁面或 Chrome 線上應用程式商店）。';
    };
    if (tabId === undefined) return unavailable();
    const d = (await browser.runtime.sendMessage({ name: 'popup-detection', tabId }).catch(() => undefined)) as
        | PageDetection
        | undefined;
    if (!d) return unavailable();
    togglePageButton.disabled = false;
    togglePageButton.textContent = d.injected ? '移除此頁粵拼' : '標註此頁粵拼';
    siteRow.hidden = !siteHost;
    siteLabel.textContent = `此網站（${siteHost}）`;
    const auto = await hasSite();
    const tags = d.tags.length ? d.tags.join('、') : '（無）';
    const now = d.injected
        ? '✅ 已標粵拼'
        : auto
          ? `— 未標粵拼（${d.effectiveReason}）`
          : '— 未標粵拼（此網站尚未允許自動標註）';
    pageDetection.replaceChildren(
        line(`目前：${now}`, 'title'),
        line(`自動判斷：${d.inject ? '粵語網頁' : '非粵語網頁'}（${d.reason}）`),
        line(`讀到的語言標籤：${tags}`)
    );
}

/* ---------- 其他設定 ---------- */

contourDisplayCheckbox.addEventListener('click', () => {
    browser.storage.local.set({ contourEnabled: contourDisplayCheckbox.checked });
    refreshPromptText.innerHTML = i('refreshPromptText');
});

positionSelect.addEventListener('change', () => {
    browser.storage.local.set({ rubyPosition: positionSelect.value });
});

openOptions.addEventListener('click', e => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
});

/* ---------- 初始化 ---------- */

(async () => {
    document.documentElement.lang = i('langCode');
    contourDisplayNativeText.textContent = i('popupContourCheckboxText');

    const storage = await browser.storage.local.get(['enabled', 'injectMode', 'contourEnabled', 'rubyPosition']);
    mode = resolveInjectMode(storage);
    modeRadios.forEach(r => (r.checked = r.value === mode));
    positionSelect.value = storage['rubyPosition'] === 'under' ? 'under' : 'over';
    contourDisplayCheckbox.checked = storage['contourEnabled'] === true;

    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id;
    try {
        const url = new URL(tab?.url ?? '');
        if (url.protocol === 'http:' || url.protocol === 'https:') {
            siteHost = url.hostname;
            siteOrigin = `${url.protocol}//${url.hostname}/*`;
        }
    } catch {
        // no URL (no access to this tab)
    }
    siteSelect.value = (await currentOverride()) ?? '';
    await updateBanner();
    await showPageDetection();
})();
