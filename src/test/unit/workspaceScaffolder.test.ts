import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { scaffoldDefaultTestWorkspace } from '../../testWorkspace/scaffolder';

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

    test('uses provided oaVersion and oaInstallPath in generated config', async () => {
        const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'winccoa-tf-ver-'));
        const root = path.join(tmpBase, 'WinCC_OA_Test');

        await scaffoldDefaultTestWorkspace(root, {
            overwrite: false,
            oaVersion: '3.20',
            oaInstallPath: 'C:\\Siemens\\Automation\\WinCC_OA\\3.20',
        });

        const configContent = await fs.readFile(
            path.join(root, 'Projects', 'TfCustomized', 'config', 'config'),
            'utf8',
        );

        assert.ok(
            configContent.includes('3.20'),
            'Expected config to contain the provided version 3.20',
        );
        assert.ok(
            configContent.includes('C:/Siemens/Automation/WinCC_OA/3.20'),
            'Expected config to contain the provided install path (posix form)',
        );
        assert.ok(
            configContent.includes('TestFramework_3.20'),
            'Expected config to reference TestFramework_3.20',
        );
        assert.ok(
            !configContent.includes('3.21'),
            'Config should not contain the old hardcoded 3.21',
        );
    });

    test('falls back to 3.21 when no oaVersion provided', async () => {
        const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'winccoa-tf-def-'));
        const root = path.join(tmpBase, 'WinCC_OA_Test');

        await scaffoldDefaultTestWorkspace(root, {});

        const configContent = await fs.readFile(
            path.join(root, 'Projects', 'TfCustomized', 'config', 'config'),
            'utf8',
        );

        assert.ok(configContent.includes('3.21'), 'Expected config to fall back to version 3.21');
    });
});
