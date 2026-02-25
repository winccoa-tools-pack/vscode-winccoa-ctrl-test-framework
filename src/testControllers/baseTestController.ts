import * as vscode from 'vscode';
import { ParsedTestResult } from '../results';

/**
 * Base class for WinCC OA test controllers.
 * Provides common functionality for run profiles and test execution.
 */
export abstract class BaseTestController implements vscode.Disposable {
    public readonly testController: vscode.TestController;
    protected readonly disposables: vscode.Disposable[] = [];

    // Cache of last known results for test items
    protected itemResults: Map<string, ParsedTestResult[]> = new Map();

    constructor(id: string, label: string) {
        this.testController = vscode.tests.createTestController(id, label);

        const runProfile = this.testController.createRunProfile(
            'Run',
            vscode.TestRunProfileKind.Run,
            (request, token) => this.runTests(request, token),
            true,
        );
        this.disposables.push(runProfile);

        // Set up resolve handler for lazy loading
        this.testController.resolveHandler = async (item) => {
            if (!item) {
                await this.discoverTests();
            } else {
                await this.resolveChildren(item);
            }
        };
    }

    /**
     * Discover and populate tests in this controller.
     */
    abstract discoverTests(): Promise<void>;

    /**
     * Resolve children for a specific test item (lazy loading).
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    protected async resolveChildren(_item: vscode.TestItem): Promise<void> {
        // Default: no lazy loading - override in subclasses if needed
    }

    /**
     * Extract the TEST_RUN_ID from a test item.
     */
    protected abstract extractTestRunId(item: vscode.TestItem): string | null;

    /**
     * Run tests based on the request.
     */
    protected async runTests(
        request: vscode.TestRunRequest,
        token: vscode.CancellationToken,
    ): Promise<void> {
        const run = this.testController.createTestRun(request);
        try {
            const itemsToRun = this.collectRunnableItems(request);

            for (const item of itemsToRun) {
                if (token.isCancellationRequested) {
                    run.skipped(item);
                    continue;
                }

                run.enqueued(item);
                run.started(item);

                const testRunId = this.extractTestRunId(item);
                if (!testRunId) {
                    run.skipped(item);
                    continue;
                }

                try {
                    await vscode.commands.executeCommand(
                        'winccoa.ctrlTestFramework.startTestRunner',
                        testRunId,
                    );
                    run.passed(item);
                } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    run.failed(item, new vscode.TestMessage(msg));
                }
            }
        } finally {
            run.end();
        }
    }

    /**
     * Collect all runnable items from the request.
     */
    protected collectRunnableItems(request: vscode.TestRunRequest): vscode.TestItem[] {
        const items: vscode.TestItem[] = [];

        if (request.include && request.include.length > 0) {
            for (const item of request.include) {
                this.collectItemsRecursively(item, items);
            }
        } else {
            // Run all items
            this.testController.items.forEach((item) => {
                this.collectItemsRecursively(item, items);
            });
        }

        // Filter to only items with extractable TEST_RUN_IDs
        return items.filter((item) => this.extractTestRunId(item) !== null);
    }

    private collectItemsRecursively(item: vscode.TestItem, collected: vscode.TestItem[]): void {
        // If this item has a runnable ID, add it
        if (this.extractTestRunId(item) !== null) {
            collected.push(item);
        }

        // Also collect children
        item.children.forEach((child) => {
            this.collectItemsRecursively(child, collected);
        });
    }

    /**
     * Refresh tests (for file watcher callbacks).
     */
    refresh(): void {
        void this.discoverTests();
    }

    /**
     * Update test results from parsed result files.
     * Subclasses should override mapResultToTestItemId to provide item mapping.
     */
    updateResults(results: ParsedTestResult[]): void {
        this.itemResults.clear();

        // Group results by test item ID
        for (const result of results) {
            const itemId = this.mapResultToTestItemId(result);
            if (itemId) {
                const existing = this.itemResults.get(itemId) ?? [];
                existing.push(result);
                this.itemResults.set(itemId, existing);
            }
        }

        // Update test item tags/descriptions based on results
        this.applyResultsToItems();
    }

    /**
     * Map a parsed result to this controller's test item ID.
     * Override in subclasses to provide specific mapping logic.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    protected mapResultToTestItemId(_result: ParsedTestResult): string | null {
        // Default: no mapping - subclasses should override
        return null;
    }

    /**
     * Apply cached results to test items (update descriptions, tags).
     */
    protected applyResultsToItems(): void {
        const applyToItem = (item: vscode.TestItem): void => {
            const results = this.itemResults.get(item.id);
            if (results && results.length > 0) {
                // Use the most recent result
                const sorted = [...results].sort((a, b) => b.timestamp - a.timestamp);
                const latest = sorted[0];

                // Update description with result summary
                const statusEmoji =
                    latest.status === 'passed'
                        ? '✓'
                        : latest.status === 'failed'
                        ? '✗'
                        : latest.status === 'crashed'
                        ? '!'
                        : '?';

                const existingDesc = item.description ?? '';
                const resultSummary = `${statusEmoji} ${latest.passedTests}/${latest.totalTests}`;

                // Append result summary to description
                if (existingDesc && !existingDesc.includes(statusEmoji)) {
                    item.description = `${existingDesc} [${resultSummary}]`;
                } else if (!existingDesc) {
                    item.description = `[${resultSummary}]`;
                }
            }

            // Recurse into children
            item.children.forEach(applyToItem);
        };

        this.testController.items.forEach(applyToItem);
    }

    /**
     * Clear all cached results.
     */
    clearResults(): void {
        this.itemResults.clear();
    }

    dispose(): void {
        for (const d of this.disposables.splice(0)) {
            try {
                d.dispose();
            } catch {
                // ignore
            }
        }
        this.testController.dispose();
    }
}
