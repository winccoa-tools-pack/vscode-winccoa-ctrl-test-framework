import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

import { FlatTestController } from '../../testControllers/flatTestController';
import { TreeTestController } from '../../testControllers/treeTestController';
import { SuiteFolderTestController } from '../../testControllers/suiteFolderTestController';
import { BaseTestController } from '../../testControllers/baseTestController';

import { clearTestRunCache, readOaTestRunDefinitions } from '../../extension';
import { getTestResultWatcher } from '../../results';
import type { ParsedTestResult } from '../../results/types';

function fixturePath(...parts: string[]): string {
    return path.join(__dirname, '..', 'fixtures', ...parts);
}

suite('TestControllers mapping helpers', () => {
    setup(async () => {
        clearTestRunCache();
        const testRunsPath = fixturePath('exampleSruct', 'testRuns.config');
        await readOaTestRunDefinitions(vscode.Uri.file(testRunsPath));
    });

    teardown(() => {
        clearTestRunCache();
    });

    test('FlatTestController maps suite result to flat:testRunId', () => {
        const controller = new FlatTestController(
            'winccoa.ctrlTestFramework.flatView.test',
            'WinCC OA TestRuns (Flat) (Test)',
        );
        try {
            const result: ParsedTestResult = {
                fileUri: 'file:///dummy.json',
                suiteId: 'suite_Template',
                projectName: 'TestProject',
                status: 'passed',
                totalTests: 5,
                passedTests: 5,
                failedTests: 0,
                timestamp: 1740000000,
                guid: '12345678-1234-1234-1234-123456789abc',
                result: { TestManager: { Id: 'CTRL_0', ExitCode: 0 } },
            };

            const mapped = (controller as any).mapResultToTestItemId(result) as string | null;
            assert.strictEqual(mapped, 'flat:AT_TEMPLATE_SINGLE');

            const item = controller.testController.createTestItem(
                'flat:AT_TEMPLATE_SINGLE',
                'AT_TEMPLATE_SINGLE',
            );
            const extracted = (controller as any).extractTestRunId(item) as string | null;
            assert.strictEqual(extracted, 'AT_TEMPLATE_SINGLE');
        } finally {
            controller.dispose();
        }
    });

    test('TreeTestController maps suite result to tree:testRunId:suite:suiteId', () => {
        const controller = new TreeTestController(
            'winccoa.ctrlTestFramework.treeView.test',
            'WinCC OA TestRuns (Tree) (Test)',
        );
        try {
            const result: ParsedTestResult = {
                fileUri: 'file:///dummy.json',
                suiteId: 'suite_Template',
                projectName: 'TestProject',
                status: 'failed',
                totalTests: 5,
                passedTests: 2,
                failedTests: 3,
                timestamp: 1740000001,
                guid: '22222222-2222-2222-2222-222222222222',
                result: { TestManager: { Id: 'CTRL_0', ExitCode: 1 } },
            };

            const mapped = (controller as any).mapResultToTestItemId(result) as string | null;
            assert.strictEqual(mapped, 'tree:AT_TEMPLATE_SINGLE:suite:suite_Template');

            const suiteItem = controller.testController.createTestItem(
                'tree:AT_TEMPLATE_SINGLE:suite:suite_Template',
                'suite_Template',
            );
            const extractedFromSuite = (controller as any).extractTestRunId(suiteItem) as
                | string
                | null;
            assert.strictEqual(extractedFromSuite, 'AT_TEMPLATE_SINGLE');

            const runItem = controller.testController.createTestItem(
                'tree:AT_TEMPLATE_SINGLE',
                'AT_TEMPLATE_SINGLE',
            );
            const extractedFromRun = (controller as any).extractTestRunId(runItem) as string | null;
            assert.strictEqual(extractedFromRun, 'AT_TEMPLATE_SINGLE');
        } finally {
            controller.dispose();
        }
    });

    test('SuiteFolderTestController extractTestRunId returns mapped id (smoke)', () => {
        const controller = new SuiteFolderTestController(
            'winccoa.ctrlTestFramework.suiteFolderView.test',
            'WinCC OA TestSuites (Folders) (Test)',
        );
        try {
            const item = controller.testController.createTestItem(
                'suite-config:C:/dummy/testSuite.config',
                'testSuite.config',
            );
            // Inject mapping (discoverTests requires a workspace, so we only test extraction contract here)
            (controller as any).testRunIdMap.set(item.id, 'AT_TEMPLATE_SINGLE');

            const extracted = (controller as any).extractTestRunId(item) as string | null;
            assert.strictEqual(extracted, 'AT_TEMPLATE_SINGLE');
        } finally {
            controller.dispose();
        }
    });
});

