import * as vscode from 'vscode';
import { BaseTestController } from './baseTestController';
import { ParsedTestResult } from '../results';
import {
    findTestRunsFiles,
    getOaTestRunDefinitionById,
    getAllCachedTestRunDefinitions,
    readOaTestRunDefinitions,
} from '../extension';

export const FLAT_CONTROLLER_ID = 'winccoa.ctrlTestFramework.flatView';
export const FLAT_CONTROLLER_LABEL = 'WinCC OA TestRuns (Flat)';

/**
 * Flat test controller - displays all TEST_RUN_IDs as a simple flat list.
 * Best for quick access when you know the exact test run you want to execute.
 */
export class FlatTestController extends BaseTestController {
    constructor(id: string = FLAT_CONTROLLER_ID, label: string = FLAT_CONTROLLER_LABEL) {
        super(id, label);
    }

    async discoverTests(): Promise<void> {
        this.testController.items.replace([]);

        const testRunsFileUri = await findTestRunsFiles();
        if (!testRunsFileUri) {
            return;
        }

        const allTestRunIds = await readOaTestRunDefinitions(testRunsFileUri);

        for (const id of allTestRunIds) {
            const testRun = getOaTestRunDefinitionById(id);
            if (!testRun) {
                continue;
            }

            const hasChildren = (testRun.childTestRunIds?.length ?? 0) > 0;
            const hasTestSuite = !!testRun.testSuite;
            const icon = hasChildren ? 'list-tree' : hasTestSuite ? 'beaker' : 'symbol-method';

            const item = this.testController.createTestItem(
                `flat:${id}`,
                `$(${icon}) ${id}`,
                testRunsFileUri,
            );

            // Build description
            let description = '';
            if (testRun.name) {
                description += testRun.name;
            }
            if (testRun.description) {
                if (description.length > 0) {
                    description += ' - ';
                }
                description += testRun.description;
            }
            item.description = description.length > 0 ? description : undefined;

            this.testController.items.add(item);
        }
    }

    protected extractTestRunId(item: vscode.TestItem): string | null {
        if (!item.id.startsWith('flat:')) {
            return null;
        }
        return item.id.slice('flat:'.length);
    }

    protected mapResultToTestItemId(result: ParsedTestResult): string | null {
        // Map suiteId to testRunId by finding the test run that references this suite
        const allDefinitions = getAllCachedTestRunDefinitions();
        for (const [testRunId, def] of Object.entries(allDefinitions)) {
            if (def.testSuite?.id === result.suiteId) {
                return `flat:${testRunId}`;
            }
        }
        return null;
    }
}
