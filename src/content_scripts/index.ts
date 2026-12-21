import './guard';
import browser from 'webextension-polyfill';

import MessageManager from '../MessageManager';
import { AUTO_HINT_SHOWN, AUTO_PROMPT_DISMISSED, DEFAULTS, readHostSet, readSiteOverrides, resolveInjectMode, type InjectMode, type SiteOverrides, type HotkeyMessage, type RubyPosition, type TranslationMessage } from '../settings';
import { countExistingJyutping, decide, hasInlineJyutping, readPageLangTags, samplePageText, type Detection } from './detect';
import { showToast, showTranslation } from './translationPopup';
import './index.css';

/**
 * Check if a string contains Chinese characters.
 * @param s The string to be checked
 * @return Whether the string contains at least one Chinese character.
 */
function hasHanChar(s: string): boolean {
    return /[\p{Unified_Ideograph}\u3006\u3007]/u.test(s);
}

/**
 * Determine whether an HTML element should be handled by inject-jyutping
 * by checking its lang tag.
 * @param lang The lang tag of an HTML element
 * @return If the lang tag is reasonable to be handled, returns
 * true. Otherwise returns false.
 */
function isTargetLang(locale: string): boolean {
    const [lang] = locale.split('-', 1);
    return lang !== 'ja' && lang !== 'ko' && lang !== 'vi';
}

/**
 * Create a ruby element with the character and the pronunciation.
 * @param ch The character in a ruby element
 * @param pronunciation The pronunciation in a ruby element
 * @return The ruby element
 */
function makeRuby(ch: string, pronunciation: string): Element {
    const ruby = document.createElement('ruby');
    ruby.classList.add('inject-jyutping');
    ruby.textContent = ch;

    const rt = document.createElement('rt');
    rt.lang = 'yue-Latn';
    rt.dataset['content'] = pronunciation;
    ruby.appendChild(rt);

    return ruby;
}

const port = browser.runtime.connect();
const mm: MessageManager<{ convert(msg: string): [string, string | null][] }> = new MessageManager(port);
const mo = new MutationObserver(changes => {
    for (const change of changes) {
        for (const node of change.addedNodes) {
            const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode;
            forEachText(node, convertText, ((element as Element)?.closest?.('[lang]') as HTMLElement)?.lang);
        }
    }
});

function forEachText(node: Node, callback: (node: Node) => void, lang = '') {
    if (!isTargetLang(lang)) {
        return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue || '';
        // Text that already carries jyutping, e.g. 「海(hoi2) 闊(fut3)」, is left alone.
        if (hasHanChar(text) && !hasInlineJyutping(text)) {
            callback(node);
        }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
        // Ignore certain HTML elements
        if (['RUBY', 'OPTION', 'TEXTAREA', 'SCRIPT', 'STYLE'].includes(node.nodeName)) {
            return;
        }
        for (const child of node.childNodes) {
            forEachText(child, callback, (node as HTMLElement).lang);
        }
    }
}

const toneReplacements: Record<string, string> = {
  '1': 'ˉ¹',
  '2': '´²',
  '3': '-³',
  '4': 'ˎ₄',
  '5': 'ˏ₅',
  '6': 'ˍ₆'
};

const regex = /[1-6]/g;

async function convertText(node: Node, force = false) {
    const conversionResults = await mm.sendMessage('convert', node.nodeValue || '');
    const newNodes = document.createDocumentFragment();
    for (const [k, v] of conversionResults) {
        if (v === null) {
            newNodes.appendChild(document.createTextNode(k));
        } else {
            const processedV = contourEnabled
                ? v.replace(regex, digit => toneReplacements[digit])
                : v;
            newNodes.appendChild(makeRuby(k, processedV));
        }
    }
    if ((injected || force) && node.isConnected) {
        node.parentNode?.replaceChild(newNodes, node);
    }
}

let injected = false;

/** 整頁注入粵拼，並持續處理之後新增的內容。 */
function init() {
    if (injected) return;
    injected = true;
    forEachText(document.body, convertText, document.body.lang || document.documentElement.lang);
    // Listen for new added nodes, or content changes of nodes
    mo.observe(document.body, {
        characterData: true,
        childList: true,
        subtree: true,
    });
}

/** 移除已注入的粵拼，還原成原本的文字（切換成「關閉」時即時生效）。 */
function uninject() {
    if (!injected) return;
    injected = false;
    mo.disconnect();
    const parents = new Set<Node>();
    for (const ruby of document.querySelectorAll('ruby.inject-jyutping')) {
        const parent = ruby.parentNode;
        if (!parent) continue;
        // The <rt> has no text of its own (jyutping is drawn by CSS), so textContent is the character.
        parent.replaceChild(document.createTextNode(ruby.textContent ?? ''), ruby);
        parents.add(parent);
    }
    parents.forEach(p => p.normalize());
}

