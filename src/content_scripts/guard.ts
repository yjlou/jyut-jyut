/**
 * The background script may re-inject this content script into tabs whose old copy
 * was disconnected (extension reloaded / updated). If a *live* copy is already
 * running in this frame, abort so features don't run twice.
 */
declare const chrome: any;

const g = globalThis as { __injectJyutpingAlive?: () => boolean };

if (g.__injectJyutpingAlive?.()) {
    throw new Error('inject-jyutping: content script already running in this frame');
}

g.__injectJyutpingAlive = () => {
    try {
        // An orphaned content script loses access to the extension runtime.
        return Boolean(chrome.runtime?.id);
    } catch {
        return false;
    }
};

export {};
