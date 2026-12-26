export interface NormalizedEntry {
    uid: number;
    displayIndex?: number;
    order: number;
    comment: string;
    keys: string[];
    content: string;
    constant: boolean;
    disable: boolean;
}

export interface ParsedWorldbook {
    bookName?: string;
    sourceKind: 'worldbook' | 'character_book';
    entries: NormalizedEntry[];
}

const WORLDBOOK_ENTRY_KEYS = [
    'key',
    'keys',
    'uid',
    'id',
    'comment',
    'constant',
    'order',
    'insertion_order',
    'displayIndex',
    'disable',
    'enabled',
    'selective',
    'selectiveLogic',
    'position',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length > 0);
}

function looksLikeWorldbookEntry(item: unknown): item is Record<string, unknown> {
    if (!isPlainObject(item)) return false;
    if (typeof item.content !== 'string') return false;
    return WORLDBOOK_ENTRY_KEYS.some((k) => k in item);
}

function extractRawEntries(data: unknown): {
    rawList: unknown[];
    sourceKind: 'worldbook' | 'character_book';
    bookName?: string;
} | null {
    if (!isPlainObject(data)) return null;

    // 1. Standard SillyTavern World Info: { entries: { ... } | [ ... ] }
    if ('entries' in data) {
        const rawEntries = data.entries;
        if (Array.isArray(rawEntries)) {
            if (rawEntries.length === 0) {
                const topKeys = Object.keys(data);
                const allowedEmptyTop = topKeys.every((k) =>
                    ['entries', 'name', 'originalData', 'extensions'].includes(k),
                );
                if (!allowedEmptyTop) return null;
                return {
                    rawList: [],
                    sourceKind: 'worldbook',
                    bookName: typeof data.name === 'string' ? data.name : undefined,
                };
            }
            if (rawEntries.some(looksLikeWorldbookEntry)) {
                return {
                    rawList: rawEntries,
                    sourceKind: 'worldbook',
                    bookName: typeof data.name === 'string' ? data.name : undefined,
                };
            }
            return null;
        }
        if (isPlainObject(rawEntries)) {
            const values = Object.values(rawEntries);
            if (values.length === 0) {
                const topKeys = Object.keys(data);
                const allowedEmptyTop = topKeys.every((k) =>
                    ['entries', 'name', 'originalData', 'extensions'].includes(k),
                );
                if (!allowedEmptyTop) return null;
                return {
                    rawList: [],
                    sourceKind: 'worldbook',
                    bookName: typeof data.name === 'string' ? data.name : undefined,
                };
            }
            if (values.some(looksLikeWorldbookEntry)) {
                return {
                    rawList: values,
                    sourceKind: 'worldbook',
                    bookName: typeof data.name === 'string' ? data.name : undefined,
                };
            }
            return null;
        }
    }

    // 2. Character Card V2/V3 embedded lorebook: data.character_book or character_book
    const charBook = isPlainObject(data.data) && isPlainObject(data.data.character_book)
        ? data.data.character_book
        : isPlainObject(data.character_book)
            ? data.character_book
            : null;

    if (charBook && 'entries' in charBook) {
        const rawEntries = charBook.entries;
        const values = Array.isArray(rawEntries)
            ? rawEntries
            : isPlainObject(rawEntries)
                ? Object.values(rawEntries)
                : null;
        if (values && (values.length === 0 || values.some(looksLikeWorldbookEntry))) {
            return {
                rawList: values,
                sourceKind: 'character_book',
                bookName: typeof charBook.name === 'string' ? charBook.name : undefined,
            };
        }
    }

    return null;
}

function normalizeEntry(raw: Record<string, unknown>, fallbackIndex: number): NormalizedEntry {
    const uidRaw = raw.uid ?? raw.id ?? fallbackIndex;
    const uid = Number(uidRaw);

    const displayIndexRaw = raw.displayIndex;
    const displayIndex =
        typeof displayIndexRaw === 'number' && !Number.isNaN(displayIndexRaw)
            ? displayIndexRaw
            : undefined;

    const orderRaw = raw.order ?? raw.insertion_order ?? 0;
    const order = Number(orderRaw);

    const commentRaw = typeof raw.comment === 'string'
        ? raw.comment
        : typeof raw.name === 'string'
            ? raw.name
            : '';

    const keys = toStringArray(raw.key ?? raw.keys);
    const content = typeof raw.content === 'string' ? raw.content : '';
    const constant = Boolean(raw.constant);

    let disable = false;
    if (typeof raw.disable === 'boolean') {
        disable = raw.disable;
    } else if (typeof raw.enabled === 'boolean') {
        disable = !raw.enabled;
    }

    return {
        uid: Number.isNaN(uid) ? fallbackIndex : uid,
        displayIndex,
        order: Number.isNaN(order) ? 0 : order,
        comment: commentRaw.trim(),
        keys,
        content,
        constant,
        disable,
    };
}

export function sortEntries(entries: NormalizedEntry[]): NormalizedEntry[] {
    const hasDisplayIndex = entries.some(
        (e) => typeof e.displayIndex === 'number' && !Number.isNaN(e.displayIndex),
    );

    return entries.slice().sort((a, b) => {
        if (hasDisplayIndex) {
            const da = typeof a.displayIndex === 'number' ? a.displayIndex : Number.MAX_SAFE_INTEGER;
            const db = typeof b.displayIndex === 'number' ? b.displayIndex : Number.MAX_SAFE_INTEGER;
            if (da !== db) return da - db;
        }
        if (a.uid !== b.uid) return a.uid - b.uid;
        return a.order - b.order;
    });
}

export function parseWorldbookText(text: string): ParsedWorldbook | null {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) return null;

    let parsed: unknown;
    try {
        parsed = JSON.parse(trimmed);
    } catch {
        return null;
    }

    const extracted = extractRawEntries(parsed);
    if (!extracted) return null;

    const normalized: NormalizedEntry[] = [];
    extracted.rawList.forEach((item, idx) => {
        if (isPlainObject(item)) {
            normalized.push(normalizeEntry(item, idx));
        }
    });

    return {
        bookName: extracted.bookName,
        sourceKind: extracted.sourceKind,
        entries: sortEntries(normalized),
    };
}

export function isWorldbookJsonText(text: string): boolean {
    return parseWorldbookText(text) !== null;
}

export function formatEntryHeader(entry: NormalizedEntry, index: number): string {
    const parts: string[] = [];
    parts.push(`#${index + 1}`);
    if (entry.comment) parts.push(entry.comment);
    if (entry.keys.length > 0) parts.push(`[${entry.keys.join(', ')}]`);
    if (entry.constant) parts.push('常驻');
    if (entry.disable) parts.push('已禁用');
    return parts.join(' · ');
}

export function buildMergedPlainText(
    entries: NormalizedEntry[],
    options: { includeDisabled: boolean; showHeaders: boolean },
): string {
    const visible = entries.filter((e) => options.includeDisabled || !e.disable);
    if (visible.length === 0) return '';

    if (!options.showHeaders) {
        return visible
            .map((e) => e.content.trimEnd())
            .filter((t) => t.length > 0)
            .join('\n\n');
    }

    return visible
        .map((entry, idx) => {
            const header = `━━━ ${formatEntryHeader(entry, idx)} ━━━`;
            const body = entry.content.trimEnd();
            return body ? `${header}\n${body}` : `${header}\n(空条目)`;
        })
        .join('\n\n');
}
