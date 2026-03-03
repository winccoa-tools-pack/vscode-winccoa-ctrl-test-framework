import * as vscode from 'vscode';

import { extractLocationFromTestCase } from './testMessageFactory';
import { ParsedTestResult, TestCaseResult } from './types';
import { EXTENSION_CONFIG_SECTION } from '../const';

const DIAGNOSTIC_SOURCE = 'WinCC OA TestFramework';
const DIAGNOSTIC_COLLECTION_NAME = 'WinCC OA TestFramework';

function isInformationalTestCase(tc: TestCaseResult): boolean {
    return tc.Method === 'oaUnitInfo' && tc.Result === 'Undefined';
}

export function pickLatestResultsPerProject(results: ParsedTestResult[]): ParsedTestResult[] {
    const latestByProject = new Map<string, ParsedTestResult>();

    for (const r of results) {
        const key = `${r.suiteId}/${r.projectName}`;
        const existing = latestByProject.get(key);
        if (!existing || r.timestamp > existing.timestamp) {
            latestByProject.set(key, r);
        }
    }

    return Array.from(latestByProject.values());
}

export function pickRelevantResultsPerProject(results: ParsedTestResult[]): ParsedTestResult[] {
    // For Problems we want to surface failures that exist in the cache.
    // If we only take the newest result per project, a newer passing run can hide
    // an older failing result file (common when users keep multiple historical JSONs).
    // Strategy: pick the newest failing/crashed result per project if available,
    // otherwise pick the newest result.

    const newestAny = new Map<string, ParsedTestResult>();
    const newestFailing = new Map<string, ParsedTestResult>();
    const newestKnownBug = new Map<string, ParsedTestResult>();

    const isFailing = (r: ParsedTestResult): boolean =>
        r.status === 'failed' || r.status === 'crashed';

    const hasKnownBug = (r: ParsedTestResult): boolean => {
        // Some TestFramework versions count KnownBugs only in Statistic and/or mark test cases with Result="KnownBug".
        const statKnown = (r.result.Statistic as unknown as { KnownBugs?: number } | undefined)
            ?.KnownBugs;
        if (typeof statKnown === 'number' && statKnown > 0) {
            return true;
        }

        const tcs = r.result.TestCases ?? [];
        return tcs.some(
            (tc) =>
                !!tc.KnownBug ||
                (typeof tc.Result === 'string' && tc.Result.toLowerCase() === 'knownbug'),
        );
    };

    for (const r of results) {
        const key = `${r.suiteId}/${r.projectName}`;

        const existingAny = newestAny.get(key);
        if (!existingAny || r.timestamp > existingAny.timestamp) {
            newestAny.set(key, r);
        }

        if (isFailing(r)) {
            const existingFail = newestFailing.get(key);
            if (!existingFail || r.timestamp > existingFail.timestamp) {
                newestFailing.set(key, r);
            }
        }

        if (hasKnownBug(r)) {
            const existingKnown = newestKnownBug.get(key);
            if (!existingKnown || r.timestamp > existingKnown.timestamp) {
                newestKnownBug.set(key, r);
            }
        }
    }

    const picked: ParsedTestResult[] = [];
    for (const [key, any] of newestAny.entries()) {
        const failing = newestFailing.get(key);
        const known = newestKnownBug.get(key);

        if (failing) {
            picked.push(failing);
        }

        if (known && (!failing || known.fileUri !== failing.fileUri)) {
            picked.push(known);
        }

        if (!failing && !known) {
            picked.push(any);
        }
    }
    return picked;
}

