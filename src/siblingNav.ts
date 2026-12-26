import * as path from 'path';
import * as vscode from 'vscode';
import { isWorldbookJsonText } from './worldbookParser';

const MAX_SCAN_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface SiblingResult {
    targetUri: vscode.Uri;
    index: number;
    total: number;
}

/**
 * Find the previous or next worldbook .json file in the same directory.
 * Uses Chinese numeric natural sort matching st-worldbook-reader.
 */
export async function findSiblingWorldbook(
    currentUri: vscode.Uri,
    delta: -1 | 1,
): Promise<SiblingResult | null> {
    const dirPath = path.dirname(currentUri.fsPath);
    const dirUri = vscode.Uri.file(dirPath);

    let dirEntries: [string, vscode.FileType][];
    try {
        dirEntries = await vscode.workspace.fs.readDirectory(dirUri);
    } catch {
        return null;
    }

    const jsonNames = dirEntries
        .filter(([name, type]) => {
            const isFile = (type & vscode.FileType.File) !== 0;
            return isFile && name.toLowerCase().endsWith('.json');
        })
        .map(([name]) => name)
        .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

    if (jsonNames.length <= 1) return null;

    const currentName = path.basename(currentUri.fsPath);
    const currentIdx = jsonNames.findIndex(
        (n) => n.toLowerCase() === currentName.toLowerCase(),
    );
    if (currentIdx === -1) return null;

    // Walk in the requested direction until we find a valid worldbook JSON
    let idx = currentIdx + delta;
    while (idx >= 0 && idx < jsonNames.length) {
        const candidateUri = vscode.Uri.file(path.join(dirPath, jsonNames[idx]));
        try {
            const stat = await vscode.workspace.fs.stat(candidateUri);
            if (stat.size <= MAX_SCAN_FILE_BYTES) {
                const bytes = await vscode.workspace.fs.readFile(candidateUri);
                const text = new TextDecoder('utf-8').decode(bytes);
                if (isWorldbookJsonText(text)) {
                    return {
                        targetUri: candidateUri,
                        index: idx,
                        total: jsonNames.length,
                    };
                }
            }
        } catch {
            // Skip unreadable file
        }
        idx += delta;
    }

    return null;
}

export async function getDirectoryPosition(
    currentUri: vscode.Uri,
): Promise<{ index: number; total: number } | null> {
    const dirPath = path.dirname(currentUri.fsPath);
    const dirUri = vscode.Uri.file(dirPath);

    try {
        const dirEntries = await vscode.workspace.fs.readDirectory(dirUri);
        const jsonNames = dirEntries
            .filter(([name, type]) => (type & vscode.FileType.File) !== 0 && name.toLowerCase().endsWith('.json'))
            .map(([name]) => name)
            .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

        const currentName = path.basename(currentUri.fsPath);
        const currentIdx = jsonNames.findIndex(
            (n) => n.toLowerCase() === currentName.toLowerCase(),
        );
        if (currentIdx === -1) return null;
        return { index: currentIdx, total: jsonNames.length };
    } catch {
        return null;
    }
}
