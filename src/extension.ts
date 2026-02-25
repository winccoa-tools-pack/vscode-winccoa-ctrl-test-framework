// src/extension.ts
import * as vscode from 'vscode';
import { Buffer } from 'buffer';
import * as path from 'path';
import { ExtensionOutputChannel } from './extensionOutput';
import { EXTENSION_CONFIG_SECTION, EXTENSION_ID, EXTENSION_NAME } from './const';
import { parseOaJson } from './testframework/oaJson';
import { cleanupCoreExtensionIntegration, setupCoreExtensionIntegration } from './otherExtensions';
import {
    getRunnableProjects,
    ProjEnvProject,
    ProjEnvProjectFileSysStruct,
} from '@winccoa-tools-pack/npm-winccoa-core';
import { CtrlComponent } from '@winccoa-tools-pack/npm-winccoa-core/types/components/implementations/CtrlComponent';
import { FlatTestController } from './testControllers/flatTestController';
import { TreeTestController } from './testControllers/treeTestController';
import { SuiteFolderTestController } from './testControllers/suiteFolderTestController';
import { getTestResultWatcher, disposeTestResultWatcher } from './results';

// Selected TestRunner project state
let selectedTestRunnerProject: ProjEnvProject | null = null;
let testRunnerProjectStatusBarItem: vscode.StatusBarItem | null = null;

// Multiple test controllers
let flatTestController: FlatTestController | null = null;
let treeTestController: TreeTestController | null = null;
let suiteFolderTestController: SuiteFolderTestController | null = null;