function severityFromTestCase(tc: TestCaseResult): vscode.DiagnosticSeverity {
    const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
    const knownBugAsWarning = config.get<boolean>('knownBugAsWarning', true);

    if (knownBugAsWarning && tc.KnownBug && (tc.Result === 'Fail' || tc.Result === 'Abort')) {
        return vscode.DiagnosticSeverity.Warning;
    }

    if (tc.Result === 'Fail' || tc.Result === 'Abort') {
        return vscode.DiagnosticSeverity.Error;
    }
    if (tc.Result === 'Pass') {
        return vscode.DiagnosticSeverity.Information;
    }

    // Unknown/non-pass -> still relevant, but less strict
    return vscode.DiagnosticSeverity.Warning;
}

function buildDiagnosticMessage(tc: TestCaseResult, result: ParsedTestResult): string {
    const parts: string[] = [];

    if (tc.TcId) {
        parts.push(`[${tc.TcId}]`);
    }

    if (tc.Note) {
        parts.push(tc.Note);
    }

    if (tc.ErrMsg) {
        parts.push(tc.ErrMsg);
    }

    if (tc.CurrentValue !== undefined) {
        parts.push(`CurrentValue: ${formatValue(tc.CurrentValue)}`);
    }
    if (tc.ReferenceValue !== undefined) {
        parts.push(`ReferenceValue: ${formatValue(tc.ReferenceValue)}`);
    }

    if (tc.Method) {
        parts.push(`Method: ${tc.Method}`);
    }

    if (tc.Result && tc.Result !== 'Pass') {
        parts.push(`Result: ${tc.Result}`);
    }

    if (tc.KnownBug) {
        const ids = normalizeKnownBugIds(tc.KnownBug);
        if (ids.length > 0) {
            parts.push(`KnownBug: ${ids.join(', ')}`);
        }
    }

    // StdOut/StdErr (WinCC OA 3.21+): include a small snippet for debugging.
    // Keep this short to avoid huge diagnostics in the Problems panel.
    const normalizeStdStream = (v: TestCaseResult['StdOut'] | TestCaseResult['StdErr']): string => {
        if (v === undefined || v === null) return '';
        if (Array.isArray(v)) return v.map((x) => String(x)).join('\n');
        return String(v);
    };
    const truncate = (v: string, max: number): string => {
        const t = v.trim();
        return t.length <= max ? t : t.slice(0, max) + '…';
    };
    const stdErr = normalizeStdStream(tc.StdErr);
    const stdOut = normalizeStdStream(tc.StdOut);
    const maxStreamChars = 500;
    if (stdErr) {
        parts.push(`StdErr: ${truncate(stdErr, maxStreamChars)}`);
    }
    if (stdOut) {
        parts.push(`StdOut: ${truncate(stdOut, maxStreamChars)}`);
    }

    parts.push(`Suite/Project: ${result.suiteId}/${result.projectName}`);

    return parts.join(' - ');
}

function normalizeKnownBugIds(knownBug: string | string[]): string[] {
    if (Array.isArray(knownBug)) {
        return knownBug.map((s) => String(s).trim()).filter((s) => s.length > 0);
    }

    // Common formats observed: "ID", "ID1,ID2", "ID1 ID2"
    return String(knownBug)
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

function formatValue(v: unknown): string {
    if (typeof v === 'string') {
        return v;
    }
    if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
        return String(v);
    }
    try {
        return JSON.stringify(v);
    } catch {
        return String(v);
    }
}

function buildBugTrackerUrl(id: string): vscode.Uri | null {
    const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
    const template = config.get<string>('bugTrackerUrlTemplate', '').trim();
    if (!template) {
        return null;
    }

    const url = template.replaceAll('{id}', encodeURIComponent(id));
    try {
        return vscode.Uri.parse(url);
    } catch {
        return null;
    }
}

