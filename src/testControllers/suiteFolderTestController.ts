import * as vscode from 'vscode';
import * as path from 'path';
import { BaseTestController } from './baseTestController';
import { ParsedTestResult } from '../results';
import {
    findTestRunsFiles,
    getOaTestRunDefinitionById,
    getAllCachedTestRunDefinitions,
    getTestWorkspaceRootPath,
    readOaTestRunDefinitions,
    OaTestRunDefinition,
} from '../extension';

export const SUITE_FOLDER_CONTROLLER_ID = 'winccoa.ctrlTestFramework.suiteFolderView';
export const SUITE_FOLDER_CONTROLLER_LABEL = 'WinCC OA TestSuites (Folders)';

interface SuiteFolderNode {
    name: string;
    fullPath: string;
    children: Map<string, SuiteFolderNode>;
    testRunIds: string[];
    configUris: vscode.Uri[];
}

/**
 * Suite folder test controller - displays tests organized by their TEST_SUITE folder structure.
 * Mirrors the physical testSuites/suite_XXX/subSuite/ directory layout.
 */
export class SuiteFolderTestController extends BaseTestController {
    private testRunIdMap: Map<string, string> = new Map(); // itemId -> testRunId

    constructor() {
        super(SUITE_FOLDER_CONTROLLER_ID, SUITE_FOLDER_CONTROLLER_LABEL);
    }

    async discoverTests(): Promise<void> {
        this.testController.items.replace([]);
        this.testRunIdMap.clear();

        // First, load all test run definitions and get the root path
        const testRunsFileUri = await findTestRunsFiles();
        if (!testRunsFileUri) {
            return;
        }

        await readOaTestRunDefinitions(testRunsFileUri);

        // Get the test workspace root path (directory containing testRuns.config)
        const rootPath = getTestWorkspaceRootPath();
        if (!rootPath) {
            return;
        }

        // Find all testSuite*.config files ONLY within the TestSuites subdirectory
        const testSuitesPath = path.join(rootPath, 'TestSuites');
        const testSuitesUri = vscode.Uri.file(testSuitesPath);
        const exclude = '**/{node_modules,.git,out,dist}/**';
        const suiteConfigs = await vscode.workspace.findFiles(
            new vscode.RelativePattern(testSuitesUri, '**/testSuite*.config'),
            exclude,
            500,
        );

        if (suiteConfigs.length === 0) {
            return;
        }

        // Build folder tree from suite config paths
        const rootNode = this.buildFolderTree(suiteConfigs, testRunsFileUri);

        // Create test items from the folder tree
        this.populateFromFolderTree(rootNode);
    }

    private buildFolderTree(suiteConfigs: vscode.Uri[], testRunsFileUri: vscode.Uri): SuiteFolderNode {
        const root: SuiteFolderNode = {
            name: 'TestSuites',
            fullPath: '',
            children: new Map(),
            testRunIds: [],
            configUris: [],
        };

        // Get suite to test run mappings
        const suiteToTestRuns = this.buildSuiteToTestRunMap();

        for (const configUri of suiteConfigs) {
            const relativePath = vscode.workspace.asRelativePath(configUri, false);
            const parts = relativePath.split(/[/\\]/);
            
            // Find the "TestSuites" or "testSuites" folder as the root
            let startIndex = 0;
            for (let i = 0; i < parts.length; i++) {
                if (parts[i].toLowerCase() === 'testsuites') {
                    startIndex = i;
                    break;
                }
            }

            // Navigate/create the folder hierarchy
            let current = root;
            for (let i = startIndex; i < parts.length - 1; i++) {
                const folderName = parts[i];
                if (!current.children.has(folderName)) {
                    current.children.set(folderName, {
                        name: folderName,
                        fullPath: parts.slice(0, i + 1).join('/'),
                        children: new Map(),
                        testRunIds: [],
                        configUris: [],
                    });
                }
                current = current.children.get(folderName)!;
            }

            // Add the config file to the current folder
            current.configUris.push(configUri);

            // Try to find matching test runs for this suite
            const configFileName = parts[parts.length - 1];
            const parentFolderName = parts[parts.length - 2];
            const matchKey = `${parentFolderName}/${configFileName}`.toLowerCase();

            if (suiteToTestRuns.has(matchKey)) {
                current.testRunIds.push(...suiteToTestRuns.get(matchKey)!);
            }
        }

        return root;
    }

    private getAllTestRunIds(): string[] {
        const definitions = getAllCachedTestRunDefinitions();
        return Object.keys(definitions);
    }

