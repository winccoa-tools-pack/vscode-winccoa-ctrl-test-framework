import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { scaffoldDefaultTestWorkspace } from '../../testWorkspace/scaffolder';

afterEach(async () => {
    // best-effort cleanup of temp dirs created by tests
});

suite('Test workspace scaffolder', () => {
    test('creates default skeleton including TfCustomized', async () => {
        const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'winccoa-tf-'));
        const root = path.join(tmpBase, 'WinCC_OA_Test');

        const result = await scaffoldDefaultTestWorkspace(root, { overwrite: false });

        // Required files
        await fs.access(path.join(root, 'testRuns.config'));
        await fs.access(path.join(root, 'TestSuites', 'suite_helloWorld', 'testSuite.config'));
        await fs.access(
            path.join(root, 'TestSuites', 'suite_helloWorld', 'testProj.myUnitTest.config'),
        );

        // Professional TfCustomized project skeleton
        await fs.access(path.join(root, 'Projects', 'TfCustomized', 'README.md'));
        await fs.access(path.join(root, 'Projects', 'TfCustomized', 'config', 'config'));
        await fs.access(path.join(root, 'Projects', 'TfCustomized', 'config', 'progs'));

        assert.strictEqual(result.rootPath, root);
        assert.ok(result.createdFiles.length >= 6, 'Expected scaffold to create multiple files');
    });
});
