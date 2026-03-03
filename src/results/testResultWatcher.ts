import * as vscode from 'vscode';
import * as path from 'path';
import { TestResultParser } from './testResultParser';
import { ParsedTestResult } from './types';
import { ExtensionOutputChannel } from '../extensionOutput';
import { getTestWorkspaceRootPath } from '../extension';

/**
 * Event fired when test results change
 */
export interface TestResultsChangedEvent {
    /** Type of change */
    type: 'added' | 'updated' | 'removed' | 'cleared';
    /** Affected result (for added/updated) */
    result?: ParsedTestResult;
    /** File URI (for all types) */
    fileUri?: string;
}

/**
 * Watches for test result file changes and maintains a cache.
 */
export class TestResultWatcher implements vscode.Disposable {
    private watcher: vscode.FileSystemWatcher | null = null;
    private parser: TestResultParser;
    private resultsCache: Map<string, ParsedTestResult> = new Map();
    private disposables: vscode.Disposable[] = [];

    private readonly _onResultsChanged = new vscode.EventEmitter<TestResultsChangedEvent>();
    public readonly onResultsChanged = this._onResultsChanged.event;

    constructor() {
        this.parser = new TestResultParser();
    }

    /**
     * Start watching the Results/Partly directory.
     */
    start(rootPathOverride?: string): void {
        if (this.watcher) {
            return;
        }

        const rootPath = rootPathOverride ?? getTestWorkspaceRootPath();
        if (!rootPath) {
            ExtensionOutputChannel.warn(
                'ResultWatcher',
                'Cannot start watcher: test workspace root not set',
            );
            return;
        }

        const resultsPath = path.join(rootPath, 'Results', 'Partly');
        const pattern = new vscode.RelativePattern(resultsPath, '**/*.json');

        this.watcher = vscode.workspace.createFileSystemWatcher(pattern);

        // Watch for new files
        this.watcher.onDidCreate(
            async (uri) => {
                ExtensionOutputChannel.debug('ResultWatcher', `File created: ${uri.fsPath}`);
                await this.handleFileChange(uri, 'added');
            },
            null,
            this.disposables,
        );

        // Watch for changes
        this.watcher.onDidChange(
            async (uri) => {
                ExtensionOutputChannel.debug('ResultWatcher', `File changed: ${uri.fsPath}`);
                await this.handleFileChange(uri, 'updated');
            },
            null,
            this.disposables,
        );

        // Watch for deletions
        this.watcher.onDidDelete(
            (uri) => {
                ExtensionOutputChannel.debug('ResultWatcher', `File deleted: ${uri.fsPath}`);
                this.handleFileDelete(uri);
            },
            null,
            this.disposables,
        );

        this.disposables.push(this.watcher);

        ExtensionOutputChannel.info('ResultWatcher', `Started watching: ${resultsPath}`);
    }

    /**
     * Stop watching.
     */
    stop(): void {
        this.watcher?.dispose();
        this.watcher = null;
        ExtensionOutputChannel.info('ResultWatcher', 'Stopped watching');
    }

    /**
     * Scan all existing results.
     */
    async scanAll(rootPathOverride?: string): Promise<ParsedTestResult[]> {
        const rootPath = rootPathOverride ?? getTestWorkspaceRootPath();
        if (!rootPath) {
            ExtensionOutputChannel.warn(
                'ResultWatcher',
                'Cannot scan: test workspace root not set',
            );
            return [];
        }

        const resultsPath = path.join(rootPath, 'Results', 'Partly');
        const resultsUri = vscode.Uri.file(resultsPath);

        // Check if directory exists
        try {
            await vscode.workspace.fs.stat(resultsUri);
        } catch {
            ExtensionOutputChannel.info(
                'ResultWatcher',
                `Results directory does not exist: ${resultsPath}`,
            );
            return [];
        }

        ExtensionOutputChannel.info('ResultWatcher', `Scanning results in: ${resultsPath}`);

        const results = await this.parser.parseDirectory(resultsUri);

        // Update cache
        this.resultsCache.clear();
        for (const r of results) {
            this.resultsCache.set(r.fileUri, r);
        }

        ExtensionOutputChannel.info('ResultWatcher', `Scanned ${results.length} result files`);

        return results;
    }

    /**
     * Clear all cached results.
     */
    clearCache(): void {
        this.resultsCache.clear();
        this._onResultsChanged.fire({ type: 'cleared' });
        ExtensionOutputChannel.debug('ResultWatcher', 'Cache cleared');
    }

    /**
     * Get all cached results.
     */
    getAllResults(): ParsedTestResult[] {
        return Array.from(this.resultsCache.values());
    }

    /**
     * Get results grouped by suite ID.
     */
    getResultsBySuite(): Map<string, ParsedTestResult[]> {
        const grouped = new Map<string, ParsedTestResult[]>();

        for (const result of this.resultsCache.values()) {
            const existing = grouped.get(result.suiteId) ?? [];
            existing.push(result);
            grouped.set(result.suiteId, existing);
        }

        return grouped;
    }

    /**
     * Get results grouped by project name.
     */
    getResultsByProject(): Map<string, ParsedTestResult[]> {
        const grouped = new Map<string, ParsedTestResult[]>();

        for (const result of this.resultsCache.values()) {
            const key = `${result.suiteId}/${result.projectName}`;
            const existing = grouped.get(key) ?? [];
            existing.push(result);
            grouped.set(key, existing);
        }

        return grouped;
    }

    /**
     * Get aggregate statistics.
     */
    getStatistics(): { total: number; passed: number; failed: number; crashed: number } {
        let total = 0;
        let passed = 0;
        let failed = 0;
        let crashed = 0;

        for (const result of this.resultsCache.values()) {
            total++;
            switch (result.status) {
                case 'passed':
                    passed++;
                    break;
                case 'failed':
                    failed++;
                    break;
                case 'crashed':
                    crashed++;
                    break;
            }
        }

        return { total, passed, failed, crashed };
    }

    private async handleFileChange(uri: vscode.Uri, type: 'added' | 'updated'): Promise<void> {
        const result = await this.parser.parseFile(uri);
        if (result) {
            this.resultsCache.set(result.fileUri, result);
            this._onResultsChanged.fire({ type, result, fileUri: uri.toString() });
        }
    }

    private handleFileDelete(uri: vscode.Uri): void {
        const key = uri.toString();
        if (this.resultsCache.has(key)) {
            this.resultsCache.delete(key);
            this._onResultsChanged.fire({ type: 'removed', fileUri: key });
        }
    }

    dispose(): void {
        this.stop();
        this._onResultsChanged.dispose();
        for (const d of this.disposables) {
            d.dispose();
        }
        this.disposables = [];
    }
}

// Singleton instance
let resultWatcherInstance: TestResultWatcher | null = null;

/**
 * Get the global TestResultWatcher instance.
 */
export function getTestResultWatcher(): TestResultWatcher {
    if (!resultWatcherInstance) {
        resultWatcherInstance = new TestResultWatcher();
    }
    return resultWatcherInstance;
}

/**
 * Dispose the global TestResultWatcher instance.
 */
export function disposeTestResultWatcher(): void {
    resultWatcherInstance?.dispose();
    resultWatcherInstance = null;
}
