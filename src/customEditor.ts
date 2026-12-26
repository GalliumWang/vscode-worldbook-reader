import * as path from 'path';
import * as vscode from 'vscode';
import { buildReaderHtml } from './readerHtml';
import { findSiblingWorldbook, getDirectoryPosition } from './siblingNav';
import { parseWorldbookText } from './worldbookParser';

const PREF_SHOW_HEADERS = 'worldbookReader.pref.showHeaders';
const PREF_INCLUDE_DISABLED = 'worldbookReader.pref.includeDisabled';

export interface ReaderSettings {
    showHeaders: boolean;
    includeDisabled: boolean;
    fontSize: number;
}

class WorldbookDocument implements vscode.CustomDocument {
    constructor(public readonly uri: vscode.Uri) {}
    dispose(): void {
        // Read-only document, nothing to clean up
    }
}

export class WorldbookEditorProvider
    implements vscode.CustomReadonlyEditorProvider<WorldbookDocument>
{
    public static readonly viewType = 'worldbookReader.editor';

    private readonly activePanels = new Map<string, Set<vscode.WebviewPanel>>();
    private activeEditorUri: vscode.Uri | undefined;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly onActiveWorldbookChange?: (uri: vscode.Uri) => void,
    ) {}

    public getActiveUri(): vscode.Uri | undefined {
        return this.activeEditorUri;
    }

    public getReaderSettings(): ReaderSettings {
        const cfg = vscode.workspace.getConfiguration('worldbookReader');
        const showHeaders = this.context.globalState.get<boolean>(
            PREF_SHOW_HEADERS,
            cfg.get<boolean>('defaultShowHeaders', true),
        );
        const includeDisabled = this.context.globalState.get<boolean>(
            PREF_INCLUDE_DISABLED,
            cfg.get<boolean>('defaultIncludeDisabled', true),
        );
        const customFontSize = Number(cfg.get<number>('fontSize', 0));
        const editorFontSize = Number(
            vscode.workspace.getConfiguration('editor').get<number>('fontSize', 14),
        );
        const rawFontSize =
            Number.isFinite(customFontSize) && customFontSize > 0
                ? customFontSize
                : Number.isFinite(editorFontSize) && editorFontSize > 0
                    ? editorFontSize
                    : 14;
        const fontSize = Math.max(10, Math.min(48, rawFontSize));
        return { showHeaders, includeDisabled, fontSize };
    }

    public async updatePreference(
        key: 'showHeaders' | 'includeDisabled',
        value: boolean,
    ): Promise<void> {
        const storageKey =
            key === 'showHeaders' ? PREF_SHOW_HEADERS : PREF_INCLUDE_DISABLED;
        await this.context.globalState.update(storageKey, value);
        this.broadcastSettings();
    }

    public broadcastSettings(): void {
        const settings = this.getReaderSettings();
        for (const panels of this.activePanels.values()) {
            for (const panel of panels) {
                panel.webview.postMessage({ type: 'settings', payload: settings });
            }
        }
    }

    public async openCustomDocument(
        uri: vscode.Uri,
        _openContext: vscode.CustomDocumentOpenContext,
        _token: vscode.CancellationToken,
    ): Promise<WorldbookDocument> {
        return new WorldbookDocument(uri);
    }

    public async resolveCustomEditor(
        document: WorldbookDocument,
        webviewPanel: vscode.WebviewPanel,
        _token: vscode.CancellationToken,
    ): Promise<void> {
        const uriKey = document.uri.toString();
        let panelSet = this.activePanels.get(uriKey);
        if (!panelSet) {
            panelSet = new Set();
            this.activePanels.set(uriKey, panelSet);
        }
        panelSet.add(webviewPanel);

        webviewPanel.webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
        };
        webviewPanel.webview.html = buildReaderHtml(
            webviewPanel.webview,
            this.context.extensionUri,
            { isSidePreview: false },
        );

        if (webviewPanel.active) {
            this.activeEditorUri = document.uri;
            this.onActiveWorldbookChange?.(document.uri);
        }

        const sendContent = async () => {
            const payload = await this.loadPayload(document.uri);
            webviewPanel.webview.postMessage({ type: 'update', payload });
        };

        const disposables: vscode.Disposable[] = [];

        // Watch external modifications to this file
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(
                vscode.Uri.file(path.dirname(document.uri.fsPath)),
                path.basename(document.uri.fsPath),
            ),
        );
        let reloadTimer: NodeJS.Timeout | undefined;
        const scheduleReload = () => {
            if (reloadTimer) clearTimeout(reloadTimer);
            reloadTimer = setTimeout(() => {
                void sendContent();
            }, 120);
        };
        disposables.push(
            watcher,
            watcher.onDidChange(scheduleReload),
            watcher.onDidCreate(scheduleReload),
        );

        disposables.push(
            webviewPanel.onDidChangeViewState(() => {
                if (webviewPanel.active) {
                    this.activeEditorUri = document.uri;
                    this.onActiveWorldbookChange?.(document.uri);
                }
            }),
        );

        disposables.push(
            webviewPanel.webview.onDidReceiveMessage(async (msg) => {
                if (!msg || typeof msg.type !== 'string') return;

                switch (msg.type) {
                    case 'ready':
                        await sendContent();
                        break;
                    case 'updatePreference':
                        if (
                            (msg.key === 'showHeaders' || msg.key === 'includeDisabled') &&
                            typeof msg.value === 'boolean'
                        ) {
                            await this.updatePreference(msg.key, msg.value);
                        }
                        break;
                    case 'copy':
                        if (typeof msg.text === 'string') {
                            try {
                                await vscode.env.clipboard.writeText(msg.text);
                                webviewPanel.webview.postMessage({ type: 'copied', ok: true });
                            } catch {
                                webviewPanel.webview.postMessage({ type: 'copied', ok: false });
                            }
                        }
                        break;
                    case 'navigate':
                        if (msg.delta === -1 || msg.delta === 1) {
                            await this.navigateSibling(document.uri, webviewPanel, msg.delta);
                        }
                        break;
                }
            }),
        );

        webviewPanel.onDidDispose(() => {
            if (reloadTimer) clearTimeout(reloadTimer);
            disposables.forEach((d) => d.dispose());
            const set = this.activePanels.get(uriKey);
            if (set) {
                set.delete(webviewPanel);
                if (set.size === 0) {
                    this.activePanels.delete(uriKey);
                }
            }
            if (this.activeEditorUri?.toString() === uriKey) {
                this.activeEditorUri = undefined;
            }
        });
    }

    private async navigateSibling(
        currentUri: vscode.Uri,
        webviewPanel: vscode.WebviewPanel,
        delta: -1 | 1,
    ): Promise<void> {
        const sibling = await findSiblingWorldbook(currentUri, delta);
        if (!sibling) {
            void vscode.window.setStatusBarMessage(
                delta < 0 ? '世界书速览：已经是当前目录第一本' : '世界书速览：已经是当前目录最后一本',
                1800,
            );
            return;
        }

        await vscode.commands.executeCommand(
            'vscode.openWith',
            sibling.targetUri,
            WorldbookEditorProvider.viewType,
            {
                viewColumn: webviewPanel.viewColumn,
                preview: true,
            },
        );
    }

    private async loadPayload(uri: vscode.Uri) {
        const fileName = path.basename(uri.fsPath);
        const title = fileName.replace(/\.json$/i, '');
        const settings = this.getReaderSettings();
        const position = await getDirectoryPosition(uri);

        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const text = new TextDecoder('utf-8').decode(bytes);
            const parsed = parseWorldbookText(text);

            if (!parsed) {
                return {
                    title,
                    filePath: uri.fsPath,
                    entries: [],
                    sourceKind: 'worldbook' as const,
                    position,
                    error: '当前 JSON 文件不是标准的 SillyTavern 世界书格式。你可以点击右上角图标切换回 JSON 源码查看。',
                    settings,
                };
            }

            return {
                title,
                filePath: uri.fsPath,
                entries: parsed.entries,
                sourceKind: parsed.sourceKind,
                position,
                error: null,
                settings,
            };
        } catch (err) {
            return {
                title,
                filePath: uri.fsPath,
                entries: [],
                sourceKind: 'worldbook' as const,
                position,
                error: `读取文件失败：${err instanceof Error ? err.message : String(err)}`,
                settings,
            };
        }
    }
}
