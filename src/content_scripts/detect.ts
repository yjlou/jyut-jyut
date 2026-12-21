/* ------------------------------------------------------------------ */
/* 1. 以語言標籤為主的判斷                                              */
/* ------------------------------------------------------------------ */

/** 粵語或港澳地區的語言標籤：yue、zh-yue、zh-HK、zh-Hant-HK、zh-MO、zh-Hant-MO … */
export function isCantoneseTag(tag: string): boolean {
    const t = tag.trim().replace(/_/g, '-');
    return /^(yue|zh-yue)(-|$)/i.test(t) || /^zh(-han[st])?-(hk|mo)(-|$)/i.test(t);
}

/** 明確是「非粵語」的中文地區：zh-TW、zh-CN、zh-SG、zh-Hant-TW、zh-Hans-CN、cmn… */
export function isNonCantoneseChineseTag(tag: string): boolean {
    const t = tag.trim().replace(/_/g, '-');
    return /^zh(-han[st])?-(tw|cn|sg|my)(-|$)/i.test(t) || /^zh-hans(-|$)/i.test(t) || /^(cmn|wuu|nan|hak)(-|$)/i.test(t);
}

/** 沒有地區資訊的中文標籤：zh、zh-Hant、zh-Hans。這種標籤無法判斷是不是粵語。 */
export function isGenericChineseTag(tag: string): boolean {
    return /^zh(-han[st])?$/i.test(tag.trim().replace(/_/g, '-'));
}

/* ------------------------------------------------------------------ */
/* 0. 網頁本身已經附有粵拼                                              */
/* ------------------------------------------------------------------ */