export async function activate(context: vscode.ExtensionContext) {
    // Initialize output channel
    const outputChannel = ExtensionOutputChannel.initialize();
    context.subscriptions.push(outputChannel);

    ExtensionOutputChannel.info('Extension', `${EXTENSION_NAME} (${EXTENSION_ID}) activated`);
    ExtensionOutputChannel.info('Extension', `Extension Path: ${context.extensionPath}`);
    ExtensionOutputChannel.debug('Extension', `VS Code Version: ${vscode.version}`);

    // Register multiple Test Explorer controllers for different views
    flatTestController = new FlatTestController();
    context.subscriptions.push(flatTestController);

    treeTestController = new TreeTestController();
    context.subscriptions.push(treeTestController);

    suiteFolderTestController = new SuiteFolderTestController();
    context.subscriptions.push(suiteFolderTestController);

    // Discover tests on all controllers initially
    void discoverAllTests();

    // After discovery completes, prompt to scan test results
    void promptAndScanResults();

    // Setup Core extension integration if in automatic mode
    await setupCoreExtensionIntegration(context);

    // Watch for configuration changes
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(`${EXTENSION_CONFIG_SECTION}.logLevel`)) {
                ExtensionOutputChannel.updateLogLevel();
            }
            if (e.affectsConfiguration(`${EXTENSION_CONFIG_SECTION}.pathSource`)) {
                // Re-setup Core integration when mode changes
                void setupCoreExtensionIntegration(context);
            }
        }),
    );

    const startTestRunnerDisposable = vscode.commands.registerCommand(
        'winccoa.ctrlTestFramework.startTestRunner',
        async (arg1?: unknown) => {
            const testRunsFileUri = arg1 instanceof vscode.Uri ? arg1 : undefined;
            const explicitId = typeof arg1 === 'string' ? sanitizeTestRunId(arg1) : null;

            // If invoked from the command palette (no resource URI, no explicit id),
            // always show a filtered picker with all available test runs.
            const invokedFromCommandPalette = !testRunsFileUri && !explicitId;
            if (invokedFromCommandPalette) {
                const picked = await pickTestRunIdFromWorkspace();
                await startTestRunner(picked);
                return;
            }

            // If invoked from context menu, prefer selected/line-based ID, else pick from file/workspace.
            const inferredId = explicitId ?? resolveTestRunIdFromActiveEditor();
            if (inferredId) {
                await startTestRunner(inferredId);
                return;
            }

            const picked = testRunsFileUri
                ? await pickTestRunIdFromTestRunsFile(testRunsFileUri)
                : await pickTestRunIdFromWorkspace();
            await startTestRunner(picked);
        },
    );

    context.subscriptions.push(startTestRunnerDisposable);

    // Initialize status bar item for selected TestRunner project
    testRunnerProjectStatusBarItem = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Left,
        100,
    );
    testRunnerProjectStatusBarItem.command = 'winccoa.ctrlTestFramework.selectTestRunnerProject';
    testRunnerProjectStatusBarItem.tooltip = 'Click to select WinCC OA TestRunner project';
    updateTestRunnerProjectStatusBar();
    context.subscriptions.push(testRunnerProjectStatusBarItem);

    const selectTestRunnerProjectDisposable = vscode.commands.registerCommand(
        'winccoa.ctrlTestFramework.selectTestRunnerProject',
        async () => {
            await selectTestRunnerProject();
        },
    );
    context.subscriptions.push(selectTestRunnerProjectDisposable);

    const startTestSuiteDisposable = vscode.commands.registerCommand(
        'winccoa.ctrlTestFramework.startTestSuite',
        async (arg1?: unknown) => {
            const testSuiteFileUri = await resolveTestSuiteFileUriFromArg(arg1);
            if (!testSuiteFileUri) {
                vscode.window.showWarningMessage(
                    'No testSuite*.config found/selected. Use the context menu on a testSuite.config (or on a folder containing one).',
                );
                return;
            }

            const owningTestRunIds = await findOwningTestRunIdsForTestSuite(testSuiteFileUri);
            if (owningTestRunIds.length === 0) {
                vscode.window.showWarningMessage(
                    `No TEST_RUNS entry found for ${vscode.workspace.asRelativePath(
                        testSuiteFileUri,
                        false,
                    )}.`,
                );
                return;
            }

            let selectedId: string | null = owningTestRunIds[0] ?? null;
            if (owningTestRunIds.length > 1) {
                const picked = await vscode.window.showQuickPick(
                    owningTestRunIds.map((id) => {
                        const def = getOaTestRunDefinitionById(id);
                        return {
                            label: id,
                            description: def?.name,
                            detail: def?.description,
                        };
                    }),
                    {
                        title: 'Select TEST_RUN_ID for this Test Suite',
                        placeHolder: 'Multiple test runs reference this suite; pick one to start',
                        matchOnDescription: true,
                        matchOnDetail: true,
                    },
                );
                selectedId = picked ? sanitizeTestRunId(picked.label) : null;
            }

            await vscode.commands.executeCommand(
                'winccoa.ctrlTestFramework.startTestRunner',
                selectedId,
            );
        },
    );
    context.subscriptions.push(startTestSuiteDisposable);
}

async function discoverAllTests(): Promise<void> {
    try {
        await Promise.all([
            flatTestController?.discoverTests(),
            treeTestController?.discoverTests(),
            suiteFolderTestController?.discoverTests(),
        ]);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        ExtensionOutputChannel.error('Discovery', `Failed to discover tests: ${message}`);
    }
}

async function promptAndScanResults(): Promise<void> {
    // Wait a bit for test discovery to complete first
    await new Promise((resolve) => setTimeout(resolve, 500));

    const rootPath = getTestWorkspaceRootPath();
    if (!rootPath) {
        // No test workspace found, skip
        return;
    }

    const scanOption = 'Scan Results';
    const skipOption = 'Skip';

    const choice = await vscode.window.showInformationMessage(
        'WinCC OA TestFramework: Would you like to scan existing test results?',
        scanOption,
        skipOption,
    );

    const watcher = getTestResultWatcher();

    if (choice === scanOption) {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: 'Scanning test results...',
                cancellable: false,
            },
            async (progress) => {
                const results = await watcher.scanAll();
                const stats = watcher.getStatistics();

                progress.report({ increment: 100 });

                vscode.window.showInformationMessage(
                    `Scanned ${stats.total} test results: ${stats.passed} passed, ${stats.failed} failed, ${stats.crashed} crashed`,
                );
            },
        );
    }

    // Start the file watcher for live updates
    watcher.start();

    // Subscribe to result changes
    watcher.onResultsChanged((event) => {
        if (event.type === 'added' || event.type === 'updated') {
            const result = event.result;
            if (result) {
                const statusIcon =
                    result.status === 'passed' ? '✓' : result.status === 'failed' ? '✗' : '!';
                ExtensionOutputChannel.info(
                    'Results',
                    `${statusIcon} ${result.scriptName ?? result.projectName}: ${
                        result.passedTests
                    }/${result.totalTests} passed`,
                );
            }
        } else if (event.type === 'cleared') {
            ExtensionOutputChannel.info('Results', 'Test results cleared');
        }

        // Update all test controllers with latest results
        const allResults = watcher.getAllResults();
        flatTestController?.updateResults(allResults);
        treeTestController?.updateResults(allResults);
        suiteFolderTestController?.updateResults(allResults);
    });
}

