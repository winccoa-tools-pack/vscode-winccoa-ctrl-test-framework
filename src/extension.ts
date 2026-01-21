// src/extension.ts
import * as vscode from 'vscode';
import { Buffer } from 'buffer';
import { OaJsonValue, parseOaJson } from './testframework/oaJson';
import { registerCtrlTfTestController } from './ctrlTfTestController';
import { get } from 'http';

export function activate(context: vscode.ExtensionContext) {
    // Register an (initially empty) Test Explorer controller.
    registerCtrlTfTestController(context);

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
}

export function deactivate() {
    // Clean up if needed
}

async function startTestRunner(testRunId: string | null): Promise<void> {
    // Placeholder implementation (will be replaced with Script Actions execution)
    if (!testRunId) {
        vscode.window.showWarningMessage(
            'No TEST_RUN_ID found. Select an ID (e.g. "AT_MANDATORY_PR") in testRuns.config and try again.',
        );
        return;
    }

    vscode.window.showInformationMessage(
        `Placeholder: would start WinCC OA TestRunner for TEST_RUN_ID='${testRunId}'.`,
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
            "Multiple 'testRuns.config' or 'testRuns.json' files found in the workspace.",
        );
        return null;
    }

    return uris[0];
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

    constructor(options : Record<string, unknown>) {
        this.componentName = typeof options['MANAGER_TYPE'] === 'string' ? options['MANAGER_TYPE'] : 'CTRL';
        this.managerNum = typeof options['MANAGER_NUM'] === 'number' ? options['MANAGER_NUM'] : -1;
        this.debugOptions = typeof options['DEBUG_OPTIONS'] === 'string' ? options['DEBUG_OPTIONS'] : undefined;
        this.managerOptions = typeof options['MANAGER_OPTIONS'] === 'string' ? options['MANAGER_OPTIONS'] : '';
        this.enable = typeof options['ENABLE'] === 'boolean' ? options['ENABLE'] : true;
        this.mandatory = typeof options['MANDATORY'] === 'boolean' ? options['MANDATORY'] : false;
        this.testCount = typeof options['TEST_COUNT'] === 'number' ? options['TEST_COUNT'] : 1;
        this.withEnv = typeof options['WITH_ENV'] === 'object' ? options['WITH_ENV'] as Record<string, string> : undefined;
        this.description = typeof options['DESCRIPTION'] === 'string' ? options['DESCRIPTION'] : undefined;
        this.testMaxDuration = typeof options['TEST_MAX_DURATION'] === 'number' ? options['TEST_MAX_DURATION'] : undefined;
    }
};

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

class OaTestSuiteDefinition  {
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

    public initFromConfigFile(wsPath: string) : void {
        // Placeholder for future implementation
    }

};



let cachedTestRunDefinitions: Record<string, OaTestRunDefinition> | null = null;

export function getOaTestRunDefinitionById(id: string): OaTestRunDefinition | null {
    if (cachedTestRunDefinitions && id in cachedTestRunDefinitions) {
        return cachedTestRunDefinitions[id];
    }
    return null;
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
                    ts.CONFIG && typeof ts.CONFIG === 'string'
                        ? ts.CONFIG
                        : 'testSuite.config';
                this.testSuite = new OaTestSuiteDefinition(
                    ts.ID,
                    configPath
                );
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
};

async function pickTestRunIdFromTestRunsFile(testRunsFileUri: vscode.Uri): Promise<string | null> {
    await readOaTestRunDefinitions(testRunsFileUri);
    if (!cachedTestRunDefinitions || Object.keys(cachedTestRunDefinitions).length === 0) {
        vscode.window.showWarningMessage(
            `No TEST_RUNS entries found in ${vscode.workspace.asRelativePath(testRunsFileUri, false)}.`,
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

            const testRun = new OaTestRunDefinition(id, isRecord(entryValue) ? entryValue : undefined);
            cachedTestRunDefinitions[id] = testRun;
        }

        return Object.keys(cachedTestRunDefinitions);

    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(
            `Failed to read testRuns file: ${vscode.workspace.asRelativePath(testRunsFileUri, false)}. ${message}`,
        );
    }

    return [];
}