    private buildSuiteToTestRunMap(): Map<string, string[]> {
        const map = new Map<string, string[]>();

        // Iterate all cached test run definitions
        const definitions = getAllCachedTestRunDefinitions();
        for (const def of Object.values(definitions)) {
            const suite = def.testSuite;
            if (!suite) {
                continue;
            }

            // Key: suiteId/configFileName (lowercased for comparison)
            const key = `${suite.id}/${suite.configRelPath}`.toLowerCase();
            if (!map.has(key)) {
                map.set(key, []);
            }
            map.get(key)!.push(def.id);

            // Also add just by suite ID
            const suiteKey = suite.id.toLowerCase();
            if (!map.has(suiteKey)) {
                map.set(suiteKey, []);
            }
            map.get(suiteKey)!.push(def.id);
        }

        return map;
    }

    private populateFromFolderTree(rootNode: SuiteFolderNode): void {
        // For each child of root, create test items
        for (const [name, node] of rootNode.children) {
            this.createFolderItem(null, node);
        }
    }

    private createFolderItem(
        parent: vscode.TestItem | null,
        node: SuiteFolderNode,
    ): void {
        const isSuiteFolder = node.name.toLowerCase().startsWith('suite_') || 
                              node.name.toLowerCase().startsWith('sub_');
        const icon = isSuiteFolder ? 'beaker' : 'folder';
        const itemId = `suite-folder:${node.fullPath}`;

        const item = this.testController.createTestItem(
            itemId,
            `$(${icon}) ${node.name}`,
        );

        item.canResolveChildren = node.children.size > 0 || node.configUris.length > 0;

        if (parent) {
            parent.children.add(item);
        } else {
            this.testController.items.add(item);
        }

        // Add child folders
        for (const [, childNode] of node.children) {
            this.createFolderItem(item, childNode);
        }

        // Add config files as test items
        for (const configUri of node.configUris) {
            const configName = path.basename(configUri.fsPath);
            const configItemId = `suite-config:${configUri.fsPath}`;

            const configItem = this.testController.createTestItem(
                configItemId,
                `$(file) ${configName}`,
                configUri,
            );

            // Try to find the owning test run
            const testRunId = this.findOwningTestRun(configUri, node.name);
            if (testRunId) {
                const testRun = getOaTestRunDefinitionById(testRunId);
                if (testRun) {
                    configItem.description = testRun.name ?? testRunId;
                    this.testRunIdMap.set(configItemId, testRunId);
                }
            }

            item.children.add(configItem);
        }

        // If the folder itself represents a suite with a known test run, make it runnable
        const folderTestRunId = this.findOwningTestRunForFolder(node.name);
        if (folderTestRunId) {
            this.testRunIdMap.set(itemId, folderTestRunId);
        }
    }

    private findOwningTestRun(configUri: vscode.Uri, folderName: string): string | null {
        // Search through all test runs to find one that references this suite
        // We need to iterate - but we don't have direct access to all definitions
        // Let's try the folder name as suite ID

        // Look for test runs where TEST_SUITE.ID matches the folder name
        const testRun = this.findTestRunBySuiteId(folderName);
        return testRun?.id ?? null;
    }

    private findOwningTestRunForFolder(folderName: string): string | null {
        const testRun = this.findTestRunBySuiteId(folderName);
        return testRun?.id ?? null;
    }

    private findTestRunBySuiteId(suiteId: string): OaTestRunDefinition | null {
        // We need to scan all test runs - let's use the exported function
        // For now, directly check if a test run with this ID exists that has a suite
        const testRun = getOaTestRunDefinitionById(suiteId);
        if (testRun?.testSuite?.id === suiteId) {
            return testRun;
        }

        // Try common patterns
        const patterns = [
            suiteId,
            `AT_${suiteId.toUpperCase()}`,
            suiteId.replace(/^suite_/i, ''),
            suiteId.replace(/^sub_/i, ''),
        ];

        for (const pattern of patterns) {
            const found = getOaTestRunDefinitionById(pattern);
            if (found?.testSuite?.id?.toLowerCase() === suiteId.toLowerCase()) {
                return found;
            }
        }

        return null;
    }

    protected extractTestRunId(item: vscode.TestItem): string | null {
        return this.testRunIdMap.get(item.id) ?? null;
    }

    protected mapResultToTestItemId(result: ParsedTestResult): string | null {
        // Find test item by suiteId - look for folder items matching the suite ID
        // The suiteId typically matches the folder name (e.g., "suite_Template")
        // Scan all items recursively to find a match
        let foundId: string | null = null;

        const findMatchingItem = (items: vscode.TestItemCollection): void => {
            items.forEach((item) => {
                // Check folder items - format is suite-folder:{path}
                if (item.id.startsWith('suite-folder:')) {
                    const folderPath = item.id.slice('suite-folder:'.length);
                    const folderName = path.basename(folderPath);
                    if (folderName.toLowerCase() === result.suiteId.toLowerCase()) {
                        foundId = item.id;
                        return;
                    }
                }
                // Recurse into children
                findMatchingItem(item.children);
            });
        };

        findMatchingItem(this.testController.items);
        return foundId;
    }
}
