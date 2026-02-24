import * as vscode from 'vscode';
import { BaseTestController } from './baseTestController';
import {
    findTestRunsFiles,
    getOaTestRunDefinitionById,
    readOaTestRunDefinitions,
} from '../extension';

export const TREE_CONTROLLER_ID = 'winccoa.ctrlTestFramework.treeView';
export const TREE_CONTROLLER_LABEL = 'WinCC OA TestRuns (Tree)';

/**
 * Tree test controller - displays TEST_RUN_IDs in a hierarchical tree structure.
 * Shows parent-child relationships between test runs and their nested TEST_RUNS/TEST_SUITE.
 */
export class TreeTestController extends BaseTestController {
    constructor() {
        super(TREE_CONTROLLER_ID, TREE_CONTROLLER_LABEL);
    }

    async discoverTests(): Promise<void> {
        this.testController.items.replace([]);

        const testRunsFileUri = await findTestRunsFiles();
        if (!testRunsFileUri) {
            return;
        }

        // Create root item for the file
        const rel = vscode.workspace.asRelativePath(testRunsFileUri, false);
        const fileItemId = `tree-file:${testRunsFileUri.toString()}`;
        const fileItem = this.testController.createTestItem(fileItemId, `$(file) ${rel}`);
        fileItem.canResolveChildren = true;
        this.testController.items.add(fileItem);

        const allTestRunIds = await readOaTestRunDefinitions(testRunsFileUri);

        for (const id of allTestRunIds) {
            const testRun = getOaTestRunDefinitionById(id);
            if (!testRun) {
                continue;
            }

            const itemId = `tree:${testRunsFileUri.toString()}:${id}`;
            const hasChildren = (testRun.childTestRunIds?.length ?? 0) > 0;
            const hasTestSuite = !!testRun.testSuite;
            const icon = hasChildren ? 'list-tree' : hasTestSuite ? 'beaker' : 'symbol-method';

            const child = this.testController.createTestItem(itemId, `$(${icon}) ${id}`);

            // Build description
            let description = '';
            if (testRun.name) {
                description += `(${testRun.name})`;
            }
            if (testRun.description) {
                if (description.length > 0) {
                    description += ' ';
                }
                description += testRun.description;
            }
            child.description = description.length > 0 ? description : undefined;

            fileItem.children.add(child);

            // Add child test runs
            if (testRun.childTestRunIds && testRun.childTestRunIds.length > 0) {
                child.canResolveChildren = true;
                for (const trChild of testRun.childTestRunIds) {
                    const itemIdTrChild = itemId + `:child:${trChild}`;
                    const testRunChildItem = this.testController.createTestItem(
                        itemIdTrChild,
                        `$(symbol-method) ${trChild}`,
                    );
                    child.children.add(testRunChildItem);
                }
            }

            // Add test suite
            if (testRun.testSuite) {
                child.canResolveChildren = true;
                const tsIdentifier = testRun.testSuite.id + '/' + testRun.testSuite.configRelPath;
                const itemIdTsChild = itemId + `:suite:${tsIdentifier}`;
                const testSuiteItem = this.testController.createTestItem(
                    itemIdTsChild,
                    `$(beaker) ${tsIdentifier}`,
                );

                let suiteDesc = '';
                if (testRun.testSuite.name) {
                    suiteDesc += `(${testRun.testSuite.name})`;
                }
                if (testRun.testSuite.description) {
                    if (suiteDesc.length > 0) {
                        suiteDesc += ' ';
                    }
                    suiteDesc += testRun.testSuite.description;
                }
                testSuiteItem.description = suiteDesc.length > 0 ? suiteDesc : undefined;

                child.children.add(testSuiteItem);
            }
        }
    }

    protected extractTestRunId(item: vscode.TestItem): string | null {
        // Don't run the file node
        if (item.id.startsWith('tree-file:')) {
            return null;
        }

        // Handle tree:uri:ID format
        if (item.id.startsWith('tree:')) {
            // Extract the last segment (the TEST_RUN_ID)
            // But skip :child: and :suite: items - they reference other test runs
            if (item.id.includes(':child:') || item.id.includes(':suite:')) {
                // Extract the child/suite ID
                const childMatch = item.id.match(/:child:([^:]+)$/);
                if (childMatch) {
                    return childMatch[1];
                }
                return null;
            }

            // Main test run item: tree:uri:ID
            const lastColon = item.id.lastIndexOf(':');
            if (lastColon > 0 && lastColon < item.id.length - 1) {
                return item.id.slice(lastColon + 1);
            }
        }

        return null;
    }
}
