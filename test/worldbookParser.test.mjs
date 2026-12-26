import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

// Bundle/compile parser via esbuild or ts? We test against compiled dist or inline build in test.
// We'll build a tiny CJS test bundle of worldbookParser in test setup via esbuild.
import esbuild from 'esbuild';

const built = await esbuild.build({
    entryPoints: ['src/worldbookParser.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
});

const code = built.outputFiles[0].text;
const mod = { exports: {} };
const fn = new Function('exports', 'require', 'module', code);
fn(mod.exports, createRequire(import.meta.url), mod);

const {
    parseWorldbookText,
    isWorldbookJsonText,
    formatEntryHeader,
    buildMergedPlainText,
} = mod.exports;

test('rejects ordinary JSON files (package.json, tsconfig, arrays, invalid JSON)', () => {
    assert.equal(isWorldbookJsonText('{"name": "demo", "version": "1.0.0"}'), false);
    assert.equal(isWorldbookJsonText('{"entries": [{"foo": "bar"}]}'), false);
    assert.equal(isWorldbookJsonText('[1, 2, 3]'), false);
    assert.equal(isWorldbookJsonText('{}'), false);
    assert.equal(isWorldbookJsonText('not json'), false);
});

test('parses standard SillyTavern worldbook object entries and sorts by displayIndex -> uid -> order', () => {
    const sample = JSON.stringify({
        entries: {
            '1': {
                uid: 1,
                displayIndex: 2,
                order: 100,
                comment: '第二条',
                key: ['校园', '日常'],
                content: '第二条内容',
                constant: false,
                disable: true,
            },
            '0': {
                uid: 0,
                displayIndex: 0,
                order: 50,
                comment: '第一条',
                key: ['主角'],
                content: '第一条内容',
                constant: true,
                disable: false,
            },
        },
    });

    const parsed = parseWorldbookText(sample);
    assert.ok(parsed);
    assert.equal(parsed.sourceKind, 'worldbook');
    assert.equal(parsed.entries.length, 2);
    assert.equal(parsed.entries[0].comment, '第一条');
    assert.equal(parsed.entries[1].comment, '第二条');
    assert.equal(formatEntryHeader(parsed.entries[0], 0), '#1 · 第一条 · [主角] · 常驻');
    assert.equal(formatEntryHeader(parsed.entries[1], 1), '#2 · 第二条 · [校园, 日常] · 已禁用');

    const withDisabled = buildMergedPlainText(parsed.entries, {
        includeDisabled: true,
        showHeaders: true,
    });
    assert.match(withDisabled, /第一条内容/);
    assert.match(withDisabled, /第二条内容/);

    const withoutDisabled = buildMergedPlainText(parsed.entries, {
        includeDisabled: false,
        showHeaders: false,
    });
    assert.equal(withoutDisabled, '第一条内容');
});

test('parses V2 character card embedded character_book', () => {
    const card = JSON.stringify({
        spec: 'chara_card_v2',
        data: {
            name: '测试角色',
            character_book: {
                name: '内嵌世界书',
                entries: [
                    {
                        id: 10,
                        keys: ['城市'],
                        content: '城市设定',
                        enabled: true,
                        insertion_order: 10,
                        name: '城市背景',
                    },
                    {
                        id: 11,
                        keys: ['隐藏'],
                        content: '禁用设定',
                        enabled: false,
                        insertion_order: 20,
                        comment: '禁用条目',
                    },
                ],
            },
        },
    });

    const parsed = parseWorldbookText(card);
    assert.ok(parsed);
    assert.equal(parsed.sourceKind, 'character_book');
    assert.equal(parsed.entries.length, 2);
    assert.equal(parsed.entries[0].disable, false);
    assert.equal(parsed.entries[1].disable, true);
});

test('smoke test against local sample worldbooks when present', () => {
    const sampleDir = path.resolve('..', '酒馆世界书');
    if (!fs.existsSync(sampleDir)) return;

    const jsonFiles = [];
    const walk = (dir) => {
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, item.name);
            if (item.isDirectory()) walk(full);
            else if (item.name.toLowerCase().endsWith('.json')) jsonFiles.push(full);
        }
    };
    walk(sampleDir);

    const subset = jsonFiles.slice(0, 50);
    assert.ok(subset.length > 0);
    let okCount = 0;
    for (const file of subset) {
        const text = fs.readFileSync(file, 'utf8');
        if (isWorldbookJsonText(text)) okCount++;
    }
    assert.equal(okCount, subset.length);
});
