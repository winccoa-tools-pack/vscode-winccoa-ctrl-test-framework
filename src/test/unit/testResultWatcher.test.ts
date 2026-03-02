import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { TestResultWatcher } from '../../results/testResultWatcher';

function fixturePath(...parts: string[]): string {
    return path.join(__dirname, '..', 'fixtures', ...parts);
}

function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    return dir;
}

function copyDir(src: string, dest: string): void {
    // Node 16+ supports fs.cpSync; VS Code test runtime is newer.
    fs.cpSync(src, dest, { recursive: true });
}

suite('TestResultWatcher Unit Tests', () => {
    let watcher: TestResultWatcher;

    setup(() => {
        watcher = new TestResultWatcher();
    });

    teardown(() => {
        watcher.dispose();
    });

    test('scanAll returns empty when Results/Partly does not exist', async () => {
        const root = makeTempDir('winccoa-tfw-empty-');
        const results = await watcher.scanAll(root);
        assert.deepStrictEqual(results, []);
        assert.deepStrictEqual(watcher.getAllResults(), []);

        fs.rmSync(root, { recursive: true, force: true });
    });

    test('scanAll populates cache and statistics from fixtures', async () => {
        const root = makeTempDir('winccoa-tfw-results-');
        const partlySrc = fixturePath('results', 'Partly');
        const partlyDest = path.join(root, 'Results', 'Partly');

        fs.mkdirSync(partlyDest, { recursive: true });
        copyDir(partlySrc, partlyDest);

        const results = await watcher.scanAll(root);
        assert.strictEqual(results.length, 3);

        const stats = watcher.getStatistics();
        assert.strictEqual(stats.total, 3);
        assert.strictEqual(stats.passed, 1);
        assert.strictEqual(stats.failed, 1);
        assert.strictEqual(stats.crashed, 1);

        const bySuite = watcher.getResultsBySuite();
        assert.ok(bySuite.has('suite_Template'));
        assert.ok(bySuite.has('suite_Crash'));

        const byProject = watcher.getResultsByProject();
        assert.ok(byProject.has('suite_Template/TestProject'));
        assert.ok(byProject.has('suite_Crash/CrashProject'));

        fs.rmSync(root, { recursive: true, force: true });
    });

    test('clearCache clears cache and emits cleared event', async () => {
        let cleared = false;
        const sub = watcher.onResultsChanged((e) => {
            if (e.type === 'cleared') {
                cleared = true;
            }
        });

        watcher.clearCache();
        assert.strictEqual(cleared, true);

        sub.dispose();
    });

    test('handleFileChange upserts cache and emits added/updated', async () => {
        const root = makeTempDir('winccoa-tfw-hfc-');
        const fileSrc = fixturePath(
            'results',
            'Partly',
            'suite_Template',
            'TestProject',
            '1740000000_{12345678-1234-1234-1234-123456789abc}.json',
        );
        const fileDest = path.join(
            root,
            'Results',
            'Partly',
            'suite_Template',
            'TestProject',
            '1740000000_{12345678-1234-1234-1234-123456789abc}.json',
        );

        fs.mkdirSync(path.dirname(fileDest), { recursive: true });
        fs.copyFileSync(fileSrc, fileDest);

        const uri = vscode.Uri.file(fileDest);

        const events: string[] = [];
        const sub = watcher.onResultsChanged((e) => events.push(e.type));

        await (watcher as any).handleFileChange(uri, 'added');
        assert.ok(events.includes('added'));
        assert.strictEqual(watcher.getAllResults().length, 1);

        await (watcher as any).handleFileChange(uri, 'updated');
        assert.ok(events.includes('updated'));
        assert.strictEqual(watcher.getAllResults().length, 1);

        sub.dispose();
        fs.rmSync(root, { recursive: true, force: true });
    });

    test('handleFileDelete removes cached result and emits removed', async () => {
        const root = makeTempDir('winccoa-tfw-hfd-');
        const partlySrc = fixturePath('results', 'Partly');
        const partlyDest = path.join(root, 'Results', 'Partly');
        fs.mkdirSync(partlyDest, { recursive: true });
        copyDir(partlySrc, partlyDest);

        await watcher.scanAll(root);
        assert.strictEqual(watcher.getAllResults().length, 3);

        const fileToDelete = path.join(
            root,
            'Results',
            'Partly',
            'suite_Crash',
            'CrashProject',
            '1740000002_{33333333-3333-3333-3333-333333333333}.json',
        );
        const uri = vscode.Uri.file(fileToDelete);

        const events: string[] = [];
        const sub = watcher.onResultsChanged((e) => events.push(e.type));

        // simulate delete callback
        (watcher as any).handleFileDelete(uri);

        assert.ok(events.includes('removed'));
        assert.strictEqual(watcher.getAllResults().length, 2);

        sub.dispose();
        fs.rmSync(root, { recursive: true, force: true });
    });
});
