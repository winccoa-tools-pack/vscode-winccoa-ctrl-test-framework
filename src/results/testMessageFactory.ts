import * as vscode from 'vscode';
import { TestCaseResult } from './types';

function isInformationalTestCase(testCase: TestCaseResult): boolean {
    // oaUnitInfo is used for logging/debug and is not a real assertion.
    // Some TestFramework versions serialize this as Result="Undefined".
    return testCase.Method === 'oaUnitInfo' && testCase.Result === 'Undefined';
}

function normalizeStdStream(value: TestCaseResult['StdOut'] | TestCaseResult['StdErr']): string {
    if (value === undefined || value === null) {
        return '';
    }
    if (Array.isArray(value)) {
        return value.map((v) => String(v)).join('\n');
    }
    return String(value);
}

function truncateForInlineMessage(value: string, maxChars: number): string {
    const v = value.trim();
    if (v.length <= maxChars) {
        return v;
    }
    return v.slice(0, maxChars) + '…';
}

/**
 * Parsed source location from CTRL stack trace.
 */
export interface SourceLocation {
    /** Absolute file path */
    file: string;
    /** 1-based line number */
    line: number;
    /** Function signature */
    functionName?: string;
}

/**
 * Parse a single stack trace entry from WinCC OA CTRL output.
 * Format: "void startTest(const string &TC_ID) at C:\path\script.ctl:55"
 */
export function parseStackTraceEntry(entry: string): SourceLocation | null {
    // Match: "function_signature at file_path:line_number"
    const match = entry.match(/^(.+?)\s+at\s+(.+):(\d+)$/);
    if (!match) {
        return null;
    }

    return {
        functionName: match[1].trim(),
        file: match[2].trim(),
        line: parseInt(match[3], 10),
    };
}

/**
 * Extract the first valid source location from a test case's stack trace.
 * Returns the first stack frame (most immediate location of failure).
 */
export function extractLocationFromTestCase(testCase: TestCaseResult): SourceLocation | null {
    if (!testCase.StackTrace || testCase.StackTrace.length === 0) {
        return null;
    }

    // Try each stack trace entry until we find a valid one
    for (const entry of testCase.StackTrace) {
        const loc = parseStackTraceEntry(entry);
        if (loc) {
            return loc;
        }
    }

    return null;
}

/**
 * Create a VS Code Location from a SourceLocation.
 */
export function createVscodeLocation(loc: SourceLocation): vscode.Location {
    const uri = vscode.Uri.file(loc.file);
    // VS Code lines are 0-based, CTRL lines are 1-based
    const position = new vscode.Position(Math.max(0, loc.line - 1), 0);
    return new vscode.Location(uri, position);
}

/**
 * Format a test case result as a detailed error message.
 */
export function formatTestCaseMessage(testCase: TestCaseResult): string {
    const parts: string[] = [];

    // Test case ID and note
    if (testCase.TcId) {
        parts.push(`[${testCase.TcId}]`);
    }
    if (testCase.Note) {
        parts.push(testCase.Note);
    }

    // Result
    if (testCase.Result && testCase.Result !== 'Pass') {
        parts.push(`Result: ${testCase.Result}`);
    }

    // Method used
    if (testCase.Method) {
        parts.push(`Method: ${testCase.Method}`);
    }

    // Stack trace (first line only for summary)
    if (testCase.StackTrace && testCase.StackTrace.length > 0) {
        const firstLoc = parseStackTraceEntry(testCase.StackTrace[0]);
        if (firstLoc) {
            const fileName = firstLoc.file.split(/[/\\]/).pop() || firstLoc.file;
            parts.push(`at ${fileName}:${firstLoc.line}`);
        }
    }

    // StdOut/StdErr (WinCC OA 3.21+): helpful when Result is Undefined or when a test aborts.
    if (testCase.Result !== 'Pass' && !isInformationalTestCase(testCase)) {
        const stdErr = normalizeStdStream(testCase.StdErr);
        const stdOut = normalizeStdStream(testCase.StdOut);
        const max = 200;
        if (stdErr) {
            parts.push(`StdErr: ${truncateForInlineMessage(stdErr, max)}`);
        }
        if (stdOut) {
            parts.push(`StdOut: ${truncateForInlineMessage(stdOut, max)}`);
        }
    }

    return parts.join(' - ');
}

/**
 * Create a VS Code TestMessage from a failed test case with navigation support.
 */
export function createTestMessage(testCase: TestCaseResult): vscode.TestMessage {
    const message = formatTestCaseMessage(testCase);
    const testMessage = new vscode.TestMessage(message);

    // Add location for click-to-navigate
    const loc = extractLocationFromTestCase(testCase);
    if (loc) {
        testMessage.location = createVscodeLocation(loc);
    }

    // Add expected/actual for diff view (if assertion values are present)
    if (testCase.CurrentValue !== undefined && testCase.ReferenceValue !== undefined) {
        testMessage.actualOutput = String(testCase.CurrentValue);
        testMessage.expectedOutput = String(testCase.ReferenceValue);
    }

    return testMessage;
}

/**
 * Create an array of TestMessages for all failed test cases in a result.
 */
export function createTestMessagesForFailures(testCases: TestCaseResult[]): vscode.TestMessage[] {
    const messages: vscode.TestMessage[] = [];

    for (const tc of testCases) {
        if (tc.Result !== 'Pass' && !isInformationalTestCase(tc)) {
            messages.push(createTestMessage(tc));
        }
    }

    return messages;
}

/**
 * Create a summary TestMessage for a test run with multiple failures.
 */
export function createSummaryMessage(
    passed: number,
    failed: number,
    total: number,
): vscode.TestMessage {
    const message = `${failed} of ${total} tests failed (${passed} passed)`;
    return new vscode.TestMessage(message);
}
