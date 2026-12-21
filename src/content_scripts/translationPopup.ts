import browser from 'webextension-polyfill';

import type { RubyPosition, SpeakMessage, TranslationMessage } from '../settings';

/**
 * A floating card shown next to the selection:
 *   粵語原文（附粵拼） 🔊 ✕
 *   翻譯結果
 * Lives in a closed shadow root so page styles cannot break it.
 */

const STYLE = `
:host { all: initial; }
.card {
    position: fixed; z-index: 2147483647;
    width: max-content; max-width: min(460px, calc(100vw - 24px));
    max-height: min(60vh, 520px); overflow: auto;
    box-sizing: border-box; padding: 12px 14px;
    background: #fff; color: #1f1f1f;
    border: 1px solid #d0d7de; border-radius: 10px;
    box-shadow: 0 8px 28px rgba(0,0,0,.18);
    font: 15px/1.6 system-ui, -apple-system, "PingFang TC", "Microsoft JhengHei", sans-serif;
}
@media (prefers-color-scheme: dark) {
    .card { background: #202124; color: #e8eaed; border-color: #3c4043; }
    .label, .muted { color: #9aa0a6 !important; }
    button { color: #e8eaed !important; }
    button:hover { background: #3c4043 !important; }
}
.row { display: flex; align-items: flex-start; gap: 6px; }
.source { flex: 1; font-size: 18px; line-height: 2.1; word-break: break-word; }
.source ruby { ruby-position: var(--ruby-pos, over); }
.source rt { padding: 0 0.2em; font-size: 0.6em; font-family: "Segoe UI", system-ui, sans-serif; color: #1a73e8; }
.label { margin-top: 8px; font-size: 12px; color: #5f6368; }
.translation { font-size: 16px; white-space: pre-wrap; word-break: break-word; }
.muted { color: #5f6368; }
.error { color: #d93025; }
.consent { font-size: 14px; line-height: 1.6; max-width: 400px; }
.consent p { margin: 0 0 8px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; }
.actions button { width: auto; height: auto; padding: 4px 12px; font-size: 14px; border: 1px solid #d0d7de; }
.actions button.primary { background: #0f766e; color: #fff !important; border-color: #0f766e; }
.actions button.primary:hover { background: #115e59 !important; }
button {
    all: unset; cursor: pointer; flex: none;
    width: 30px; height: 30px; border-radius: 6px;
    display: grid; place-items: center; font-size: 16px; color: #3c4043;
}
button:hover { background: #f1f3f4; }
`;

let host: HTMLElement | null = null;
let root: ShadowRoot | null = null;
let currentText = '';
let anchor: DOMRect | null = null;
let awaitingConsent = false;

function selectionRect(): DOMRect | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    return rect.width || rect.height ? rect : null;
}

function close() {
    host?.remove();
    host = root = null;
    document.removeEventListener('mousedown', onOutsideClick, true);
    document.removeEventListener('keydown', onKey, true);
}

function onOutsideClick(e: MouseEvent) {
    if (host && !e.composedPath().includes(host)) close();
}

function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
}

let gapBelow = 8;

