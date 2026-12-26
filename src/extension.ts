import * as vscode from 'vscode';
import { WorldbookEditorProvider } from './customEditor';
import { SidePreviewManager } from './sidePreview';
import { isWorldbookJsonText } from './worldbookParser';

const MAX_AUTO_DETECT_CHARS = 15 * 1024 * 1024; // 15M chars safeguard

export function activate(context: vscode.ExtensionContext): void {
    // URIs that the user explicitly switched back to JSON source view
    const sourceOverrideUris = new Set<string>();
    // In-flight guard to avoid re-entering auto-open on the same URI
    const autoOpeningUris = new Set<string>();

    let sidePreview: SidePreviewManager;

    const editorProvider = new WorldbookEditorProvider(context, (uri) => {
        void sidePreview?.followUri(uri);
    });

    sidePreview = new SidePreviewManager(context, editorProvider);

    context.subscriptions.push(
        sidePreview,
        vscode.window.registerCustomEditorProvider(
            WorldbookEditorProvider.viewType,
            editorProvider,
            {
                webviewOptions: {
                    retainContextWhenHidden: true,
                },
                supportsMultipleEditorsPerDocument: false,
            },
        ),
    );

    const resolveTargetUri = (argUri?: vscode.Uri): vscode.Uri | undefined => {
        if (argUri instanceof vscode.Uri) return argUri;
        if (vscode.window.activeTextEditor?.document.uri) {
            return vscode.window.activeTextEditor.document.uri;
        }
        return editorProvider.getActiveUri();
    };

    // Command: Open in Worldbook Reader
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'worldbookReader.openInReader',
            async (argUri?: vscode.Uri) => {
                const uri = resolveTargetUri(argUri);
                if (!uri) return;
                sourceOverrideUris.delete(uri.toString());
                await vscode.commands.executeCommand(
                    'vscode.openWith',
                    uri,
                    WorldbookEditorProvider.viewType,
                );
            },
        ),
    );

    // Command: Switch back to JSON source editor
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'worldbookReader.openSource',
            async (argUri?: vscode.Uri) => {
                const uri = resolveTargetUri(argUri);
                if (!uri) return;
                sourceOverrideUris.add(uri.toString());
                await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
            },
        ),
    );

    // Command: Open side preview panel
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'worldbookReader.openSidePreview',
            async (argUri?: vscode.Uri) => {
                const uri = resolveTargetUri(argUri);
                await sidePreview.open(uri);
            },
        ),
    );

    // Command: Toggle autoOpen setting
    context.subscriptions.push(
        vscode.commands.registerCommand('worldbookReader.toggleAutoOpen', async () => {
            const cfg = vscode.workspace.getConfiguration('worldbookReader');
            const current = cfg.get<boolean>('autoOpen', true);
            await cfg.update('autoOpen', !current, vscode.ConfigurationTarget.Global);
            void vscode.window.showInformationMessage(
                `世界书速览：已${!current ? '开启' : '关闭'}自动识别世界书 JSON`,
            );
        }),
    );

    // Clear source override when user closes that document
    context.subscriptions.push(
        vscode.workspace.onDidCloseTextDocument((doc) => {
            sourceOverrideUris.delete(doc.uri.toString());
        }),
    );

    // React to configuration changes (e.g., worldbookReader.* or editor.fontSize)
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (
                event.affectsConfiguration('worldbookReader') ||
                event.affectsConfiguration('editor.fontSize')
            ) {
                editorProvider.broadcastSettings();
                sidePreview.syncSettings();
            }
        }),
    );

    // Auto-detect SillyTavern worldbook JSON when opened in standard text editor
    const maybeAutoOpen = async (editor: vscode.TextEditor | undefined) => {
        if (!editor) return;

        // If side preview is open, keep source editor intact so user can read side-by-side
        if (sidePreview.isOpen()) return;

        const cfg = vscode.workspace.getConfiguration('worldbookReader');
        if (!cfg.get<boolean>('autoOpen', true)) return;

        const doc = editor.document;
        if (doc.uri.scheme !== 'file') return;
        if (!doc.uri.fsPath.toLowerCase().endsWith('.json')) return;
        if (doc.isDirty) return;

        const uriKey = doc.uri.toString();
        if (sourceOverrideUris.has(uriKey) || autoOpeningUris.has(uriKey)) return;

        const text = doc.getText();
        if (text.length === 0 || text.length > MAX_AUTO_DETECT_CHARS) return;
        if (!isWorldbookJsonText(text)) return;

        autoOpeningUris.add(uriKey);
        try {
            const viewColumn = editor.viewColumn;
            // Reopen the same file in our custom read-only editor
            await vscode.commands.executeCommand(
                'vscode.openWith',
                doc.uri,
                WorldbookEditorProvider.viewType,
                { viewColumn, preview: true },
            );
            // Close the superseded plain-text tab if it remained open in the same group
            const group = vscode.window.tabGroups.all.find(
                (g) => g.viewColumn === viewColumn,
            );
            if (group) {
                const textTab = group.tabs.find(
                    (t) =>
                        t.input instanceof vscode.TabInputText &&
                        t.input.uri.toString() === uriKey,
                );
                if (textTab) {
                    await vscode.window.tabGroups.close(textTab, true);
                }
            }
        } catch {
            // Ignore transient editor transitions
        } finally {
            setTimeout(() => autoOpeningUris.delete(uriKey), 300);
        }
    };

    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            void maybeAutoOpen(editor);
        }),
    );

    // Also check currently active editor on activation
    if (vscode.window.activeTextEditor) {
        void maybeAutoOpen(vscode.window.activeTextEditor);
    }
}

export function deactivate(): void {
    // Disposables cleaned up via context.subscriptions
}