async function tryBuildRangeForMethod(
    uri: vscode.Uri,
    oneBasedLine: number,
    method: string | undefined,
    textCache: Map<string, string[]>,
): Promise<vscode.Range> {
    const lineIndex = Math.max(0, oneBasedLine - 1);
    const fallbackPos = new vscode.Position(lineIndex, 0);

    if (!method) {
        return new vscode.Range(fallbackPos, fallbackPos);
    }

    const key = uri.toString();
    let lines = textCache.get(key);
    if (!lines) {
        try {
            const doc = await vscode.workspace.openTextDocument(uri);
            lines = doc.getText().split(/\r?\n/);
            textCache.set(key, lines);
        } catch {
            return new vscode.Range(fallbackPos, fallbackPos);
        }
    }

    const lineText = lines[lineIndex] ?? '';
    const startChar = lineText.indexOf(method);
    if (startChar < 0) {
        return new vscode.Range(fallbackPos, fallbackPos);
    }

    const start = new vscode.Position(lineIndex, startChar);
    const end = new vscode.Position(lineIndex, startChar + method.length);
    return new vscode.Range(start, end);
}

export async function buildDiagnosticsByUri(
    results: ParsedTestResult[],
): Promise<Map<string, vscode.Diagnostic[]>> {
    const diagnosticsByUri = new Map<string, vscode.Diagnostic[]>();
    const textCache = new Map<string, string[]>();

    for (const r of results) {
        const testCases = r.result.TestCases ?? [];
        for (const tc of testCases) {
            if (tc.Result === 'Pass' || isInformationalTestCase(tc)) {
                continue;
            }

            const loc = extractLocationFromTestCase(tc);
            const targetUri = loc ? vscode.Uri.file(loc.file) : vscode.Uri.parse(r.fileUri);

            const range = loc
                ? await tryBuildRangeForMethod(targetUri, loc.line, tc.Method, textCache)
                : new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0));

            const diagnostic = new vscode.Diagnostic(
                range,
                buildDiagnosticMessage(tc, r),
                severityFromTestCase(tc),
            );
            diagnostic.source = DIAGNOSTIC_SOURCE;

            // Code is shown in Problems and can be clickable when it has a target.
            // If a KnownBug is present and a URL template is configured, link to the first bug.
            const knownBugIds = tc.KnownBug ? normalizeKnownBugIds(tc.KnownBug) : [];
            const firstBug = knownBugIds[0];
            const target = firstBug ? buildBugTrackerUrl(firstBug) : null;
            diagnostic.code =
                target && firstBug
                    ? ({ value: firstBug, target } as unknown as {
                          value: string | number;
                          target: vscode.Uri;
                      })
                    : tc.TcId;

            const key = targetUri.toString();
            const arr = diagnosticsByUri.get(key) ?? [];
            arr.push(diagnostic);
            diagnosticsByUri.set(key, arr);
        }
    }

    return diagnosticsByUri;
}

export class ResultsProblemsReporter implements vscode.Disposable {
    private readonly collection: vscode.DiagnosticCollection;
    private pendingResults: ParsedTestResult[] | null = null;
    private updateTimer: NodeJS.Timeout | null = null;

    constructor() {
        this.collection = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_COLLECTION_NAME);
    }

    scheduleUpdate(results: ParsedTestResult[]): void {
        this.pendingResults = results;

        if (this.updateTimer) {
            clearTimeout(this.updateTimer);
        }

        this.updateTimer = setTimeout(() => {
            const pending = this.pendingResults ?? [];
            this.pendingResults = null;
            this.updateTimer = null;
            void this.updateNow(pending);
        }, 350);
    }

    async updateNow(results: ParsedTestResult[]): Promise<void> {
        const latest = pickRelevantResultsPerProject(results);
        const diagnosticsByUri = await buildDiagnosticsByUri(latest);

        // Clear old state first so removed failures disappear.
        this.collection.clear();

        for (const [uriString, diagnostics] of diagnosticsByUri.entries()) {
            this.collection.set(vscode.Uri.parse(uriString), diagnostics);
        }
    }

    clear(): void {
        this.collection.clear();
    }

    dispose(): void {
        if (this.updateTimer) {
            clearTimeout(this.updateTimer);
            this.updateTimer = null;
        }
        this.pendingResults = null;
        this.collection.dispose();
    }
}
