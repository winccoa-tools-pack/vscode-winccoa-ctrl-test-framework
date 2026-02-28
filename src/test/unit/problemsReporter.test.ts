import * as assert from 'assert';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import {
    buildDiagnosticsByUri,
    pickLatestResultsPerProject,
    pickRelevantResultsPerProject,
} from '../../results/problemsReporter';
import { ParsedTestResult } from '../../results/types';

function makeResult(overrides: Partial<ParsedTestResult>): ParsedTestResult {
    return {
        fileUri: overrides.fileUri ?? vscode.Uri.file(path.join(os.tmpdir(), 'r.json')).toString(),
        suiteId: overrides.suiteId ?? 'suite_A',
        projectName: overrides.projectName ?? 'Project1',
        timestamp: overrides.timestamp ?? 1,
        guid: overrides.guid ?? '11111111-1111-1111-1111-111111111111',
        result:
            overrides.result ??
            ({
                TestManager: {
                    ExitCode: 0,
                },
                TestCases: [],
            } as any),
        status: overrides.status ?? 'passed',
        totalTests: overrides.totalTests ?? 0,
        passedTests: overrides.passedTests ?? 0,
        failedTests: overrides.failedTests ?? 0,
        scriptName: overrides.scriptName,
    };
}

suite('ProblemsReporter Unit Tests', () => {
    // Platform-appropriate paths so tests pass on both Windows and Linux CI
    const testScriptsDir = path.join(os.tmpdir(), 'tf-test-scripts');
    const resultsDir = path.join(os.tmpdir(), 'WinCC_OA_Test', 'Results', 'Partly');

    test('pickLatestResultsPerProject keeps newest by timestamp', () => {
        const oldRes = makeResult({ suiteId: 'suite_A', projectName: 'P', timestamp: 1 });
        const newRes = makeResult({ suiteId: 'suite_A', projectName: 'P', timestamp: 2 });
        const other = makeResult({ suiteId: 'suite_A', projectName: 'Q', timestamp: 3 });

        const picked = pickLatestResultsPerProject([oldRes, newRes, other]);

        assert.strictEqual(picked.length, 2);
        const keys = picked.map((r) => `${r.suiteId}/${r.projectName}:${r.timestamp}`).sort();
        assert.deepStrictEqual(keys, ['suite_A/P:2', 'suite_A/Q:3']);
    });

    test('pickRelevantResultsPerProject prefers newest failing result for Problems', () => {
        const oldFail = makeResult({
            suiteId: 'suite_A',
            projectName: 'P',
            timestamp: 1,
            status: 'failed',
        });
        const newPass = makeResult({
            suiteId: 'suite_A',
            projectName: 'P',
            timestamp: 2,
            status: 'passed',
        });

        const picked = pickRelevantResultsPerProject([oldFail, newPass]);
        assert.strictEqual(picked.length, 1);
        assert.strictEqual(picked[0].status, 'failed');
        assert.strictEqual(picked[0].timestamp, 1);
    });

    test('pickRelevantResultsPerProject includes newest KnownBug file even when failures exist', () => {
        const failing = makeResult({
            fileUri: vscode.Uri.file(path.join(os.tmpdir(), 'fail.json')).toString(),
            suiteId: 'suite_A',
            projectName: 'P',
            timestamp: 10,
            status: 'failed',
            result: {
                TestManager: { ExitCode: 0 },
                TestCases: [{ TcId: 'FAIL-1', Result: 'Fail' }],
            },
        });

        const knownBug = makeResult({
            fileUri: vscode.Uri.file(path.join(os.tmpdir(), 'kb.json')).toString(),
            suiteId: 'suite_A',
            projectName: 'P',
            timestamp: 20,
            status: 'passed',
            result: {
                TestManager: { ExitCode: 0 },
                Statistic: { Passed: 1, Failed: 0, Aborted: 0, KnownBugs: 1 } as any,
                TestCases: [
                    {
                        TcId: 'KB-1',
                        Result: 'KnownBug',
                        KnownBug: '21208',
                        Method: 'oaUnitAssertEqual',
                    },
                ],
            },
        });

        const picked = pickRelevantResultsPerProject([failing, knownBug]);

        // Should include both, so KnownBug warnings are not hidden.
        assert.strictEqual(picked.length, 2);
        const pickedTimestamps = picked.map((r) => r.timestamp).sort((a, b) => a - b);
        assert.deepStrictEqual(pickedTimestamps, [10, 20]);
    });

    test('buildDiagnosticsByUri creates diagnostics for failed cases with location', async () => {
        const failing = makeResult({
            fileUri: vscode.Uri.file(
                path.join(
                    resultsDir,
                    'suite_A',
                    'Project1',
                    '1_{11111111-1111-1111-1111-111111111111}.json',
                ),
            ).toString(),
            suiteId: 'suite_A',
            projectName: 'Project1',
            status: 'failed',
            result: {
                TestManager: { ExitCode: 0 },
                TestCases: [
                    {
                        TcId: 'TC-1',
                        Note: 'something failed',
                        Result: 'Fail',
                        Method: 'oaUnitAssertTrue',
                        ErrMsg: 'expected true',
                        CurrentValue: 'false',
                        ReferenceValue: 'true',
                        StackTrace: [`void test() at ${path.join(testScriptsDir, 'test.ctl')}:42`],
                    },
                    {
                        TcId: 'INFO-1',
                        Note: 'debug only',
                        Result: 'Undefined',
                        Method: 'oaUnitInfo',
                    },
                    {
                        TcId: 'TC-2',
                        Result: 'Pass',
                    },
                ],
            },
        });

        const diags = await buildDiagnosticsByUri([failing]);

        const expectedUri = vscode.Uri.file(path.join(testScriptsDir, 'test.ctl')).toString();
        assert.ok(diags.has(expectedUri), 'Should create diagnostics for source file');

        const list = diags.get(expectedUri) ?? [];
        assert.strictEqual(list.length, 1);
        assert.ok(list[0].message.includes('[TC-1]'));
        assert.ok(list[0].message.includes('Suite/Project: suite_A/Project1'));
        assert.ok(list[0].message.includes('CurrentValue: false'));
        assert.ok(list[0].message.includes('ReferenceValue: true'));
        assert.strictEqual(list[0].severity, vscode.DiagnosticSeverity.Error);
        assert.strictEqual(list[0].range.start.line, 41); // 0-based
    });

    test('buildDiagnosticsByUri falls back to result JSON file when no stack trace', async () => {
        const resUri = vscode.Uri.file(
            path.join(
                resultsDir,
                'suite_A',
                'Project1',
                '2_{22222222-2222-2222-2222-222222222222}.json',
            ),
        );

        const failingNoLoc = makeResult({
            fileUri: resUri.toString(),
            suiteId: 'suite_A',
            projectName: 'Project1',
            status: 'failed',
            result: {
                TestManager: { ExitCode: 0 },
                TestCases: [{ TcId: 'TC-X', Result: 'Fail' }],
            },
        });

        const diags = await buildDiagnosticsByUri([failingNoLoc]);
        assert.ok(diags.has(resUri.toString()));
        const list = diags.get(resUri.toString()) ?? [];
        assert.strictEqual(list.length, 1);
        assert.strictEqual(list[0].range.start.line, 0);
    });

    test('KnownBug can downgrade severity to warning and link to bug tracker', async () => {
        const config = vscode.workspace.getConfiguration('winccoaCtrlTestFramework');
        const oldKnownBugAsWarning = config.get<boolean>('knownBugAsWarning');
        const oldTemplate = config.get<string>('bugTrackerUrlTemplate');

        await config.update('knownBugAsWarning', true, vscode.ConfigurationTarget.Global);
        await config.update(
            'bugTrackerUrlTemplate',
            'https://tracker.example.local/issue/{id}',
            vscode.ConfigurationTarget.Global,
        );

        try {
            const failing = makeResult({
                fileUri: vscode.Uri.file(
                    path.join(
                        resultsDir,
                        'suite_A',
                        'Project1',
                        '3_{33333333-3333-3333-3333-333333333333}.json',
                    ),
                ).toString(),
                suiteId: 'suite_A',
                projectName: 'Project1',
                status: 'failed',
                result: {
                    TestManager: { ExitCode: 0 },
                    TestCases: [
                        {
                            TcId: 'TC-KB',
                            Result: 'Fail',
                            Method: 'oaUnitAssertEqual',
                            KnownBug: 'BUG-123',
                            StackTrace: [
                                `void test() at ${path.join(testScriptsDir, 'knownBug.ctl')}:10`,
                            ],
                        },
                    ],
                },
            });

            const diags = await buildDiagnosticsByUri([failing]);
            const expectedUri = vscode.Uri.file(
                path.join(testScriptsDir, 'knownBug.ctl'),
            ).toString();
            const list = diags.get(expectedUri) ?? [];
            assert.strictEqual(list.length, 1);
            assert.strictEqual(list[0].severity, vscode.DiagnosticSeverity.Warning);
            assert.ok(list[0].message.includes('KnownBug: BUG-123'));

            const code: any = list[0].code;
            assert.ok(
                code && typeof code === 'object' && code.target,
                'Diagnostic code should include a target',
            );
            assert.strictEqual(code.value, 'BUG-123');
            assert.strictEqual(
                code.target.toString(),
                'https://tracker.example.local/issue/BUG-123',
            );
        } finally {
            await config.update(
                'knownBugAsWarning',
                oldKnownBugAsWarning,
                vscode.ConfigurationTarget.Global,
            );
            await config.update(
                'bugTrackerUrlTemplate',
                oldTemplate,
                vscode.ConfigurationTarget.Global,
            );
        }
    });

    test('Method token range selects method substring when file is available', async () => {
        const tmpFile = path.join(os.tmpdir(), `tf-method-range-${Date.now()}.ctl`);
        const uri = vscode.Uri.file(tmpFile);

        const lines: string[] = [];
        for (let i = 1; i <= 60; i++) {
            if (i === 42) {
                lines.push('  oaUnitAssertTrue("hello");');
            } else {
                lines.push(`// line ${i}`);
            }
        }
        await vscode.workspace.fs.writeFile(uri, Buffer.from(lines.join('\n'), 'utf8'));

        const failing = makeResult({
            fileUri: vscode.Uri.file(
                path.join(
                    resultsDir,
                    'suite_A',
                    'Project1',
                    '4_{44444444-4444-4444-4444-444444444444}.json',
                ),
            ).toString(),
            suiteId: 'suite_A',
            projectName: 'Project1',
            status: 'failed',
            result: {
                TestManager: { ExitCode: 0 },
                TestCases: [
                    {
                        TcId: 'TC-METHOD',
                        Result: 'Fail',
                        Method: 'oaUnitAssertTrue',
                        ErrMsg: 'expected true',
                        StackTrace: [`void test() at ${tmpFile}:42`],
                    },
                ],
            },
        });

        const diags = await buildDiagnosticsByUri([failing]);
        const list = diags.get(uri.toString()) ?? [];
        assert.strictEqual(list.length, 1);

        const diag = list[0];
        assert.strictEqual(diag.range.start.line, 41);
        assert.strictEqual(diag.range.start.character, 2);
        assert.strictEqual(diag.range.end.character, 2 + 'oaUnitAssertTrue'.length);
    });
});
