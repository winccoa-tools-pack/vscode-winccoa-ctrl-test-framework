export type OaJsonPrimitive = null | boolean | number | string;

export interface OaExpression {
    kind: 'oa-expr';
    source: string;
}

export type OaJsonValue =
    | OaJsonPrimitive
    | OaExpression
    | { [key: string]: OaJsonValue }
    | OaJsonValue[];

export interface ParseOaJsonOptions {
    /**
     * Some WinCC OA config examples omit a comma between properties.
     * We apply a small heuristic to insert missing commas in common cases.
     */
    fixMissingCommas?: boolean;

    /** If true, `%...%` outside strings is parsed into `OaExpression` nodes. */
    parseExpressions?: boolean;
}

export class OaJsonParseError extends Error {
    public readonly name = 'OaJsonParseError';
    public constructor(message: string) {
        super(message);
    }
}

interface MaskResult {
    maskedText: string;
    expressions: string[];
}

const EXPR_PREFIX = '__OA_EXPR_';
const EXPR_SUFFIX = '__';

function stripHashCommentLines(text: string): string {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const kept: string[] = [];
    for (const line of lines) {
        const trimmedStart = line.trimStart();
        if (trimmedStart.startsWith('#')) {
            continue;
        }
        kept.push(line);
    }
    return kept.join('\n');
}

function maskPercentExpressionsOutsideStrings(text: string): MaskResult {
    const expressions: string[] = [];

    let result = '';
    let inString = false;
    let escaped = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (inString) {
            result += ch;
            if (escaped) {
                escaped = false;
                continue;
            }
            if (ch === '\\') {
                escaped = true;
                continue;
            }
            if (ch === '"') {
                inString = false;
            }
            continue;
        }

        // not in string
        if (ch === '"') {
            inString = true;
            result += ch;
            continue;
        }

        if (ch === '%') {
            const end = text.indexOf('%', i + 1);
            if (end === -1) {
                // no closing '%': keep it as-is
                result += ch;
                continue;
            }

            const source = text.slice(i + 1, end);
            const index = expressions.length;
            expressions.push(source);
            result += `"${EXPR_PREFIX}${index}${EXPR_SUFFIX}"`;
            i = end;
            continue;
        }

        result += ch;
    }

    return { maskedText: result, expressions };
}

function fixCommonMissingCommas(text: string): string {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

    const nextNonEmptyIndex = (from: number): number => {
        for (let j = from; j < lines.length; j++) {
            if (lines[j].trim().length > 0) {
                return j;
            }
        }
        return -1;
    };

    for (let i = 0; i < lines.length; i++) {
        const cur = lines[i];
        const curTrim = cur.trimEnd();
        const curTrimmed = curTrim.trim();

        if (curTrimmed.length === 0) {
            continue;
        }

        // If line ends with } or ] and next non-empty line starts with a JSON key ("...")
        // and we don't already have a trailing comma, insert it.
        const endsWithClose = curTrimmed.endsWith('}') || curTrimmed.endsWith(']');
        const alreadyComma = curTrimmed.endsWith(',');

        if (!endsWithClose || alreadyComma) {
            continue;
        }

        const j = nextNonEmptyIndex(i + 1);
        if (j === -1) {
            continue;
        }

        const nextTrim = lines[j].trimStart();
        if (nextTrim.startsWith('"')) {
            lines[i] = curTrim + ',';
        }
    }

    return lines.join('\n');
}

function removeTrailingCommasBeforeClosing(text: string): string {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

    const nextNonEmptyLine = (from: number): string | undefined => {
        for (let j = from; j < lines.length; j++) {
            const t = lines[j].trim();
            if (t.length > 0) {
                return t;
            }
        }
        return undefined;
    };

    for (let i = 0; i < lines.length; i++) {
        const cur = lines[i];
        const curTrimEnd = cur.trimEnd();
        if (!curTrimEnd.endsWith(',')) {
            continue;
        }

        const next = nextNonEmptyLine(i + 1);
        if (!next) {
            continue;
        }

        if (next.startsWith('}') || next.startsWith(']')) {
            lines[i] = curTrimEnd.slice(0, -1);
        }
    }

    return lines.join('\n');
}

function unmaskExpressions(value: unknown, expressions: string[]): OaJsonValue {
    if (value === null) {
        return null;
    }

    if (typeof value === 'string') {
        if (value.startsWith(EXPR_PREFIX) && value.endsWith(EXPR_SUFFIX)) {
            const indexStr = value.slice(EXPR_PREFIX.length, value.length - EXPR_SUFFIX.length);
            const index = Number.parseInt(indexStr, 10);
            if (!Number.isNaN(index) && index >= 0 && index < expressions.length) {
                return { kind: 'oa-expr', source: expressions[index] };
            }
        }
        return value;
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }

    if (Array.isArray(value)) {
        return value.map((v) => unmaskExpressions(v, expressions));
    }

    if (typeof value === 'object') {
        const result: { [key: string]: OaJsonValue } = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            result[k] = unmaskExpressions(v, expressions);
        }
        return result;
    }

    // Should never happen with JSON.parse output
    return String(value);
}

export function parseOaJson(text: string, options: ParseOaJsonOptions = {}): OaJsonValue {
    const fixMissingCommas = options.fixMissingCommas ?? true;
    const parseExpressions = options.parseExpressions ?? true;

    let normalized = stripHashCommentLines(text);

    let expressions: string[] = [];
    if (parseExpressions) {
        const masked = maskPercentExpressionsOutsideStrings(normalized);
        normalized = masked.maskedText;
        expressions = masked.expressions;
    }

    if (fixMissingCommas) {
        normalized = fixCommonMissingCommas(normalized);
    }

    // Be forgiving with trailing commas (some examples are hand-edited)
    normalized = removeTrailingCommasBeforeClosing(normalized);

    try {
        const parsed = JSON.parse(normalized) as unknown;
        return parseExpressions ? unmaskExpressions(parsed, expressions) : (parsed as OaJsonValue);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new OaJsonParseError(`Failed to parse OA JSON. ${message}`);
    }
}
