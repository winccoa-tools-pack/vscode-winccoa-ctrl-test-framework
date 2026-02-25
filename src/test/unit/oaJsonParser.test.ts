import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { parseOaJson, OaExpression } from '../../testframework/oaJson';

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
