import * as vscode from 'vscode';

import {
    findTestRunsFiles,
    getOaTestRunDefinitionById,
    readOaTestRunDefinitions,
} from './extension';

export const CTRLTF_TEST_CONTROLLER_ID =
    'winccoa-tools-pack.vscode-winccoa-ctrl-test-framework.winccoaTestController';
export const CTRLTF_TEST_CONTROLLER_LABEL = 'WinCC OA CtrlTF TestFramework';

const GLOBAL_SINGLETON_KEY = '__winccoa_ctrltf_test_controller_singleton__';
type GlobalSingletonState = {
    instance?: CtrlTfTestController;
};

function getGlobalSingletonState(): GlobalSingletonState {
    const g = globalThis as unknown as Record<string, unknown>;
    const existing = g[GLOBAL_SINGLETON_KEY];
    if (existing && typeof existing === 'object') {
        return existing as GlobalSingletonState;
    }

    const created: GlobalSingletonState = {};
    g[GLOBAL_SINGLETON_KEY] = created;
    return created;
}

export class CtrlTfTestController implements vscode.Disposable {
    public readonly testController: vscode.TestController;
    private readonly disposables: vscode.Disposable[] = [];
    private autoDiscoveryEnabled = false;

    constructor() {
        this.testController = vscode.tests.createTestController(
            CTRLTF_TEST_CONTROLLER_ID,
            CTRLTF_TEST_CONTROLLER_LABEL,
        );

        const runProfile = this.testController.createRunProfile(
            'Run Test Run',
            vscode.TestRunProfileKind.Run,
            (request, token) => this.runFirstLevelTestRuns(request, token),
            true,
        );
        this.disposables.push(runProfile);
    }

