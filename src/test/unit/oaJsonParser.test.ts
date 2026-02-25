import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import {
    parseOaJson,
    OaExpression,
    OaJsonParseError,
    OaJsonValue,
} from '../../testframework/oaJson';

function fixturePath(...parts: string[]): string {
    return path.join(__dirname, '..', 'fixtures', ...parts);
}

suite('OA JSON parser', () => {
    test('Parses testRuns.config (hash comments only)', () => {
        const p = fixturePath('exampleSruct', 'testRuns.config');
        const text = fs.readFileSync(p, 'utf8');
        const parsed = parseOaJson(text) as any;

        assert.strictEqual(parsed.FILE_VERSION, '1.0');
        assert.ok(parsed.TEST_RUNS);
        assert.ok(parsed.TEST_RUNS.AT_MANDATORY_PR);
        assert.strictEqual(
            parsed.TEST_RUNS.AT_TEMPLATE_SINGLE.TEST_SUITE.CONFIG,
            'testSuite.config',
        );
    });

    test('Parses testSuite.config (hash comments + regular JSON)', () => {
        const p = fixturePath('exampleSruct', 'TestSuites', 'suite_Template', 'testSuite.config');
        const text = fs.readFileSync(p, 'utf8');
        const parsed = parseOaJson(text) as any;

        assert.strictEqual(parsed.FILE_VERSION, '1.0');
        assert.deepStrictEqual(parsed.TEST_PROJECTS, ['project']);
    });

    test('Parses unquoted %...% ctrl expressions into OaExpression', () => {
        const p = fixturePath(
            'exampleSruct',
            'TestSuites',
            'suite_Template',
            'testProj.project.config',
        );
        const text = fs.readFileSync(p, 'utf8');
        const parsed = parseOaJson(text) as any;

        const enable = parsed.LOG_ANALYZER.enable as OaExpression;
        assert.strictEqual(enable.kind, 'oa-expr');
        assert.ok(enable.source.includes('VERSION_NUMRIC'));

        const healthy = parsed.LOG_ANALYZER.afterTestManager.healthy as OaExpression;
        assert.strictEqual(healthy.kind, 'oa-expr');
        assert.ok(healthy.source.startsWith('la_getExpectedHealthy'));

        const envEnable = parsed.TEST_MANAGERS[1].ENABLE as OaExpression;
        assert.strictEqual(envEnable.kind, 'oa-expr');
        assert.ok(envEnable.source.includes('getenv'));
    });
});