function detectPage(): Detection {
    const text = document.body ? samplePageText(document.body) : '';
    return decide(readPageLangTags(document), () => text, countExistingJyutping(document, text));
}

/* ---------- 有效模式：全域模式 + 單一網站設定 ---------- */

let globalMode: InjectMode = 'auto';
let siteOverrides: SiteOverrides = {};

/** 此分頁的網站：iframe 用最上層網頁的網站（和工具列視窗看到的一致）。 */
function siteHost(): string {
    try {
        const origins = location.ancestorOrigins;
        if (origins && origins.length) return new URL(origins[origins.length - 1]!).hostname;
    } catch {
        // ignore
    }
    return location.hostname;
}

interface Effective {
    inject: boolean;
    reason: string;
    /** 是否需要繼續觀察新內容再判斷（只有自動判斷、且目前判定不開啟時） */
    watch: boolean;
}

function effective(): Effective {
    if (globalMode === 'off') return { inject: false, reason: '整頁注入已設為「關閉」', watch: false };
    const site = siteOverrides[siteHost()];
    if (site === 'on') return { inject: true, reason: '此網站設為「一律開啟」', watch: false };
    if (site === 'off') return { inject: false, reason: '此網站設為「一律不開啟」', watch: false };
    if (globalMode === 'force') return { inject: true, reason: '整頁注入設為「強迫開啟」', watch: false };
    const d = detectPage();
    return { inject: d.inject, reason: d.reason, watch: !d.inject };
}

/* ---------- 自動判斷：內容晚載入（App、單頁網站）時持續判斷 ---------- */

let watchTimer = 0;
const watcher = new MutationObserver(changes => {
    const hasNewHan = changes.some(c =>
        c.type === 'characterData'
            ? hasHanChar(c.target.nodeValue ?? '')
            : Array.from(c.addedNodes).some(n => hasHanChar(n.textContent ?? ''))
    );
    if (!hasNewHan || watchTimer) return;
    // Throttle: at most one re-check every 1.5 s.
    watchTimer = window.setTimeout(() => {
        watchTimer = 0;
        const e = effective();
        if (e.inject) {
            stopWatching();
            init();
        }
    }, 1500);
});

function startWatching() {
    if (document.body) watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function stopWatching() {
    watcher.disconnect();
    clearTimeout(watchTimer);
    watchTimer = 0;
}

function applyEffectiveMode() {
    stopWatching();
    const e = effective();
    if (e.inject) {
        init();
        return;
    }
    uninject();
    if (e.watch) startWatching();
}

browser.runtime.onMessage.addListener(msg => {
    if (typeof msg === 'object' && msg && 'name' in msg) {
        if (msg.name === 'do-inject-jyutping') {
            init();
        } else if (msg.name === 'show-translation') {
            showTranslation(msg as TranslationMessage, rubyPosition);
        } else if (msg.name === 'hotkey') {
            handleHotkey(msg as HotkeyMessage);
        } else if (msg.name === 'toggle-page' && window === window.top) {
            if (injected) {
                stopWatching();
                uninject();
            } else {
                init();
                maybeHintAutoAnnotate();
            }
            return Promise.resolve({ injected });
        } else if (msg.name === 'get-detection' && window === window.top) {
            const e = effective();
            return Promise.resolve({ ...detectPage(), injected, effectiveReason: e.reason, site: siteHost() });
        }
    }
    return undefined;
});

/**
 * 目前選取的文字。輸入框 / 文字區域內的選取不在 window.getSelection() 裡，要另外讀。
 * 粵拼是用 CSS 畫出來的，不會混進選取文字。
 */
function getSelectedText(): string {
    const el = document.activeElement;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        try {
            const text = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0).trim();
            if (text) return text;
        } catch {
            // Some input types (email, number) don't expose a selection.
        }
    }
    return (window.getSelection()?.toString() ?? '').trim();
}

/** 快捷鍵：每個 frame 都會收到，只有焦點所在、且有選取文字的 frame 處理。 */
/**
 * 使用者手動標註了一個看起來是粵語的網頁，而這個網站還沒開自動標註：
 * 在網頁上提示一次（每個網站只提示一次）。網頁無法直接請求權限，所以只能
 * 請使用者點工具列圖示。
 */
async function maybeHintAutoAnnotate() {
    const manual = (globalThis as { __jyutJyutManual?: boolean }).__jyutJyutManual;
    if (!manual || globalMode === 'off') return;
    const host = siteHost();
    if (!host || siteOverrides[host]) return;
    const stored = await browser.storage.local.get([AUTO_HINT_SHOWN, AUTO_PROMPT_DISMISSED]);
    const shown = readHostSet(stored, AUTO_HINT_SHOWN);
    if (shown[host] || readHostSet(stored, AUTO_PROMPT_DISMISSED)[host]) return;
    if (!detectPage().inject) return;
    shown[host] = true;
    await browser.storage.local.set({ [AUTO_HINT_SHOWN]: shown });
    showToast('這個網站看起來是粵語網頁。想以後打開就自動標上粵拼？點工具列的「閱粵伴讀」圖示，按「自動標註這個網站」。', 7000);
}

