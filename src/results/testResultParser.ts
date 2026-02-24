import * as vscode from 'vscode';
import * as path from 'path';
import { Buffer } from 'buffer';
import {
    TestResultFile,
    ParsedTestResult,
    TestCaseResult,
} from './types';
import { ExtensionOutputChannel } from '../extensionOutput';

/**
 * Parser for WinCC OA TestFramework result JSON files.
 * Handles both complete results and crash/minimal results.
 */
export class TestResultParser {
    /**
     * Parse a single result file.
     */
    async parseFile(fileUri: vscode.Uri): Promise<ParsedTestResult | null> {
        try {
            const content = await vscode.workspace.fs.readFile(fileUri);
            const text = Buffer.from(content).toString('utf8');
            const result = JSON.parse(text) as TestResultFile;

            const metadata = this.extractMetadataFromPath(fileUri.fsPath);
            if (!metadata) {
                ExtensionOutputChannel.warn(
                    'ResultParser',
                    `Could not extract metadata from path: ${fileUri.fsPath}`,
                );
                return null;
            }

            return this.createParsedResult(fileUri, result, metadata);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            ExtensionOutputChannel.error(
                'ResultParser',
                `Failed to parse result file ${fileUri.fsPath}: ${message}`,
            );
            return null;
        }
    }

    /**
     * Parse all result files in a directory recursively.
     */
    async parseDirectory(dirUri: vscode.Uri): Promise<ParsedTestResult[]> {
        const results: ParsedTestResult[] = [];

        try {
            const pattern = new vscode.RelativePattern(dirUri, '**/*.json');
            const files = await vscode.workspace.findFiles(pattern, null, 10000);

            ExtensionOutputChannel.debug(
                'ResultParser',
                `Found ${files.length} result files in ${dirUri.fsPath}`,
            );

            // Parse in parallel with limited concurrency
            const batchSize = 50;
            for (let i = 0; i < files.length; i += batchSize) {
                const batch = files.slice(i, i + batchSize);
                const batchResults = await Promise.all(
                    batch.map((uri) => this.parseFile(uri)),
                );
                for (const r of batchResults) {
                    if (r) {
                        results.push(r);
                    }
                }
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            ExtensionOutputChannel.error(
                'ResultParser',
                `Failed to parse directory ${dirUri.fsPath}: ${message}`,
            );
        }

        return results;
    }

    /**
     * Extract metadata from the file path.
     * Path format: Results/Partly/{suiteId}/{projectName}/{timestamp}_{guid}.json
     */
    private extractMetadataFromPath(
        filePath: string,
    ): { suiteId: string; projectName: string; timestamp: number; guid: string } | null {
        const normalized = filePath.replace(/\\/g, '/');
        
        // Extract filename
        const fileName = path.basename(filePath, '.json');
        const fileMatch = fileName.match(/^(\d+)_\{([a-f0-9-]+)\}$/i);
        if (!fileMatch) {
            return null;
        }

        const timestamp = parseInt(fileMatch[1], 10);
        const guid = fileMatch[2];

        // Extract suiteId and projectName from path
        // Look for /Partly/{suiteId}/{projectName}/
        const partlyMatch = normalized.match(/\/Partly\/([^/]+)\/([^/]+)\/[^/]+\.json$/i);
        if (!partlyMatch) {
            return null;
        }

        return {
            suiteId: partlyMatch[1],
            projectName: partlyMatch[2],
            timestamp,
            guid,
        };
    }

    /**
     * Create a ParsedTestResult from raw data.
     */
    private createParsedResult(
        fileUri: vscode.Uri,
        result: TestResultFile,
        metadata: { suiteId: string; projectName: string; timestamp: number; guid: string },
    ): ParsedTestResult {
        const testCases = result.TestCases ?? [];
        const statistic = result.Statistic;

        // Calculate statistics
        let passedTests = 0;
        let failedTests = 0;
        let totalTests = testCases.length;

        if (statistic) {
            passedTests = statistic.Passed;
            failedTests = statistic.Failed + statistic.Aborted;
            totalTests = statistic.Passed + statistic.Failed + statistic.Aborted;
        } else {
            // Count from test cases
            for (const tc of testCases) {
                if (tc.Result === 'Pass') {
                    passedTests++;
                } else {
                    failedTests++;
                }
            }
        }

        // Determine overall status
        let status: ParsedTestResult['status'] = 'unknown';
        if (!result.TestCases || result.TestCases.length === 0) {
            // No test cases = likely crashed
            status = result.TestManager.ExitCode === 0 ? 'passed' : 'crashed';
        } else if (failedTests > 0) {
            status = 'failed';
        } else if (passedTests > 0) {
            status = 'passed';
        }

        // Extract script name from arguments
        let scriptName: string | undefined;
        if (result.TestManager.Arguments) {
            const args = result.TestManager.Arguments.split(/\s+/);
            if (args.length > 0) {
                scriptName = args[0];
            }
        }

        return {
            fileUri: fileUri.toString(),
            suiteId: metadata.suiteId,
            projectName: metadata.projectName,
            timestamp: metadata.timestamp,
            guid: metadata.guid,
            result,
            status,
            totalTests,
            passedTests,
            failedTests,
            scriptName,
        };
    }

    /**
     * Extract script file path and line number from a test case.
     */
    extractLocation(testCase: TestCaseResult): { file: string; line: number } | null {
        if (!testCase.Location) {
            return null;
        }

        // Format: "\n    Script: C:\path\to\script.ctl\n    Line: 77"
        const scriptMatch = testCase.Location.match(/Script:\s*([^\n]+)/i);
        const lineMatch = testCase.Location.match(/Line:\s*(\d+)/i);

        if (scriptMatch && lineMatch) {
            return {
                file: scriptMatch[1].trim(),
                line: parseInt(lineMatch[1], 10),
            };
        }

        return null;
    }
}