suite('OA JSON parser - inline tests', () => {
    suite('Basic JSON parsing', () => {
        test('Parses empty object', () => {
            const result = parseOaJson('{}');
            assert.deepStrictEqual(result, {});
        });

        test('Parses empty array', () => {
            const result = parseOaJson('[]');
            assert.deepStrictEqual(result, []);
        });

        test('Parses null', () => {
            const result = parseOaJson('null');
            assert.strictEqual(result, null);
        });

        test('Parses boolean true', () => {
            const result = parseOaJson('true');
            assert.strictEqual(result, true);
        });

        test('Parses boolean false', () => {
            const result = parseOaJson('false');
            assert.strictEqual(result, false);
        });

        test('Parses number', () => {
            const result = parseOaJson('42');
            assert.strictEqual(result, 42);
        });

        test('Parses negative number', () => {
            const result = parseOaJson('-3.14');
            assert.strictEqual(result, -3.14);
        });

        test('Parses string', () => {
            const result = parseOaJson('"hello world"');
            assert.strictEqual(result, 'hello world');
        });

        test('Parses simple object', () => {
            const result = parseOaJson('{"key": "value", "num": 123}') as Record<
                string,
                OaJsonValue
            >;
            assert.strictEqual(result['key'], 'value');
            assert.strictEqual(result['num'], 123);
        });

        test('Parses nested object', () => {
            const result = parseOaJson('{"outer": {"inner": "value"}}') as Record<
                string,
                OaJsonValue
            >;
            const outer = result['outer'] as Record<string, OaJsonValue>;
            assert.strictEqual(outer['inner'], 'value');
        });

        test('Parses array with mixed types', () => {
            const result = parseOaJson('[1, "two", true, null]') as OaJsonValue[];
            assert.strictEqual(result[0], 1);
            assert.strictEqual(result[1], 'two');
            assert.strictEqual(result[2], true);
            assert.strictEqual(result[3], null);
        });
    });

    suite('Hash comment handling', () => {
        test('Strips hash comment lines', () => {
            const input = `{
# This is a comment
"key": "value"
# Another comment
}`;
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Strips multiple consecutive hash comments', () => {
            const input = `{
# Comment 1
# Comment 2
# Comment 3
"key": "value"
}`;
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Handles hash in string values (not stripped)', () => {
            const input = '{"key": "value with # hash"}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value with # hash');
        });
    });

    suite('Trailing comma handling (multiline only)', () => {
        test('Handles trailing comma in object (multiline)', () => {
            // Parser only handles trailing commas when they're on separate lines
            const input = `{
    "key": "value",
}`;
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Handles trailing comma in array (multiline)', () => {
            const input = `[
    1,
    2,
    3,
]`;
            const result = parseOaJson(input) as OaJsonValue[];
            assert.deepStrictEqual(result, [1, 2, 3]);
        });

        test('Handles trailing commas in nested structure (multiline)', () => {
            const input = `{
    "arr": [
        1,
        2,
    ],
    "obj": {
        "a": 1,
    },
}`;
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.deepStrictEqual(result['arr'], [1, 2]);
            const obj = result['obj'] as Record<string, OaJsonValue>;
            assert.strictEqual(obj['a'], 1);
        });
    });

    suite('OA Expression parsing', () => {
        test('Parses %...% expression outside string', () => {
            const input = '{"expr": %someFunction()%}';
            const result = parseOaJson(input, { parseExpressions: true }) as Record<
                string,
                OaJsonValue
            >;
            const expr = result['expr'] as OaExpression;
            assert.strictEqual(expr.kind, 'oa-expr');
            assert.strictEqual(expr.source, 'someFunction()');
        });

        test('Does not parse %...% inside string', () => {
            const input = '{"str": "contains %percent% signs"}';
            const result = parseOaJson(input, { parseExpressions: true }) as Record<
                string,
                OaJsonValue
            >;
            assert.strictEqual(result['str'], 'contains %percent% signs');
        });

        test('Parses multiple expressions', () => {
            const input = '{"a": %expr1()%, "b": %expr2()%}';
            const result = parseOaJson(input, { parseExpressions: true }) as Record<
                string,
                OaJsonValue
            >;
            const a = result['a'] as OaExpression;
            const b = result['b'] as OaExpression;
            assert.strictEqual(a.kind, 'oa-expr');
            assert.strictEqual(a.source, 'expr1()');
            assert.strictEqual(b.kind, 'oa-expr');
            assert.strictEqual(b.source, 'expr2()');
        });

        test('Parses complex expression with function calls', () => {
            const input = '{"enable": %getenv("MY_VAR") == "true"%}';
            const result = parseOaJson(input, { parseExpressions: true }) as Record<
                string,
                OaJsonValue
            >;
            const enable = result['enable'] as OaExpression;
            assert.strictEqual(enable.kind, 'oa-expr');
            assert.ok(enable.source.includes('getenv'));
        });
    });

    suite('Error handling', () => {
        test('Throws OaJsonParseError for invalid JSON', () => {
            assert.throws(
                () => parseOaJson('{invalid}'),
                (err) => err instanceof OaJsonParseError,
            );
        });

        test('Throws for unclosed brace', () => {
            assert.throws(
                () => parseOaJson('{"key": "value"'),
                (err) => err instanceof OaJsonParseError,
            );
        });

        test('Throws for unclosed string', () => {
            assert.throws(
                () => parseOaJson('{"key": "value'),
                (err) => err instanceof OaJsonParseError,
            );
        });
    });

    suite('Missing comma heuristic', () => {
        test('Fixes missing comma after object value', () => {
            // Parser adds missing comma when line ends with } or ] and next line starts with "
            const input = `{
    "nested": {}
    "key2": "value2"
}`;
            const result = parseOaJson(input, { fixMissingCommas: true }) as Record<
                string,
                OaJsonValue
            >;
            assert.deepStrictEqual(result['nested'], {});
            assert.strictEqual(result['key2'], 'value2');
        });

        test('Fixes missing comma after array value', () => {
            const input = `{
    "arr": [1, 2]
    "key2": "value2"
}`;
            const result = parseOaJson(input, { fixMissingCommas: true }) as Record<
                string,
                OaJsonValue
            >;
            assert.deepStrictEqual(result['arr'], [1, 2]);
            assert.strictEqual(result['key2'], 'value2');
        });
    });

    suite('Edge cases', () => {
        test('Handles Windows line endings (CRLF)', () => {
            const input = '{\r\n"key": "value"\r\n}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Handles Mac classic line endings (CR)', () => {
            const input = '{\r"key": "value"\r}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Handles escaped quotes in strings', () => {
            const input = '{"key": "value with \\"quotes\\""}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value with "quotes"');
        });

        test('Handles escaped backslashes', () => {
            const input = '{"path": "C:\\\\Users\\\\test"}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['path'], 'C:\\Users\\test');
        });

        test('Handles Unicode characters', () => {
            const input = '{"emoji": "🎉", "german": "Größe"}';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['emoji'], '🎉');
            assert.strictEqual(result['german'], 'Größe');
        });

        test('Handles whitespace-only input around valid JSON', () => {
            const input = '   \n\t{"key": "value"}\n   ';
            const result = parseOaJson(input) as Record<string, OaJsonValue>;
            assert.strictEqual(result['key'], 'value');
        });

        test('Handles deeply nested structure', () => {
            const input = '{"a": {"b": {"c": {"d": {"e": 5}}}}}';
            const result = parseOaJson(input) as any;
            assert.strictEqual(result.a.b.c.d.e, 5);
        });
    });
});