async function resolveTestSuiteFileUriFromArg(arg1?: unknown): Promise<vscode.Uri | null> {
    if (arg1 instanceof vscode.Uri) {
        try {
            const stat = await vscode.workspace.fs.stat(arg1);
            const isDir = (stat.type & vscode.FileType.Directory) !== 0;
            if (!isDir) {
                return arg1;
            }

            const exclude = '**/{node_modules,.git,out,dist}/**';
            const candidates = await vscode.workspace.findFiles(
                new vscode.RelativePattern(arg1, '**/testSuite*.config'),
                exclude,
                200,
            );

            if (candidates.length === 0) {
                return null;
            }
            if (candidates.length === 1) {
                return candidates[0];
            }

            const picked = await vscode.window.showQuickPick(
                candidates.map((uri) => ({
                    label: vscode.workspace.asRelativePath(uri, false),
                    uri,
                })),
                {
                    title: 'Select testSuite*.config',
                    placeHolder: 'Multiple test suite configs found; pick the one to execute',
                },
            );

            return picked?.uri ?? null;
        } catch {
            return null;
        }
    }

    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return null;
    }

    const uri = editor.document.uri;
    const filename = path.basename(uri.fsPath).toLowerCase();
    if (filename.startsWith('testsuite') && filename.endsWith('.config')) {
        return uri;
    }

    return null;
}

async function findOwningTestRunIdsForTestSuite(testSuiteFileUri: vscode.Uri): Promise<string[]> {
    const testRunsFileUri = await findTestRunsFiles();
    if (!testRunsFileUri) {
        return [];
    }

    await readOaTestRunDefinitions(testRunsFileUri);
    if (!cachedTestRunDefinitions) {
        return [];
    }

    const suiteFileNorm = normalizeForCompare(testSuiteFileUri.fsPath);
    const suiteIdFromPath = inferSuiteIdFromFilePath(testSuiteFileUri.fsPath);

    const matches: string[] = [];
    for (const def of Object.values(cachedTestRunDefinitions)) {
        const suite = def.testSuite;
        if (!suite) {
            continue;
        }

        // Strong match: path ends with /<suiteId>/<configRelPath>
        const expectedSuffix = `/${suite.id}/${suite.configRelPath}`;
        if (suiteFileNorm.endsWith(normalizeForCompare(expectedSuffix))) {
            matches.push(def.id);
            continue;
        }

        // Fallback match: suite folder name equals suite id AND config filename matches.
        const configFileName = path.basename(suite.configRelPath).toLowerCase();
        const suiteFileName = path.basename(testSuiteFileUri.fsPath).toLowerCase();
        if (suiteIdFromPath && suiteIdFromPath === suite.id && suiteFileName === configFileName) {
            matches.push(def.id);
        }
    }

    // De-dup (can happen via the two match modes)
    return Array.from(new Set(matches));
}

function inferSuiteIdFromFilePath(filePath: string): string | null {
    const parent = path.basename(path.dirname(filePath)).trim();
    return parent.length > 0 ? parent : null;
}

function normalizeForCompare(p: string): string {
    return p.replace(/\\/g, '/').toLowerCase();
}