function place(card: HTMLElement) {
    const margin = 12;
    const { innerWidth: vw, innerHeight: vh } = window;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    let left: number;
    let top: number;
    if (anchor) {
        left = Math.min(Math.max(anchor.left, margin), vw - w - margin);
        top = anchor.bottom + gapBelow;
        if (top + h > vh - margin) top = Math.max(margin, anchor.top - h - 8);
    } else {
        left = (vw - w) / 2;
        top = vh * 0.2;
    }
    card.style.left = `${Math.max(margin, left)}px`;
    card.style.top = `${top}px`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

function renderSource(jyutping: [string, string | null][]): HTMLElement {
    const div = el('div', 'source');
    div.lang = 'yue';
    for (const [ch, jp] of jyutping) {
        if (jp === null) {
            div.append(ch);
        } else {
            const ruby = el('ruby', undefined, ch);
            const rt = el('rt', undefined, jp);
            ruby.append(rt);
            div.append(ruby);
        }
    }
    return div;
}

export function showTranslation(msg: TranslationMessage, rubyPosition: RubyPosition) {
    // A new request (different text or first 'loading') rebuilds the card; later
    // 'done'/'error' for the same text only fills in the result area.
    const isUpdate =
        host && msg.text === currentText && (awaitingConsent ? msg.state !== 'consent' : msg.state !== 'loading' && msg.state !== 'consent');

    if (!isUpdate) {
        close();
        currentText = msg.text;
        anchor = selectionRect();
        // When jyutping sits under the text, leave room so the card doesn't cover it.
        gapBelow = rubyPosition === 'under' ? 8 + (anchor ? anchor.height * 0.6 : 14) : 8;

        host = document.createElement('inject-jyutping-popup');
        root = host.attachShadow({ mode: 'closed' });
        const style = el('style', undefined, STYLE);
        const card = el('div', 'card');
        card.style.setProperty('--ruby-pos', rubyPosition);

        const row = el('div', 'row');
        const speakBtn = el('button', undefined, '🔊');
        speakBtn.title = '用粵語唸出來';
        speakBtn.addEventListener('click', () => {
            const m: SpeakMessage = { name: 'speak', text: msg.text };
            browser.runtime.sendMessage(m);
        });
        const closeBtn = el('button', undefined, '✕');
        closeBtn.title = '關閉 (Esc)';
        closeBtn.addEventListener('click', close);
        row.append(renderSource(msg.jyutping), speakBtn, closeBtn);

        const label = el('div', 'label', msg.targetLangName);
        const result = el('div', 'translation muted', '翻譯中…');
        result.id = 'result';

        card.append(row, label, result);
        root.append(style, card);
        document.documentElement.append(host);
        place(card);

        document.addEventListener('mousedown', onOutsideClick, true);
        document.addEventListener('keydown', onKey, true);
    }

    const result = root?.getElementById('result');
    if (!result) return;
    awaitingConsent = msg.state === 'consent';
    if (msg.state === 'consent') {
        result.className = 'consent';
        const agree = el('button', 'primary', '同意並翻譯');
        const cancel = el('button', undefined, '取消');
        agree.addEventListener('click', () => {
            browser.runtime.sendMessage({ name: 'translate-consent', text: msg.text });
        });
        cancel.addEventListener('click', close);
        const actions = el('div', 'actions');
        actions.append(cancel, agree);
        result.replaceChildren(
            el('p', undefined, '翻譯功能會把你選取的文字傳送到 Google 翻譯，由 Google 處理並回傳翻譯結果。'),
            el('p', undefined, '本擴充功能不會收集、儲存或傳送其他任何資料，只有在你按下「翻譯」時才會傳送。你可以隨時在設定頁撤回同意。'),
            actions
        );
    } else if (msg.state === 'loading') {
        result.className = 'translation muted';
        result.textContent = '翻譯中…';
    } else if (msg.state === 'done') {
        result.className = 'translation';
        result.textContent = msg.translation || '（沒有翻譯結果）';
    } else if (msg.state === 'error') {
        result.className = 'translation error';
        result.textContent = `翻譯失敗：${msg.error ?? '未知錯誤'}`;
    }
    const card = root?.querySelector('.card') as HTMLElement | null;
    if (card) place(card);
}

/** 簡短提示（例如按了快捷鍵但沒有選取文字），1.8 秒後自動消失。 */
export function showToast(text: string, durationMs = 1800) {
    const toastHost = document.createElement('inject-jyutping-toast');
    const shadow = toastHost.attachShadow({ mode: 'closed' });
    const style = el(
        'style',
        undefined,
        `:host { all: initial; }
        div { position: fixed; z-index: 2147483647; left: 50%; bottom: 32px; transform: translateX(-50%);
              padding: 8px 16px; border-radius: 8px; background: rgba(32,33,36,.92); color: #fff;
              font: 14px/1.5 system-ui, -apple-system, "PingFang TC", "Microsoft JhengHei", sans-serif;
              box-shadow: 0 4px 16px rgba(0,0,0,.2); max-width: min(520px, calc(100vw - 48px)); }`
    );
    shadow.append(style, el('div', undefined, text));
    document.documentElement.append(toastHost);
    setTimeout(() => toastHost.remove(), durationMs);
}