/* ---------- 為選取的文字標註粵拼（Alt+Q／右鍵）；再按一次移除 ---------- */

const SKIP_PARENTS = new Set(['RUBY', 'RT', 'SCRIPT', 'STYLE', 'TEXTAREA', 'OPTION', 'NOSCRIPT']);

function annotateSelection() {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        showToast('輸入框裡的文字無法標註粵拼');
        return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        showToast('請先選取要標註粵拼的文字');
        return;
    }
    const range = sel.getRangeAt(0);

    // Already annotated inside the selection → remove (toggle off).
    const existing = Array.from(document.querySelectorAll('ruby.inject-jyutping')).filter(r => range.intersectsNode(r));
    if (existing.length) {
        const parents = new Set<Node>();
        for (const ruby of existing) {
            const parent = ruby.parentNode;
            if (!parent) continue;
            parent.replaceChild(document.createTextNode(ruby.textContent ?? ''), ruby);
            parents.add(parent);
        }
        parents.forEach(p => p.normalize());
        sel.removeAllRanges();
        return;
    }

    // Split partially selected text nodes so only the selected characters are annotated.
    let sc = range.startContainer;
    let so = range.startOffset;
    let ec = range.endContainer;
    const eo = range.endOffset;
    if (ec.nodeType === Node.TEXT_NODE && eo < (ec as Text).length) (ec as Text).splitText(eo);
    if (sc.nodeType === Node.TEXT_NODE && so > 0) {
        const rest = (sc as Text).splitText(so);
        if (ec === sc) ec = rest;
        sc = rest;
        so = 0;
    }
    range.setStart(sc, so);
    range.setEnd(ec, ec.nodeType === Node.TEXT_NODE ? (ec as Text).length : eo);

    const targets: Text[] = [];
    const root = range.commonAncestorContainer;
    const consider = (n: Node) => {
        const parent = n.parentElement;
        if (!parent || SKIP_PARENTS.has(parent.nodeName) || parent.isContentEditable) return;
        if (parent.closest('ruby')) return;
        const text = n.nodeValue ?? '';
        if (hasHanChar(text) && !hasInlineJyutping(text) && range.intersectsNode(n)) targets.push(n as Text);
    };
    if (root.nodeType === Node.TEXT_NODE) {
        consider(root);
    } else {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) consider(walker.currentNode);
    }
    if (!targets.length) {
        showToast('選取的文字裡沒有可以標註的漢字');
        return;
    }
    sel.removeAllRanges();
    targets.forEach(t => convertText(t, true));
}

function handleHotkey(msg: HotkeyMessage) {
    if (!document.hasFocus()) return;
    // In the top frame, if focus is inside an iframe, let that iframe handle it.
    if (window === window.top && document.activeElement instanceof HTMLIFrameElement) return;
    if (msg.action === 'annotate') {
        annotateSelection();
        return;
    }
    const text = getSelectedText();
    if (!text) {
        showToast(msg.action === 'speak' ? '請先選取要唸出來的文字' : '請先選取要翻譯的文字');
        return;
    }
    browser.runtime.sendMessage({ name: msg.action, text });
}

let contourEnabled: boolean = false;
let rubyPosition: RubyPosition = DEFAULTS.rubyPosition;

/** 粵拼位置：在 <html> 上設定屬性，CSS 依此切換 ruby-position，不需重新整理頁面。 */
function applyRubyPosition(pos: RubyPosition) {
    rubyPosition = pos === 'under' ? 'under' : 'over';
    document.documentElement.setAttribute('data-inject-jyutping-position', rubyPosition);
}

browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const position = changes['rubyPosition'];
    if (position) {
        applyRubyPosition(position.newValue as RubyPosition);
    }
    const mode = changes['injectMode'];
    if (mode) globalMode = resolveInjectMode({ injectMode: mode.newValue });
    const sites = changes['siteOverrides'];
    if (sites) siteOverrides = readSiteOverrides({ siteOverrides: sites.newValue });
    if (mode || sites) applyEffectiveMode();
});

async function autoInit() {
    const storage = await browser.storage.local.get(['enabled', 'injectMode', 'siteOverrides', 'contourEnabled', 'rubyPosition']);
    contourEnabled = storage['contourEnabled'] === true;
    applyRubyPosition((storage['rubyPosition'] as RubyPosition) ?? DEFAULTS.rubyPosition);
    globalMode = resolveInjectMode(storage);
    siteOverrides = readSiteOverrides(storage);
    // Injected on demand (toolbar icon, shortcut, right-click) on a site without
    // granted access: wait for the user's command instead of annotating by itself.
    if ((globalThis as { __jyutJyutManual?: boolean }).__jyutJyutManual) return;
    applyEffectiveMode();
}

autoInit();
