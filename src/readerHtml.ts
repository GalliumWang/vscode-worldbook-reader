import * as crypto from 'crypto';
import * as vscode from 'vscode';

export function buildReaderHtml(
    webview: vscode.Webview,
    extensionUri: vscode.Uri,
    options: { isSidePreview: boolean },
): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const styleUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'media', 'reader.css'),
    );
    const scriptUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'media', 'reader.js'),
    );

    const navControls = options.isSidePreview
        ? ''
        : `
            <div class="wbr-nav-group">
                <button type="button" class="wbr-icon-btn wbr-prev-btn" title="同目录上一本 (Alt+↑)" aria-label="上一本">&#x2039;</button>
                <button type="button" class="wbr-icon-btn wbr-next-btn" title="同目录下一本 (Alt+↓)" aria-label="下一本">&#x203A;</button>
            </div>
        `;

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
    <link rel="stylesheet" href="${styleUri}" />
    <title>世界书速览</title>
</head>
<body data-mode="${options.isSidePreview ? 'preview' : 'editor'}">
    <div class="wbr-app">
        <header class="wbr-topbar">
            <div class="wbr-title-group">
                <div class="wbr-book-title" id="bookTitle">加载中...</div>
                <div class="wbr-book-meta" id="bookMeta"></div>
            </div>
            <div class="wbr-controls">
                ${navControls}
                <div class="wbr-find-wrap">
                    <input
                        type="text"
                        class="wbr-find-input"
                        id="findInput"
                        placeholder="页内查找 (Ctrl+F)..."
                        autocomplete="off"
                    />
                    <span class="wbr-find-count" id="findCount"></span>
                    <button type="button" class="wbr-icon-btn wbr-find-prev" id="findPrev" title="上一处 (Shift+Enter)" aria-label="上一处">&#x25B2;</button>
                    <button type="button" class="wbr-icon-btn wbr-find-next" id="findNext" title="下一处 (Enter)" aria-label="下一处">&#x25BC;</button>
                </div>
                <label class="wbr-toggle" title="显示每个条目的标题与关键词分隔线">
                    <input type="checkbox" id="toggleHeaders" checked />
                    <span>条目分隔</span>
                </label>
                <label class="wbr-toggle" title="是否包含已禁用的条目">
                    <input type="checkbox" id="toggleDisabled" checked />
                    <span>含禁用</span>
                </label>
                <button type="button" class="wbr-btn" id="copyBtn" title="复制整本合并纯文本">复制</button>
            </div>
        </header>
        <main class="wbr-reader-body" id="readerBody">
            <div class="wbr-empty">正在读取世界书内容...</div>
        </main>
    </div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
