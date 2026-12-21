import browser from 'webextension-polyfill';

import { readSiteOverrides, resolveInjectMode, type SiteOverride } from '../settings';
import './index.css';

const i = browser.i18n.getMessage;

const siteRow = document.getElementById('site-row') as HTMLDivElement;
const siteLabel = document.getElementById('site-label') as HTMLSpanElement;
const siteSelect = document.getElementById('site-select') as HTMLSelectElement;
const pageDetection = document.getElementById('page-detection') as HTMLDivElement;
const modeRadios = document.querySelectorAll<HTMLInputElement>('input[name="injectMode"]');
const contourDisplayNativeText = document.getElementById('contour-display-native-text') as HTMLDivElement;
const contourDisplayCheckbox = document.getElementById('contour-display-checkbox') as HTMLInputElement;
const positionSelect = document.getElementById('position-select') as HTMLSelectElement;
const openOptions = document.getElementById('open-options') as HTMLAnchorElement;
const refreshPromptText = document.getElementById('refresh-prompt-text') as HTMLParagraphElement;

/* Initialize state */
(async () => {
    document.documentElement.lang = i('langCode');
    contourDisplayNativeText.textContent = i('popupContourCheckboxText');

    const storage = await browser.storage.local.get(['enabled', 'injectMode', 'contourEnabled', 'rubyPosition']);
    const mode = resolveInjectMode(storage);
    modeRadios.forEach(r => (r.checked = r.value === mode));
    positionSelect.value = storage['rubyPosition'] === 'under' ? 'under' : 'over';
    contourDisplayCheckbox.checked = storage['contourEnabled'] === true;
})();

/* 整頁注入模式：即時生效，不需重新整理 */
modeRadios.forEach(r =>
    r.addEventListener('change', () => {
        browser.storage.local.set({ injectMode: r.value });
    })
);

/* Contour handle state change */
contourDisplayCheckbox.addEventListener('click', () => {
    browser.storage.local.set({ contourEnabled: contourDisplayCheckbox.checked });
    refreshPromptText.innerHTML = i('refreshPromptText');
});

/* 粵拼位置：即時生效，不需重新整理 */
positionSelect.addEventListener('change', () => {
    browser.storage.local.set({ rubyPosition: positionSelect.value });
});

openOptions.addEventListener('click', e => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
});

/* 本頁判斷結果：顯示這一頁讀到的語言標籤，以及自動判斷的結果與理由 */
interface PageDetection {
    inject: boolean;
    reason: string;
    tags: string[];
    injected: boolean;
    effectiveReason: string;
    site: string;
}

let currentSite = '';

function line(text: string, className?: string) {
    const div = document.createElement('div');
    if (className) div.className = className;
    div.textContent = text;
    return div;
}

async function showPageDetection() {
    try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (tab?.id === undefined) throw new Error('no tab');
        const d = (await browser.tabs.sendMessage(tab.id, { name: 'get-detection' }, { frameId: 0 })) as PageDetection;
        currentSite = d.site;
        siteLabel.textContent = `此網站（${d.site}）`;
        siteRow.hidden = false;
        const tags = d.tags.length ? d.tags.join('、') : '（無）';
        pageDetection.replaceChildren(
            line(`目前：${d.injected ? '✅ 已標粵拼' : '— 未標粵拼'}（${d.effectiveReason}）`, 'title'),
            line(
                d.effectiveReason === d.reason
                    ? `自動判斷：${d.inject ? '粵語網頁' : '非粵語網頁'}`
                    : `自動判斷：${d.inject ? '粵語網頁' : '非粵語網頁'}（${d.reason}）`
            ),
            line(`讀到的語言標籤：${tags}`)
        );
    } catch {
        siteRow.hidden = true;
        pageDetection.textContent = '此頁無法使用擴充功能（例如 chrome:// 頁面），或請重新整理此頁。';
    }
}

/* 單一網站設定 */
async function loadSiteSetting() {
    await showPageDetection();
    if (!currentSite) return;
    const overrides = readSiteOverrides(await browser.storage.local.get('siteOverrides'));
    siteSelect.value = overrides[currentSite] ?? '';
}

siteSelect.addEventListener('change', async () => {
    if (!currentSite) return;
    const overrides = readSiteOverrides(await browser.storage.local.get('siteOverrides'));
    if (siteSelect.value) overrides[currentSite] = siteSelect.value as SiteOverride;
    else delete overrides[currentSite];
    await browser.storage.local.set({ siteOverrides: overrides });
    setTimeout(showPageDetection, 300);
});

loadSiteSetting();
modeRadios.forEach(r => r.addEventListener('change', () => setTimeout(showPageDetection, 300)));
