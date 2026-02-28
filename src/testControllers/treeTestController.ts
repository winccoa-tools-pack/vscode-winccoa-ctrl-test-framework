import * as vscode from 'vscode';
import { BaseTestController } from './baseTestController';
import { ParsedTestResult } from '../results';
import {
    findTestRunsFiles,
    getOaTestRunDefinitionById,
    getAllCachedTestRunDefinitions,
    readOaTestRunDefinitions,
} from '../extension';

export const TREE_CONTROLLER_ID = 'winccoa.ctrlTestFramework.treeView';
export const TREE_CONTROLLER_LABEL = 'WinCC OA TestRuns (Tree)';

/**
 * Tree test controller - displays TEST_RUN_IDs in a hierarchical tree structure.
 * Shows parent-child relationships between test runs based on TEST_RUNS arrays.
 * No file level - shows the tree directly from the config.
 */
export class TreeTestController extends BaseTestController {
    constructor(id: string = TREE_CONTROLLER_ID, label: string = TREE_CONTROLLER_LABEL) {
        super(id, label);
    }

    async discoverTests(): Promise<void> {
        this.testController.items.replace([]);

        const testRunsFileUri = await findTestRunsFiles();
        if (!testRunsFileUri) {
            return;
        }

        await readOaTestRunDefinitions(testRunsFileUri);
        const allDefinitions = getAllCachedTestRunDefinitions();
        const allIds = Object.keys(allDefinitions);

        if (allIds.length === 0) {
            return;
        }

        // Find top-level test runs (those not referenced as children by any other test run)
        const referencedAsChild = new Set<string>();
        for (const def of Object.values(allDefinitions)) {
            if (def.childTestRunIds) {
                for (const childId of def.childTestRunIds) {
                    referencedAsChild.add(childId);
                }
            }
        }

        const topLevelIds = allIds.filter((id) => !referencedAsChild.has(id));

        // Build tree from top-level items
        for (const id of topLevelIds) {
            this.addTestRunItem(null, id, new Set());
        }
    }

    private addTestRunItem(
        parent: vscode.TestItem | null,
        testRunId: string,
        visited: Set<string>,
    ): void {
        // Prevent infinite recursion from cycles
        if (visited.has(testRunId)) {
            return;
        }
        visited.add(testRunId);

        const testRun = getOaTestRunDefinitionById(testRunId);
        const hasChildren = (testRun?.childTestRunIds?.length ?? 0) > 0;
        const hasTestSuite = !!testRun?.testSuite;

        // Determine icon
        let icon = 'symbol-method';
        if (hasChildren) {
            icon = 'list-tree';
        } else if (hasTestSuite) {
            icon = 'beaker';
        }

        const itemId = `tree:${testRunId}`;
        const item = this.testController.createTestItem(itemId, `$(${icon}) ${testRunId}`);

        // Build description from name and description
        if (testRun) {
            const parts: string[] = [];
            if (testRun.name) {
                parts.push(testRun.name);
            }
            if (testRun.description) {
                parts.push(testRun.description);
            }
            item.description = parts.length > 0 ? parts.join(' - ') : undefined;
        }

        // Add to parent or root
        if (parent) {
            parent.children.add(item);
        } else {
            this.testController.items.add(item);
        }

        // Recursively add child test runs
        if (testRun?.childTestRunIds && testRun.childTestRunIds.length > 0) {
            item.canResolveChildren = true;
            for (const childId of testRun.childTestRunIds) {
                this.addTestRunItem(item, childId, new Set(visited));
            }
        }

        // Add test suite info as leaf
        if (testRun?.testSuite) {
            item.canResolveChildren = true;
            const suite = testRun.testSuite;
            const suiteItemId = `tree:${testRunId}:suite:${suite.id}`;
            const suiteItem = this.testController.createTestItem(
                suiteItemId,
                `$(folder) ${suite.id}`,
            );
            suiteItem.description = suite.configRelPath;
            item.children.add(suiteItem);
        }
    }

    protected extractTestRunId(item: vscode.TestItem): string | null {
        // Format: tree:TEST_RUN_ID or tree:TEST_RUN_ID:suite:SUITE_ID
        if (!item.id.startsWith('tree:')) {
            return null;
        }

        // Skip suite items - they're informational
        if (item.id.includes(':suite:')) {
            // Extract the parent test run ID
            const match = item.id.match(/^tree:([^:]+):suite:/);
            return match ? match[1] : null;
        }

        // Extract the test run ID
        const testRunId = item.id.slice('tree:'.length);
        return testRunId || null;
    }

    protected mapResultToTestItemId(result: ParsedTestResult): string | null {
        // Map suiteId to testRunId by finding the test run that references this suite
        const allDefinitions = getAllCachedTestRunDefinitions();
        for (const [testRunId, def] of Object.entries(allDefinitions)) {
            if (def.testSuite?.id === result.suiteId) {
                // Return the suite item ID for precise matching
                return `tree:${testRunId}:suite:${result.suiteId}`;
            }
        }
        return null;
    }
}
