import * as assert from 'assert';

import {
    parseStackTraceEntry,
    extractLocationFromTestCase,
    formatTestCaseMessage,
    createTestMessagesForFailures,
} from '../../results/testMessageFactory';
import { TestCaseResult } from '../../results/types';

suite('TestMessageFactory Unit Tests', () => {
    suite('parseStackTraceEntry', () => {
        test('parses valid stack trace entry with function signature', () => {
            const entry =
                'void startTest(const string &TC_ID) at C:\\ws\\TestSuites\\suite_CTRL_Blob\\scripts\\tst_ctrl_bloblen.ctl:55';
            const result = parseStackTraceEntry(entry);

            assert.ok(result, 'Should return a valid SourceLocation');
            assert.strictEqual(result.functionName, 'void startTest(const string &TC_ID)');
            assert.strictEqual(
                result.file,
                'C:\\ws\\TestSuites\\suite_CTRL_Blob\\scripts\\tst_ctrl_bloblen.ctl',
            );
            assert.strictEqual(result.line, 55);
        });

        test('parses stack trace entry with main function', () => {
            const entry =
                'void main(string opts = "") at C:\\ws\\TestSuites\\suite_CTRL_Blob\\scripts\\tst_ctrl_bloblen.ctl:34';
            const result = parseStackTraceEntry(entry);

            assert.ok(result);
            assert.strictEqual(result.functionName, 'void main(string opts = "")');
            assert.strictEqual(
                result.file,
                'C:\\ws\\TestSuites\\suite_CTRL_Blob\\scripts\\tst_ctrl_bloblen.ctl',
            );
            assert.strictEqual(result.line, 34);
        });

        test('parses Unix-style paths', () => {
            const entry = 'void test() at /home/user/project/scripts/test.ctl:100';
            const result = parseStackTraceEntry(entry);

            assert.ok(result);
            assert.strictEqual(result.file, '/home/user/project/scripts/test.ctl');
            assert.strictEqual(result.line, 100);
        });

        test('returns null for invalid format', () => {
            assert.strictEqual(parseStackTraceEntry(''), null);
            assert.strictEqual(parseStackTraceEntry('invalid entry'), null);
            assert.strictEqual(parseStackTraceEntry('missing line number at C:\\file.ctl'), null);
        });

        test('returns null for entry without line number', () => {
            const result = parseStackTraceEntry('void test() at C:\\path\\file.ctl');
            assert.strictEqual(result, null);
        });
    });

    suite('extractLocationFromTestCase', () => {
        test('extracts location from first stack trace entry', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Fail',
                StackTrace: [
                    'void startTest(const string &TC_ID) at C:\\scripts\\test.ctl:55',
                    'void main(string opts = "") at C:\\scripts\\test.ctl:34',
                ],
            };

            const result = extractLocationFromTestCase(testCase);

            assert.ok(result);
            assert.strictEqual(result.file, 'C:\\scripts\\test.ctl');
            assert.strictEqual(result.line, 55);
        });

        test('returns null when no stack trace', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Pass',
            };

            const result = extractLocationFromTestCase(testCase);
            assert.strictEqual(result, null);
        });

        test('returns null for empty stack trace', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Pass',
                StackTrace: [],
            };

            const result = extractLocationFromTestCase(testCase);
            assert.strictEqual(result, null);
        });

        test('skips invalid entries and finds valid one', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Fail',
                StackTrace: ['invalid entry', 'void test() at C:\\scripts\\valid.ctl:100'],
            };

            const result = extractLocationFromTestCase(testCase);

            assert.ok(result);
            assert.strictEqual(result.file, 'C:\\scripts\\valid.ctl');
            assert.strictEqual(result.line, 100);
        });
    });

    suite('formatTestCaseMessage', () => {
        test('formats message with TcId and Note', () => {
            const testCase: TestCaseResult = {
                TcId: 'CTRL-BLOBLEN-010',
                Note: 'call bloblen() without arguments',
                Result: 'Fail',
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(message.includes('[CTRL-BLOBLEN-010]'));
            assert.ok(message.includes('call bloblen() without arguments'));
        });

        test('includes result status for failures', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Abort',
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(message.includes('Result: Abort'));
        });

        test('includes method name', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Fail',
                Method: 'oaUnitAssertEqual',
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(message.includes('Method: oaUnitAssertEqual'));
        });

        test('includes first stack location', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Fail',
                StackTrace: ['void test() at C:\\path\\to\\script.ctl:42'],
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(message.includes('at script.ctl:42'));
        });

        test('does not include result for passing tests', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-001',
                Result: 'Pass',
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(!message.includes('Result:'));
        });

        test('includes StdOut/StdErr for non-passing tests when present', () => {
            const testCase: TestCaseResult = {
                TcId: 'TEST-STD-001',
                Result: 'Undefined',
                Method: 'oaUnitAssertEqual',
                StdOut: 'some stdout line',
                StdErr: 'some stderr line',
            };

            const message = formatTestCaseMessage(testCase);

            assert.ok(message.includes('StdOut:'), 'Expected StdOut to be included');
            assert.ok(message.includes('StdErr:'), 'Expected StdErr to be included');
        });
    });

    suite('createTestMessagesForFailures', () => {
        test('ignores oaUnitInfo with Undefined result', () => {
            const testCases: TestCaseResult[] = [
                {
                    TcId: 'INFO-1',
                    Result: 'Undefined',
                    Method: 'oaUnitInfo',
                    Note: 'debug only',
                },
                {
                    TcId: 'FAIL-1',
                    Result: 'Fail',
                    Method: 'oaUnitAssertTrue',
                    Note: 'real failure',
                },
            ];

            const msgs = createTestMessagesForFailures(testCases);
            assert.strictEqual(msgs.length, 1);
            const msgText =
                typeof msgs[0].message === 'string' ? msgs[0].message : msgs[0].message.value;
            assert.ok(msgText.includes('FAIL-1'));
        });
    });
});