/** 漢字後面緊接括號粵拼，例如「海(hoi2)」「闊（fut3）」「天[tin1]」。 */
export const INLINE_JYUTPING = /[\p{Unified_Ideograph}]\s*[(（\[]\s*[a-z]{1,6}[1-6]\s*[)）\]]/giu;
/** 連續 4 個以上帶聲調數字的拼音音節，例如另起一行的「hoi2 fut3 tin1 hung1」。 */
export const JYUTPING_RUN = /(?:^|[^a-z0-9])(?:[a-z]{1,6}[1-6][\s'·-]+){3,}[a-z]{1,6}[1-6](?![a-z0-9])/gi;

/** 這段文字是否已經帶有粵拼（強迫開啟時用來跳過這種文字節點，避免重複標註）。 */
export function hasInlineJyutping(text: string): boolean {
    INLINE_JYUTPING.lastIndex = 0;
    JYUTPING_RUN.lastIndex = 0;
    return INLINE_JYUTPING.test(text) || JYUTPING_RUN.test(text);
}

/** 計算網頁上已有的粵拼標註數量：括號粵拼、成串拼音，以及別人做的 <ruby> 粵拼（不含本擴充功能的）。 */
export function countExistingJyutping(doc: Document, text: string): number {
    const inline = text.match(INLINE_JYUTPING)?.length ?? 0;
    const runs = text.match(JYUTPING_RUN)?.length ?? 0;
    let ruby = 0;
    for (const rt of doc.querySelectorAll('ruby:not(.inject-jyutping) rt')) {
        if (/^\s*[a-z]{1,6}[1-6]\s*$/i.test(rt.textContent ?? '') && ++ruby >= 50) break;
    }
    return inline + runs * 4 + ruby;
}

/** 至少 3 處就視為「網頁已附粵拼」。 */
export const MIN_EXISTING_JYUTPING = 3;

export interface Detection {
    inject: boolean;
    /** 給使用者看的判斷理由 */
    reason: string;
    /** 讀到的所有語言標籤 */
    tags: string[];
}

/**
 * 規則：
 *  0. 網頁本身已經附有粵拼 → 不開啟（避免粵拼疊粵拼）。
 *  1. 任一語言標籤是粵語／港澳（yue、zh-HK、zh-MO…）→ 開啟。
 *  2. 標籤明確是非粵語的中文地區（zh-TW、zh-CN、zh-Hans…）→ 不開啟。
 *  3. 其他情況 → 看內容是不是口語粵文。包括：沒有標籤、籠統的 zh / zh-Hant，
 *     以及標成其他語言（例如 en / en-US）——很多中文網站的範本預設就是 en-US，不可靠。
 */
export function decide(tags: string[], pageText: () => string, existingJyutping = 0): Detection {
    const clean = tags.map(t => t.trim()).filter(Boolean);
    if (existingJyutping >= MIN_EXISTING_JYUTPING) {
        return { inject: false, reason: `網頁已附粵拼（偵測到 ${existingJyutping} 處），不重複標註`, tags: clean };
    }
    const canto = clean.find(isCantoneseTag);
    if (canto) return { inject: true, reason: `語言標籤 ${canto}`, tags: clean };
    const nonCanto = clean.find(isNonCantoneseChineseTag);
    if (nonCanto) return { inject: false, reason: `語言標籤 ${nonCanto}`, tags: clean };
    const { markers, ratio } = scoreCantonese(pageText());
    const pct = `${(ratio * 100).toFixed(1)}%`;
    const label = !clean.length
        ? '沒有語言標籤'
        : clean.every(isGenericChineseTag)
          ? `只有籠統標籤 ${clean[0]}`
          : `標籤 ${clean[0]} 不足以判斷`;
    return markers >= MIN_MARKERS && ratio >= MIN_RATIO
        ? { inject: true, reason: `${label}，內容是口語粵文（粵語字 ${pct}）`, tags: clean }
        : { inject: false, reason: `${label}，內容不像口語粵文（粵語字 ${pct}）`, tags: clean };
}

/** 讀取網頁上所有語言相關標籤。 */
export function readPageLangTags(doc: Document): string[] {
    const html = doc.documentElement;
    const tags = [html.lang, html.getAttribute('xml:lang') ?? '', doc.body?.lang ?? ''];
    const meta = doc.querySelector<HTMLMetaElement>('meta[http-equiv="content-language" i]');
    if (meta?.content) tags.push(...meta.content.split(','));
    const og = doc.querySelector<HTMLMetaElement>('meta[property="og:locale" i]');
    if (og?.content) tags.push(og.content);
    return tags;
}

/* ------------------------------------------------------------------ */
/* 2. 沒有可用標籤時，看內容                                            */
/* ------------------------------------------------------------------ */

/**
 * 判斷一段文字是不是「口語粵文」。
 *
 * 只看 lang 標籤不可靠：很多網站依瀏覽器偏好語言把頁面標成 zh-HK，內容卻是
 * 書面中文（甚至簡體）。所以除了明確標示 yue 的網頁，其他網頁要看內容裡
 * 粵語特有字的比例。
 */

/** 粵語口語特有、在書面中文（台灣／大陸／香港書面語）幾乎不出現的字。 */
const CANTONESE_MARKERS = new Set(
    Array.from('嘅咗喺嚟啲哋冇嘢噉咩嗰嘞啱囉喎諗瞓㗎啩啫攞搵揾畀佢唔睇咁乜嘥嚿嚡啖咪冚')
);

const HAN = /[\p{Unified_Ideograph}]/u;

export interface CantoneseScore {
    han: number;
    markers: number;
    ratio: number;
}

export function scoreCantonese(text: string): CantoneseScore {
    let han = 0;
    let markers = 0;
    for (const ch of text) {
        if (!HAN.test(ch)) continue;
        han++;
        if (CANTONESE_MARKERS.has(ch)) markers++;
    }
    return { han, markers, ratio: han ? markers / han : 0 };
}

/** 至少 5 個特有字，且佔漢字 2% 以上，才算口語粵文。 */
export const MIN_MARKERS = 5;
export const MIN_RATIO = 0.02;

export function looksCantonese(text: string): boolean {
    const { markers, ratio } = scoreCantonese(text);
    return markers >= MIN_MARKERS && ratio >= MIN_RATIO;
}

/** 取網頁可見文字樣本（略過 script/style 等），最多約 maxChars 個字元。 */
export function samplePageText(root: Node, maxChars = 20000): string {
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'RT']);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: node =>
            node.parentElement && skip.has(node.parentElement.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let out = '';
    while (out.length < maxChars && walker.nextNode()) out += walker.currentNode.nodeValue ?? '';
    return out;
}