export function deactivate() {
    ExtensionOutputChannel.info('Extension', `WinCC OA ${EXTENSION_NAME} Extension deactivated`);
    cleanupCoreExtensionIntegration();

    // Dispose test controllers
    flatTestController?.dispose();
    flatTestController = null;
    treeTestController?.dispose();
    treeTestController = null;
    suiteFolderTestController?.dispose();
    suiteFolderTestController = null;

    // Clear cached test run data
    clearTestRunCache();

    // Dispose test result watcher
    disposeTestResultWatcher();

    if (testRunnerProjectStatusBarItem) {
        testRunnerProjectStatusBarItem.dispose();
        testRunnerProjectStatusBarItem = null;
    }
    selectedTestRunnerProject = null;
}

// ---------- TestRunner Project Selection ----------

type SelectProjectResult = ProjEnvProject | null | 'cancelled';

async function selectTestRunnerProject(): Promise<SelectProjectResult> {
    try {
        const runnable = await getRunnableProjects();

        if (runnable.length === 0) {
            vscode.window.showWarningMessage(
                'No runnable WinCC OA projects found. Please register a project first.',
            );
            return null;
        }

        // Sort projects: prefer TfCustomized/QgTfCustomized variants first
        const sorted = [...runnable].sort((a, b) => {
            const aName = a.getName().toLowerCase();
            const bName = b.getName().toLowerCase();
            const aIsTf = aName.includes('tfcustomized') || aName.includes('qgtfcustomized');
            const bIsTf = bName.includes('tfcustomized') || bName.includes('qgtfcustomized');
            if (aIsTf && !bIsTf) return -1;
            if (!aIsTf && bIsTf) return 1;
            return aName.localeCompare(bName);
        });

        const items = sorted.map((proj) => ({
            label: `$(folder) ${proj.getName()}`,
            description: proj.getVersion() ? `WinCC OA ${proj.getVersion()}` : undefined,
            detail: proj.getDir(),
            project: proj,
        }));

        const picked = await vscode.window.showQuickPick(items, {
            title: 'Select WinCC OA TestRunner Project',
            placeHolder: 'Pick the project to run TestFramework (testRunner.ctl)',
            matchOnDescription: true,
            matchOnDetail: true,
        });

        if (!picked) {
            // User cancelled the picker - return 'cancelled' to distinguish from "no projects found"
            return 'cancelled';
        }

        selectedTestRunnerProject = picked.project;
        updateTestRunnerProjectStatusBar();

        ExtensionOutputChannel.info(
            'TestRunner',
            `Selected TestRunner project: ${picked.project.getName()} (${
                picked.project.getVersion() ?? 'unknown version'
            })`,
        );

        return selectedTestRunnerProject;
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        ExtensionOutputChannel.error('TestRunner', `Failed to get runnable projects: ${message}`);
        vscode.window.showErrorMessage(`Failed to list WinCC OA projects: ${message}`);
        return null;
    }
}

function updateTestRunnerProjectStatusBar(): void {
    if (!testRunnerProjectStatusBarItem) {
        return;
    }

    if (selectedTestRunnerProject) {
        const name = selectedTestRunnerProject.getName();
        const version = selectedTestRunnerProject.getVersion();
        testRunnerProjectStatusBarItem.text = `$(beaker) ${name}`;
        testRunnerProjectStatusBarItem.tooltip = version
            ? `TestRunner Project: ${name} (WinCC OA ${version})\nClick to change`
            : `TestRunner Project: ${name}\nClick to change`;
    } else {
        testRunnerProjectStatusBarItem.text = '$(beaker) Select TestRunner Project';
        testRunnerProjectStatusBarItem.tooltip = 'Click to select WinCC OA TestRunner project';
    }

    testRunnerProjectStatusBarItem.show();
}

export function getSelectedTestRunnerProject(): ProjEnvProject | null {
    return selectedTestRunnerProject;
}

