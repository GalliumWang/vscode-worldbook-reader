import * as path from 'path';
import * as vscode from 'vscode';
import { WorldbookEditorProvider } from './customEditor';
import { buildReaderHtml } from './readerHtml';
import { parseWorldbookText } from './worldbookParser';

export class SidePreviewManager implements vscode.Disposable {
    private panel: vscode.WebviewPanel | undefined;
    private currentUri: vscode.Uri | undefined;
    private isReady = false;
    private readonly disposables: vscode.Disposable[] = [];
    private editDebounce: NodeJS.Timeout | undefined;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly editorProvider: WorldbookEditorProvider,
    ) {
        // Follow active text editor when side preview is open
        this.disposables.push(
            vscode.window.onDidChangeActiveTextEditor((editor) => {
                if (!this.panel || !editor) return;
                const doc = editor.document;
                if (doc.uri.scheme !== 'file' || !doc.uri.fsPath.toLowerCase().endsWith('.json')) {
                    return;
                }
                const parsed = parseWorldbookText(doc.getText());
                if (parsed) {
                    void this.showUri(doc.uri, doc.getText());
                }
            }),
        );

        // Live refresh while editing the currently previewed JSON document
        this.disposables.push(
            vscode.workspace.onDidChangeTextDocument((event) => {
                if (!this.panel || !this.currentUri) return;
                if (event.document.uri.toString() !== this.currentUri.toString()) return;
                if (this.editDebounce) clearTimeout(this.editDebounce);
                this.editDebounce = setTimeout(() => {
                    void this.showUri(event.document.uri, event.document.getText());
                }, 180);
            }),
        );
    }

    public isOpen(): boolean {
        return this.panel !== undefined;
    }

    public syncSettings(): void {
        if (!this.panel) return;
        this.panel.webview.postMessage({
            type: 'settings',
            payload: this.editorProvider.getReaderSettings(),
        });
    }

    public async open(targetUri?: vscode.Uri): Promise<void> {
        const uri =
            targetUri ??
            vscode.window.activeTextEditor?.document.uri ??
            this.editorProvider.getActiveUri();

        if (!this.panel) {
            this.isReady = false;
            this.panel = vscode.window.createWebviewPanel(
                'worldbookReader.sidePreview',
                '世界书速览 (侧边预览)',
                { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
                {
                    enableScripts: true,
                    retainContextWhenHidden: true,
                    localResourceRoots: [
                        vscode.Uri.joinPath(this.context.extensionUri, 'media'),
                    ],
                },
            );

            this.panel.webview.html = buildReaderHtml(
                this.panel.webview,
                this.context.extensionUri,
                { isSidePreview: true },
            );

            this.panel.webview.onDidReceiveMessage(async (msg) => {
                if (!msg || typeof msg.type !== 'string') return;
                switch (msg.type) {
                    case 'ready':
                        this.isReady = true;
                        if (this.currentUri) {
                            await this.showUri(this.currentUri);
                        }
                        break;
                    case 'updatePreference':
                        if (
                            (msg.key === 'showHeaders' || msg.key === 'includeDisabled') &&
                            typeof msg.value === 'boolean'
                        ) {
                            await this.editorProvider.updatePreference(msg.key, msg.value);
                            this.syncSettings();
                        }
                        break;
                    case 'copy':
                        if (typeof msg.text === 'string') {
                            try {
                                await vscode.env.clipboard.writeText(msg.text);
                                this.panel?.webview.postMessage({ type: 'copied', ok: true });
                            } catch {
                                this.panel?.webview.postMessage({ type: 'copied', ok: false });
                            }
                        }
                        break;
                }
            });

            this.panel.onDidDispose(() => {
                this.panel = undefined;
                this.isReady = false;
            });
        } else {
            this.panel.reveal(vscode.ViewColumn.Beside, true);
        }

        if (uri) {
            this.currentUri = uri;
            if (this.isReady) {
                await this.showUri(uri);
            }
        }
    }

    public async followUri(uri: vscode.Uri): Promise<void> {
        if (!this.panel) return;
        await this.showUri(uri);
    }

    private async showUri(uri: vscode.Uri, overrideText?: string): Promise<void> {
        if (!this.panel) return;
        this.currentUri = uri;

        const fileName = path.basename(uri.fsPath);
        const title = fileName.replace(/\.json$/i, '');
        this.panel.title = `预览: ${title}`;

        const settings = this.editorProvider.getReaderSettings();

        try {
            let text = overrideText;
            if (text === undefined) {
                const openDoc = vscode.workspace.textDocuments.find(
                    (d) => d.uri.toString() === uri.toString(),
                );
                if (openDoc) {
                    text = openDoc.getText();
                } else {
                    const bytes = await vscode.workspace.fs.readFile(uri);
                    text = new TextDecoder('utf-8').decode(bytes);
                }
            }

            const parsed = parseWorldbookText(text);
            if (!parsed) {
                this.panel.webview.postMessage({
                    type: 'update',
                    payload: {
                        title,
                        filePath: uri.fsPath,
                        entries: [],
                        sourceKind: 'worldbook',
                        position: null,
                        error: '当前选中的 JSON 文件不是标准 SillyTavern 世界书格式。',
                        settings,
                    },
                });
                return;
            }

            this.panel.webview.postMessage({
                type: 'update',
                payload: {
                    title,
                    filePath: uri.fsPath,
                    entries: parsed.entries,
                    sourceKind: parsed.sourceKind,
                    position: null,
                    error: null,
                    settings,
                },
            });
        } catch (err) {
            this.panel.webview.postMessage({
                type: 'update',
                payload: {
                    title,
                    filePath: uri.fsPath,
                    entries: [],
                    sourceKind: 'worldbook',
                    position: null,
                    error: `读取文件失败：${err instanceof Error ? err.message : String(err)}`,
                    settings,
                },
            });
        }
    }

    public dispose(): void {
        if (this.editDebounce) clearTimeout(this.editDebounce);
        this.panel?.dispose();
        this.disposables.forEach((d) => d.dispose());
    }
}