    private async runFirstLevelTestRuns(
        request: vscode.TestRunRequest,
        token: vscode.CancellationToken,
    ): Promise<void> {
        const run = this.testController.createTestRun(request);
        try {
            const itemsToRun = new Map<string, vscode.TestItem>();

            const include = request.include;
            if (include && include.length > 0) {
                for (const item of include) {
                    if (this.isFirstLevelTestRunItem(item)) {
                        itemsToRun.set(item.id, item);
                        continue;
                    }

                    // If the user ran the file/root node, run all first-level test runs under it.
                    if (item.id.startsWith('testruns-file:')) {
                        item.children.forEach((child) => {
                            if (this.isFirstLevelTestRunItem(child)) {
                                itemsToRun.set(child.id, child);
                            }
                        });
                    }
                }
            } else {
                // No explicit selection: run all first-level test runs.
                this.testController.items.forEach((root) => {
                    if (root.id.startsWith('testruns-file:')) {
                        root.children.forEach((child) => {
                            if (this.isFirstLevelTestRunItem(child)) {
                                itemsToRun.set(child.id, child);
                            }
                        });
                    } else if (this.isFirstLevelTestRunItem(root)) {
                        itemsToRun.set(root.id, root);
                    }
                });
            }

            for (const item of itemsToRun.values()) {
                if (token.isCancellationRequested) {
                    run.skipped(item);
                    continue;
                }

                run.enqueued(item);
                run.started(item);

                const testRunId = this.extractFirstLevelTestRunId(item.id);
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

    private isFirstLevelTestRunItem(item: vscode.TestItem): boolean {
        return (
            item.id.startsWith('testrun:') &&
            !item.id.includes(':testrun-child::') &&
            !item.id.includes(':testsuite::')
        );
    }

    private extractFirstLevelTestRunId(testItemId: string): string | null {
        if (!testItemId.startsWith('testrun:')) {
            return null;
        }
        if (testItemId.includes(':testrun-child::') || testItemId.includes(':testsuite::')) {
            return null;
        }

        const lastColon = testItemId.lastIndexOf(':');
        if (lastColon < 0 || lastColon === testItemId.length - 1) {
            return null;
        }
        return testItemId.slice(lastColon + 1);
    }

    async discoverTests(): Promise<void> {
        // Clear and re-populate from config
        this.testController.items.replace([]);

        const testRunsFileUri = await findTestRunsFiles();
        if (!testRunsFileUri) {
            return;
        }

        // Render as a tree: file -> TEST_RUN_ID
        const rel = vscode.workspace.asRelativePath(testRunsFileUri, false);
        const fileItemId = `testruns-file:${testRunsFileUri.toString()}`;
        const fileItem = this.testController.createTestItem(fileItemId, `$(file) ${rel}`);
        fileItem.canResolveChildren = true;
        this.testController.items.add(fileItem);

        const allTestRunIds = await readOaTestRunDefinitions(testRunsFileUri);

        for (const id of allTestRunIds) {
            const testRun = getOaTestRunDefinitionById(id);

            if (!testRun) {
                continue;
            }
            const itemId = `testrun:${testRunsFileUri.toString()}:${id}`;
            const hasChildren = (testRun.childTestRunIds?.length ?? 0) > 0;
            const hasTestSuite = !!testRun.testSuite;

            const icon = hasChildren ? 'list-tree' : hasTestSuite ? 'beaker' : 'symbol-method';
            const child = this.testController.createTestItem(itemId, `$(${icon}) ${id}`);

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

            if (testRun.childTestRunIds && testRun.childTestRunIds.length > 0) {
                child.canResolveChildren = true;
                for (const trChild of testRun.childTestRunIds) {
                    const itemIdTrChild = itemId + `:testrun-child::${trChild}`;
                    const testRunChildItem = this.testController.createTestItem(
                        itemIdTrChild,
                        `$(symbol-method) ${trChild}`,
                    );
                    child.children.add(testRunChildItem);
                }
            }

            if (testRun.testSuite) {
                child.canResolveChildren = true;
                const tsIdentifier = testRun.testSuite.id + '/' + testRun.testSuite.configRelPath;
                const itemIdTsChild = itemId + `:testsuite::${tsIdentifier}`;
                const testSuiteItem = this.testController.createTestItem(
                    itemIdTsChild,
                    `$(beaker) ${tsIdentifier}`,
                );

                description = '';
                if (testRun.testSuite.name) {
                    description += `(${testRun.testSuite.name})`;
                }
                if (testRun.testSuite.description) {
                    if (description.length > 0) {
                        description += ' ';
                    }
                    description += testRun.testSuite.description;
                }

                testSuiteItem.description = description.length > 0 ? description : undefined;
                child.children.add(testSuiteItem);
            }
        }

    }

    setAutoDiscovery(context: vscode.ExtensionContext): void {
        if (this.autoDiscoveryEnabled) {
            return;
        }
        this.autoDiscoveryEnabled = true;

        const watcherConfig = vscode.workspace.createFileSystemWatcher(
            '**/testRuns.config',
        );
        const watcherJson = vscode.workspace.createFileSystemWatcher('**/testRuns.json');

        const refresh = () => {
            void this.discoverTests();
        };

        watcherConfig.onDidCreate(refresh, this, this.disposables);
        watcherConfig.onDidChange(refresh, this, this.disposables);
        watcherConfig.onDidDelete(refresh, this, this.disposables);
        watcherJson.onDidCreate(refresh, this, this.disposables);
        watcherJson.onDidChange(refresh, this, this.disposables);
        watcherJson.onDidDelete(refresh, this, this.disposables);

        this.disposables.push(watcherConfig, watcherJson);
        context.subscriptions.push(watcherConfig, watcherJson);
    }

    dispose(): void {
        // Allow recreation in the same extension host after dispose.
        const globalState = getGlobalSingletonState();
        if (globalState.instance === this) {
            globalState.instance = undefined;
        }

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

export function getOrCreateCtrlTfTestController(): CtrlTfTestController {
    const globalState = getGlobalSingletonState();
    if (!globalState.instance) {
        globalState.instance = new CtrlTfTestController();
    }

    return globalState.instance;
}

export function registerCtrlTfTestController(
    context: vscode.ExtensionContext,
): vscode.TestController {
    const controller = getOrCreateCtrlTfTestController();
    if (!context.subscriptions.includes(controller)) {
        context.subscriptions.push(controller);
    }

    controller.setAutoDiscovery(context);
    void controller.discoverTests();
    return controller.testController;
}

export function disposeCtrlTfTestController(): void {
    const globalState = getGlobalSingletonState();
    if (globalState.instance) {
        try {
            globalState.instance.dispose();
        } finally {
            globalState.instance = undefined;
        }
    }
}