async function startTestRunner(testRunId: string | null): Promise<void> {
    if (!testRunId) {
        vscode.window.showWarningMessage(
            'No TEST_RUN_ID found. Select an ID (e.g. "AT_MANDATORY_PR") in testRuns.config and try again.',
        );
        return;
    }

    // Ensure a project is selected
    let project = selectedTestRunnerProject;
    if (!project) {
        const result = await selectTestRunnerProject();
        if (result === 'cancelled') {
            // User cancelled the picker - silently return
            return;
        }
        if (!result) {
            // No projects found - warning already shown by selectTestRunnerProject
            return;
        }
        project = result;
    }

    const version = project.getVersion();
    if (!version) {
        vscode.window.showErrorMessage(
            `Cannot determine WinCC OA version for project "${project.getName()}".`,
        );
        return;
    }

    const configPath = project.getConfigPath();
    const logPath = path.join(
        project.getDir(ProjEnvProjectFileSysStruct.LOG_REL_PATH),
        'PVSS_II.log',
    );

    ExtensionOutputChannel.info(
        'TestRunner',
        `Starting testRunner.ctl for TEST_RUN_ID='${testRunId}' with project '${project.getName()}' (WinCC OA ${version})`,
    );
    ExtensionOutputChannel.debug('TestRunner', `Config path: ${configPath}`);
    ExtensionOutputChannel.debug('TestRunner', `Log path: ${logPath}`);

    // Show progress notification
    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Running TestRunner: ${testRunId}`,
            cancellable: false,
        },
        async (progress) => {
            progress.report({ message: 'Starting CTRL manager...' });

            try {
                const ctrlComponent = new CtrlComponent();
                ctrlComponent.setVersion(version);

                // Log output callback

                // Start testRunner.ctl with the test run ID
                // Args: scriptName, [testRunId, '-n', '-config', configPath]
                const exitCode = await ctrlComponent.start([
                    'testRunner.ctl',
                    testRunId,
                    '-n',
                    '-config',
                    configPath,
                ]);

                if (exitCode === 0) {
                    ExtensionOutputChannel.info(
                        'TestRunner',
                        `TestRunner completed successfully for TEST_RUN_ID='${testRunId}'`,
                    );
                    vscode.window.showInformationMessage(
                        `TestRunner completed successfully for '${testRunId}'.`,
                    );
                } else {
                    ExtensionOutputChannel.error(
                        'TestRunner',
                        `TestRunner failed for TEST_RUN_ID='${testRunId}' with exit code ${exitCode}`,
                    );
                    const openLog = 'Open Log';
                    const result = await vscode.window.showErrorMessage(
                        `TestRunner failed for '${testRunId}' (exit code: ${exitCode}).`,
                        openLog,
                    );
                    if (result === openLog) {
                        const logUri = vscode.Uri.file(logPath);
                        await vscode.window.showTextDocument(logUri);
                    }
                }
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                ExtensionOutputChannel.error(
                    'TestRunner',
                    `Failed to start testRunner.ctl: ${message}`,
                    err instanceof Error ? err : undefined,
                );
                const openLog = 'Open Log';
                const result = await vscode.window.showErrorMessage(
                    `Failed to start TestRunner: ${message}`,
                    openLog,
                );
                if (result === openLog) {
                    const logUri = vscode.Uri.file(logPath);
                    try {
                        await vscode.window.showTextDocument(logUri);
                    } catch {
                        vscode.window.showWarningMessage(`Log file not found: ${logPath}`);
                    }
                }
            }
        },
    );
}

function resolveTestRunIdFromActiveEditor(): string | null {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return null;
    }

    const doc = editor.document;
    const selection = editor.selection;
    const selectionText = doc.getText(selection);

    if (selectionText.trim().length > 0) {
        return extractTestRunId(selectionText);
    }

    // No selection: attempt to infer from current line.
    const lineText = doc.lineAt(selection.active.line).text;
    const fromLine = extractTestRunId(lineText);
    if (fromLine) {
        return fromLine;
    }

    // Fallback: word at cursor
    const wordRange = doc.getWordRangeAtPosition(selection.active, /[A-Za-z0-9_]+/);
    if (wordRange) {
        return sanitizeTestRunId(doc.getText(wordRange));
    }

    return null;
}

function extractTestRunId(text: string): string | null {
    // Typical line format: "AT_MANDATORY_PR": {
    const m1 = text.match(/"(?<id>[A-Za-z0-9_]+)"\s*:/);
    if (m1?.groups?.id) {
        return sanitizeTestRunId(m1.groups.id);
    }

    // If user selected just the identifier (with or without quotes)
    const m2 = text.match(/(?<id>[A-Za-z0-9_]{2,})/);
    if (m2?.groups?.id) {
        return sanitizeTestRunId(m2.groups.id);
    }

    return null;
}

function sanitizeTestRunId(raw: string): string {
    return raw.trim().replace(/^"|"$/g, '');
}

async function pickTestRunIdFromWorkspace(): Promise<string | null> {
    const uri = await findTestRunsFiles();

    if (!uri) {
        return null;
    }

    return pickTestRunIdFromTestRunsFile(uri);
}

export async function findTestRunsFiles(): Promise<vscode.Uri | null> {
    // Get workspace folders
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        vscode.window.showWarningMessage('No workspace folder open.');
        return null;
    }

    // Get the configured test workspace root (relative path)
    const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
    const configuredRoot = config.get<string>('testWorkspaceRoot', 'WinCC_OA_Test');

    // Try to find testRuns.config in the configured path first (fast path)
    for (const folder of workspaceFolders) {
        const testRootPath = path.join(folder.uri.fsPath, configuredRoot);
        const testRunsConfigPath = path.join(testRootPath, 'testRuns.config');
        const testRunsJsonPath = path.join(testRootPath, 'testRuns.json');

        // Check if either file exists
        const configUri = vscode.Uri.file(testRunsConfigPath);
        const jsonUri = vscode.Uri.file(testRunsJsonPath);

        try {
            await vscode.workspace.fs.stat(configUri);
            return setTestRunsFile(configUri, testRootPath);
        } catch {
            // File doesn't exist, try .json
        }

        try {
            await vscode.workspace.fs.stat(jsonUri);
            return setTestRunsFile(jsonUri, testRootPath);
        } catch {
            // File doesn't exist, continue search
        }
    }

    // Fallback: search entire workspace (slower)
    ExtensionOutputChannel.debug(
        'Discovery',
        `testRuns.config not found in configured path '${configuredRoot}', searching workspace...`,
    );

    const exclude = '**/{node_modules,.git,out,dist}/**';
    const [a, b] = await Promise.all([
        vscode.workspace.findFiles('**/testRuns.config', exclude, 50),
        vscode.workspace.findFiles('**/testRuns.json', exclude, 50),
    ]);

    const map = new Map<string, vscode.Uri>();
    for (const uri of [...a, ...b]) {
        map.set(uri.fsPath, uri);
    }

    const uris = Array.from(map.values());

    if (uris.length === 0) {
        vscode.window.showWarningMessage(
            "No 'testRuns.config' or 'testRuns.json' found in the workspace.",
        );
        return null;
    }

    if (uris.length > 1) {
        vscode.window.showWarningMessage(
            `Multiple 'testRuns.config' or 'testRuns.json' files found in the workspace:\n${uris
                .map((u) => '- ' + vscode.workspace.asRelativePath(u, false))
                .join('\n')}\nPlease ensure only one testRuns file is present.`,
        );
        return null;
    }

    const foundUri = uris[0];
    const rootPath = path.dirname(foundUri.fsPath);

    return setTestRunsFile(foundUri, rootPath);
}

function setTestRunsFile(uri: vscode.Uri, rootPath: string): vscode.Uri {
    // Cache the root path and URI
    cachedTestRunsFileUri = uri;
    cachedTestWorkspaceRootPath = rootPath;

    // Validate directory name
    const dirName = path.basename(rootPath);
    if (dirName !== 'WinCC_OA_Test') {
        vscode.window.showWarningMessage(
            `Test workspace directory is named '${dirName}'. ` +
                `Expected 'WinCC_OA_Test'. Consider renaming for consistency, ` +
                `or update 'winccoaCtrlTestFramework.testWorkspaceRoot' in settings.`,
        );
    }

    ExtensionOutputChannel.debug(
        'Discovery',
        `Test workspace root path: ${cachedTestWorkspaceRootPath}`,
    );

    return uri;
}

/*
componentName or  MANAGER_TYPE         | "CTRL"                           | Manager type (CTRL, UI, EVENT) or Component name without extension.
#    MANAGER_NUM          | -1                               | Manager number. Value -1 means non static manager number.
#    DEBUG_OPTIONS        |                                  | Debug options. The prefix -dbg will be added itself.
#    MANAGER_OPTIONS      |                                  | Start manager options. Like in Console. !! For Ctrl and UI it is mandatory option !!
#    ENABLE               | TRUE                             | Enables or disables this manager. You can disabled the test temporary with this option.
#    MANDATORY            | FALSE                            | Defines whether the test is mandatory or not.
#    TEST_COUNT           | 1                                | Defines the count of test repeats.
#    WITH_ENV             | empty mapping                    | Defines list with env variables.
#    DESCRIPTION          |                                  | Test manager description
#    TEST_MAX_DURATION    | 120                              | Maximal test duration in seconds
*/
class OaTestManagerDefinition {
    componentName: string;
    managerNum: number;
    debugOptions?: string;
    managerOptions: string;
    enable: boolean;
    mandatory: boolean;
    testCount: number;
    withEnv?: Record<string, string>;
    description?: string;
    testMaxDuration?: number;

    constructor(options: Record<string, unknown>) {
        this.componentName =
            typeof options['MANAGER_TYPE'] === 'string' ? options['MANAGER_TYPE'] : 'CTRL';
        this.managerNum = typeof options['MANAGER_NUM'] === 'number' ? options['MANAGER_NUM'] : -1;
        this.debugOptions =
            typeof options['DEBUG_OPTIONS'] === 'string' ? options['DEBUG_OPTIONS'] : undefined;
        this.managerOptions =
            typeof options['MANAGER_OPTIONS'] === 'string' ? options['MANAGER_OPTIONS'] : '';
        this.enable = typeof options['ENABLE'] === 'boolean' ? options['ENABLE'] : true;
        this.mandatory = typeof options['MANDATORY'] === 'boolean' ? options['MANDATORY'] : false;
        this.testCount = typeof options['TEST_COUNT'] === 'number' ? options['TEST_COUNT'] : 1;
        this.withEnv =
            typeof options['WITH_ENV'] === 'object'
                ? (options['WITH_ENV'] as Record<string, string>)
                : undefined;
        this.description =
            typeof options['DESCRIPTION'] === 'string' ? options['DESCRIPTION'] : undefined;
        this.testMaxDuration =
            typeof options['TEST_MAX_DURATION'] === 'number'
                ? options['TEST_MAX_DURATION']
                : undefined;
    }
}

type OaSubProjectDefinition = {
    id: string;
};

type OaTestProjectDefinition = {
    id: string;
    configRelPath: string;
    name?: string;
    description?: string;

    subProjects?: OaSubProjectDefinition[];
    testManagers: OaTestManagerDefinition[];

    logAnalyzerOptions?: Record<string, unknown>;
};

class OaTestSuiteDefinition {
    id: string;
    configRelPath: string;
    name?: string;
    description?: string;
    testProjects: OaTestProjectDefinition[];
    userData?: Record<string, unknown>;

    constructor(id: string, configRelPath: string) {
        this.id = id;
        this.configRelPath = configRelPath;
        this.testProjects = [];
    }

    public initFromConfigFile(): void {
        // Placeholder for future implementation
    }
}

let cachedTestRunDefinitions: Record<string, OaTestRunDefinition> | null = null;
let cachedTestWorkspaceRootPath: string | null = null;
let cachedTestRunsFileUri: vscode.Uri | null = null;

export function getOaTestRunDefinitionById(id: string): OaTestRunDefinition | null {
    if (cachedTestRunDefinitions && id in cachedTestRunDefinitions) {
        return cachedTestRunDefinitions[id];
    }
    return null;
}

export function getAllCachedTestRunDefinitions(): Record<string, OaTestRunDefinition> {
    return cachedTestRunDefinitions ?? {};
}

/**
 * Get the root path of the test workspace (directory containing testRuns.config).
 * Returns null if no testRuns.config has been discovered yet.
 */
export function getTestWorkspaceRootPath(): string | null {
    return cachedTestWorkspaceRootPath;
}

/**
 * Get the URI of the testRuns.config file.
 * Returns null if not yet discovered.
 */
export function getTestRunsFileUri(): vscode.Uri | null {
    return cachedTestRunsFileUri;
}

/**
 * Clear all cached test run data (useful for refresh/reload).
 */
export function clearTestRunCache(): void {
    cachedTestRunDefinitions = null;
    cachedTestWorkspaceRootPath = null;
    cachedTestRunsFileUri = null;
}

export class OaTestRunDefinition {
    id: string;
    name?: string;
    description?: string;

    testSuite?: OaTestSuiteDefinition;
    childTestRunIds?: string[];

    constructor(id: string, opts: Record<string, unknown> | undefined) {
        this.id = id;

        if (!opts) {
            return;
        }
        if (opts.NAME && typeof opts.NAME === 'string') {
            this.name = opts.NAME;
        }
        if (opts.DESCRIPTION && typeof opts.DESCRIPTION === 'string') {
            this.description = opts.DESCRIPTION;
        }

        if (opts.TEST_SUITE && typeof opts.TEST_SUITE === 'object') {
            const ts = opts.TEST_SUITE as Record<string, unknown>;
            if (ts.ID && typeof ts.ID === 'string') {
                const configPath =
                    ts.CONFIG && typeof ts.CONFIG === 'string' ? ts.CONFIG : 'testSuite.config';
                this.testSuite = new OaTestSuiteDefinition(ts.ID, configPath);
            }
        }

        if (opts.TEST_RUNS && Array.isArray(opts.TEST_RUNS)) {
            this.childTestRunIds = [];
            for (const child of opts.TEST_RUNS) {
                if (typeof child === 'string') {
                    this.childTestRunIds.push(child);
                }
            }
        }
    }
}

async function pickTestRunIdFromTestRunsFile(testRunsFileUri: vscode.Uri): Promise<string | null> {
    await readOaTestRunDefinitions(testRunsFileUri);
    if (!cachedTestRunDefinitions || Object.keys(cachedTestRunDefinitions).length === 0) {
        vscode.window.showWarningMessage(
            `No TEST_RUNS entries found in ${vscode.workspace.asRelativePath(
                testRunsFileUri,
                false,
            )}.`,
        );
        return null;
    }

    const picked = await vscode.window.showQuickPick(
        Object.values(cachedTestRunDefinitions).map((p) => ({
            label: p.id,
            description: p.name,
            detail: p.description,
        })),
        {
            title: 'Select TEST_RUN_ID',
            placeHolder: 'Filter and pick the test run to execute',
            matchOnDescription: true,
            matchOnDetail: true,
        },
    );

    return picked ? sanitizeTestRunId(picked.label) : null;
}

export async function readOaTestRunDefinitions(testRunsFileUri: vscode.Uri): Promise<string[]> {
    try {
        if (cachedTestRunDefinitions) {
            return Object.keys(cachedTestRunDefinitions);
        }
        const contentBytes = await vscode.workspace.fs.readFile(testRunsFileUri);
        const text = Buffer.from(contentBytes).toString('utf8');
        const parsed = parseOaJson(text) as unknown;

        const isRecord = (v: unknown): v is Record<string, unknown> =>
            typeof v === 'object' && v !== null;

        if (!isRecord(parsed)) {
            return [];
        }

        const runs = parsed['TEST_RUNS'];
        if (!isRecord(runs)) {
            return [];
        }

        cachedTestRunDefinitions = {};
        for (const [id, entryValue] of Object.entries(runs)) {
            const testRun = new OaTestRunDefinition(
                id,
                isRecord(entryValue) ? entryValue : undefined,
            );
            cachedTestRunDefinitions[id] = testRun;
        }

        return Object.keys(cachedTestRunDefinitions);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(
            `Failed to read testRuns file: ${vscode.workspace.asRelativePath(
                testRunsFileUri,
                false,
            )}. ${message}`,
        );
    }

    return [];
}
