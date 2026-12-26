(function () {
    // @ts-ignore
    const vscode = acquireVsCodeApi();

    const state = {
        title: '',
        entries: [],
        sourceKind: 'worldbook',
        position: null,
        error: null,
        showHeaders: true,
        includeDisabled: true,
        fontSize: 14,
        findQuery: '',
        matchIndex: -1,
        matchNodes: [],
    };

    const els = {
        bookTitle: document.getElementById('bookTitle'),
        bookMeta: document.getElementById('bookMeta'),
        readerBody: document.getElementById('readerBody'),
        findInput: document.getElementById('findInput'),
        findCount: document.getElementById('findCount'),
        findPrev: document.getElementById('findPrev'),
        findNext: document.getElementById('findNext'),
        toggleHeaders: document.getElementById('toggleHeaders'),
        toggleDisabled: document.getElementById('toggleDisabled'),
        copyBtn: document.getElementById('copyBtn'),
        prevBtn: document.querySelector('.wbr-prev-btn'),
        nextBtn: document.querySelector('.wbr-next-btn'),
    };

    const isSidePreview = document.body.dataset.mode === 'preview';

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeRegExp(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function formatEntryHeader(entry, index) {
        const parts = [`#${index + 1}`];
        if (entry.comment) parts.push(entry.comment);
        if (Array.isArray(entry.keys) && entry.keys.length > 0) {
            parts.push(`[${entry.keys.join(', ')}]`);
        }
        if (entry.constant) parts.push('常驻');
        if (entry.disable) parts.push('已禁用');
        return parts.join(' · ');
    }

    function buildMergedPlainText() {
        const visible = state.entries.filter((e) => state.includeDisabled || !e.disable);
        if (visible.length === 0) return '';

        if (!state.showHeaders) {
            return visible
                .map((e) => (e.content || '').trimEnd())
                .filter((t) => t.length > 0)
                .join('\n\n');
        }

        return visible
            .map((entry, idx) => {
                const header = `━━━ ${formatEntryHeader(entry, idx)} ━━━`;
                const body = (entry.content || '').trimEnd();
                return body ? `${header}\n${body}` : `${header}\n(空条目)`;
            })
            .join('\n\n');
    }

    function highlightTextToHtml(text, query) {
        const safe = escapeHtml(text);
        const trimmed = query.trim();
        if (!trimmed) return safe;

        try {
            const re = new RegExp(escapeRegExp(trimmed), 'gi');
            return safe.replace(re, (m) => `<mark class="wbr-mark">${m}</mark>`);
        } catch {
            return safe;
        }
    }

    function applySettingsToDom() {
        const sizePx = `${state.fontSize}px`;
        document.documentElement.style.setProperty('--wbr-font-size', sizePx);
        if (els.readerBody) {
            els.readerBody.style.fontSize = sizePx;
        }
        if (els.toggleHeaders) els.toggleHeaders.checked = state.showHeaders;
        if (els.toggleDisabled) els.toggleDisabled.checked = state.includeDisabled;
    }

    function updateMatchStatus(scrollToActive) {
        const nodes = state.matchNodes;
        nodes.forEach((n) => n.classList.remove('active'));

        if (!state.findQuery.trim()) {
            els.findCount.textContent = '';
            els.findPrev.disabled = true;
            els.findNext.disabled = true;
            return;
        }

        if (nodes.length === 0) {
            els.findCount.textContent = '0/0';
            els.findPrev.disabled = true;
            els.findNext.disabled = true;
            return;
        }

        els.findPrev.disabled = false;
        els.findNext.disabled = false;

        if (state.matchIndex < 0 || state.matchIndex >= nodes.length) {
            state.matchIndex = 0;
        }

        const current = nodes[state.matchIndex];
        current.classList.add('active');
        els.findCount.textContent = `${state.matchIndex + 1}/${nodes.length}`;

        if (scrollToActive) {
            current.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
    }

    function jumpMatch(delta) {
        const len = state.matchNodes.length;
        if (len === 0) return;
        state.matchIndex = (state.matchIndex + delta + len) % len;
        updateMatchStatus(true);
    }

    function renderContent(resetScroll) {
        applySettingsToDom();
        els.bookTitle.textContent = state.title || '未选择世界书';

        if (state.error) {
            els.bookMeta.textContent = '无法解析为世界书';
            els.readerBody.innerHTML = `<div class="wbr-empty">${escapeHtml(state.error)}</div>`;
            state.matchNodes = [];
            state.matchIndex = -1;
            updateMatchStatus(false);
            return;
        }

        const allEntries = state.entries || [];
        const visibleEntries = allEntries.filter((e) => state.includeDisabled || !e.disable);
        const disabledCount = allEntries.length - visibleEntries.length;
        const totalChars = visibleEntries.reduce(
            (sum, e) => sum + (e.content ? e.content.length : 0),
            0,
        );

        const metaParts = [
            `${visibleEntries.length} 条${disabledCount > 0 ? ` (已隐藏 ${disabledCount} 条禁用)` : ''}`,
            `${totalChars.toLocaleString()} 字`,
        ];
        if (state.sourceKind === 'character_book') {
            metaParts.push('角色卡内嵌世界书');
        }
        if (state.position && state.position.total > 1) {
            metaParts.push(`同目录 ${state.position.index + 1}/${state.position.total}`);
        }
        els.bookMeta.textContent = metaParts.join(' · ');

        if (visibleEntries.length === 0) {
            els.readerBody.innerHTML = '<div class="wbr-empty">该世界书没有可显示的条目。</div>';
            state.matchNodes = [];
            state.matchIndex = -1;
            updateMatchStatus(false);
            return;
        }

        const findQuery = state.findQuery.trim();
        if (!state.showHeaders) {
            const plain = buildMergedPlainText();
            const html = highlightTextToHtml(plain, findQuery);
            els.readerBody.innerHTML = `<div class="wbr-merged-plain">${html}</div>`;
        } else {
            const chunks = visibleEntries.map((entry, idx) => {
                const headerText = formatEntryHeader(entry, idx);
                const bodyText = (entry.content || '').trimEnd();
                const disabledClass = entry.disable ? ' wbr-entry-disabled' : '';
                const headerHtml = highlightTextToHtml(headerText, findQuery);
                const bodyHtml = bodyText
                    ? highlightTextToHtml(bodyText, findQuery)
                    : '<span class="wbr-empty-entry">(空条目)</span>';

                return (
                    `<div class="wbr-entry-block${disabledClass}">` +
                    `<div class="wbr-entry-sep">${headerHtml}</div>` +
                    `<div class="wbr-entry-text">${bodyHtml}</div>` +
                    `</div>`
                );
            });
            els.readerBody.innerHTML = chunks.join('');
        }

        state.matchNodes = Array.from(els.readerBody.querySelectorAll('.wbr-mark'));
        state.matchIndex = state.matchNodes.length > 0 ? 0 : -1;

        if (findQuery) {
            updateMatchStatus(true);
        } else {
            updateMatchStatus(false);
            if (resetScroll) {
                els.readerBody.scrollTop = 0;
            }
        }
    }

    // Event listeners
    let findTimer = null;
    els.findInput.addEventListener('input', () => {
        state.findQuery = els.findInput.value;
        clearTimeout(findTimer);
        findTimer = setTimeout(() => renderContent(false), 100);
    });

    els.findInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            jumpMatch(e.shiftKey ? -1 : 1);
        } else if (e.key === 'Escape') {
            els.findInput.value = '';
            state.findQuery = '';
            renderContent(false);
            els.findInput.blur();
        }
    });

    els.findPrev.addEventListener('click', () => jumpMatch(-1));
    els.findNext.addEventListener('click', () => jumpMatch(1));

    els.toggleHeaders.addEventListener('change', () => {
        state.showHeaders = els.toggleHeaders.checked;
        vscode.postMessage({
            type: 'updatePreference',
            key: 'showHeaders',
            value: state.showHeaders,
        });
        renderContent(false);
    });

    els.toggleDisabled.addEventListener('change', () => {
        state.includeDisabled = els.toggleDisabled.checked;
        vscode.postMessage({
            type: 'updatePreference',
            key: 'includeDisabled',
            value: state.includeDisabled,
        });
        renderContent(false);
    });

    els.copyBtn.addEventListener('click', () => {
        const text = buildMergedPlainText();
        if (!text) return;
        vscode.postMessage({ type: 'copy', text });
    });

    if (els.prevBtn) {
        els.prevBtn.addEventListener('click', () => {
            vscode.postMessage({ type: 'navigate', delta: -1 });
        });
    }
    if (els.nextBtn) {
        els.nextBtn.addEventListener('click', () => {
            vscode.postMessage({ type: 'navigate', delta: 1 });
        });
    }

    document.addEventListener('keydown', (e) => {
        // Ctrl+F / Cmd+F focuses the in-page find box
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
            e.preventDefault();
            els.findInput.focus();
            els.findInput.select();
            return;
        }

        // Alt+Up / Alt+Down navigates sibling worldbooks in the same folder
        if (!isSidePreview && e.altKey && !e.ctrlKey && !e.metaKey) {
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                vscode.postMessage({ type: 'navigate', delta: -1 });
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                vscode.postMessage({ type: 'navigate', delta: 1 });
            }
        }
    });

    let copyResetTimer = null;
    window.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || typeof msg.type !== 'string') return;

        switch (msg.type) {
            case 'update': {
                const p = msg.payload || {};
                const changedBook = p.filePath !== state.filePath;
                state.filePath = p.filePath || '';
                state.title = p.title || '';
                state.entries = Array.isArray(p.entries) ? p.entries : [];
                state.sourceKind = p.sourceKind || 'worldbook';
                state.position = p.position || null;
                state.error = p.error || null;
                if (p.settings) {
                    state.showHeaders = Boolean(p.settings.showHeaders);
                    state.includeDisabled = Boolean(p.settings.includeDisabled);
                    state.fontSize = Number(p.settings.fontSize) || 14;
                }
                renderContent(changedBook);
                break;
            }
            case 'settings': {
                const s = msg.payload || {};
                if (typeof s.showHeaders === 'boolean') state.showHeaders = s.showHeaders;
                if (typeof s.includeDisabled === 'boolean') state.includeDisabled = s.includeDisabled;
                if (typeof s.fontSize === 'number') state.fontSize = s.fontSize;
                renderContent(false);
                break;
            }
            case 'copied': {
                if (copyResetTimer) clearTimeout(copyResetTimer);
                els.copyBtn.textContent = msg.ok ? '已复制 ✓' : '复制失败';
                copyResetTimer = setTimeout(() => {
                    els.copyBtn.textContent = '复制';
                }, 1200);
                break;
            }
        }
    });

    vscode.postMessage({ type: 'ready' });
})();