suite('BaseTestController runnable collection', () => {
    class TestableController extends BaseTestController {
        async discoverTests(): Promise<void> {
            // no-op
        }

        protected extractTestRunId(item: vscode.TestItem): string | null {
            return item.id.startsWith('run:') ? item.id.slice('run:'.length) : null;
        }
    }

    test('collectRunnableItems returns only runnable items', () => {
        const controller = new TestableController('test.controller', 'Test Controller');
        try {
            const root = controller.testController.createTestItem('root', 'root');
            const runnable = controller.testController.createTestItem('run:AAA', 'AAA');
            const nonRunnable = controller.testController.createTestItem('note:BBB', 'BBB');
            root.children.add(runnable);
            root.children.add(nonRunnable);
            controller.testController.items.add(root);

            const request = new vscode.TestRunRequest([root]);
            const items = (controller as any).collectRunnableItems(request) as vscode.TestItem[];

            assert.strictEqual(items.length, 1);
            assert.strictEqual(items[0].id, 'run:AAA');
        } finally {
            controller.dispose();
        }
    });

    test('aggregateResults creates failure messages with locations', () => {
        const controller = new TestableController('test.controller.aggregate', 'Test Controller');
        try {
            const result: ParsedTestResult = {
                fileUri: 'file:///dummy.json',
                suiteId: 'suite_Template',
                projectName: 'TestProject',
                status: 'failed',
                totalTests: 2,
                passedTests: 1,
                failedTests: 1,
                timestamp: 200,
                guid: '33333333-3333-3333-3333-333333333333',
                result: {
                    TestManager: { Id: 'CTRL_0', ExitCode: 1 },
                    TestCases: [
                        { TcId: 'T-001', Result: 'Pass' },
                        {
                            TcId: 'T-002',
                            Result: 'Fail',
                            StackTrace: ['void test() at C:\\scripts\\failed.ctl:7'],
                        },
                    ],
                },
            };

            const aggregate = (controller as any).aggregateResults([result]) as {
                total: number;
                passed: number;
                failed: number;
                failureMessages: vscode.TestMessage[];
            };

            assert.strictEqual(aggregate.total, 2);
            assert.strictEqual(aggregate.passed, 1);
            assert.strictEqual(aggregate.failed, 1);
            assert.strictEqual(aggregate.failureMessages.length, 1);
            assert.ok(aggregate.failureMessages[0].location, 'Expected a clickable location');
        } finally {
            controller.dispose();
        }
    });

    test('waitForNewSuiteResults returns latest GUID group (even if timestamps differ)', async () => {
        const controller = new TestableController('test.controller.wait', 'Test Controller');
        const watcher = getTestResultWatcher();
        try {
            // Inject results into watcher cache (private field, used for unit testing).
            const cache = new Map<string, ParsedTestResult>();
            const mk = (
                timestamp: number,
                projectName: string,
                guid: string,
            ): ParsedTestResult => ({
                fileUri: `file:///dummy-${timestamp}-${projectName}.json`,
                suiteId: 'suite_Template',
                projectName,
                status: 'passed',
                totalTests: 1,
                passedTests: 1,
                failedTests: 0,
                timestamp,
                guid,
                result: { TestManager: { Id: 'CTRL_0', ExitCode: 0 } },
            });

            const older = mk(120, 'P1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
            const latest1 = mk(150, 'P1', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
            const latest2 = mk(151, 'P2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
            cache.set(older.fileUri, older);
            cache.set(latest1.fileUri, latest1);
            cache.set(latest2.fileUri, latest2);

            (watcher as any).resultsCache = cache;

            const cts = new vscode.CancellationTokenSource();
            const res = (await (controller as any).waitForNewSuiteResults(
                'suite_Template',
                130,
                cts.token,
            )) as ParsedTestResult[];

            assert.strictEqual(res.length, 2);
            assert.ok(res.every((r) => r.guid === 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'));
        } finally {
            watcher.clearCache();
            controller.dispose();
        }
    });
});
