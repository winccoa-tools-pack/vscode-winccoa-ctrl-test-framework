import * as fs from 'fs/promises';
import * as path from 'path';

export type ScaffoldOptions = {
    /** If true, existing files will be overwritten. Default: false */
    overwrite?: boolean;
    /** WinCC OA version string, e.g. '3.21'. Used in generated config files. */
    oaVersion?: string;
    /** Absolute path to the WinCC OA installation directory. */
    oaInstallPath?: string;
};

export type ScaffoldResult = {
    rootPath: string;
    createdFiles: string[];
    skippedFiles: string[];
    createdDirs: string[];
};

const DEFAULT_TEST_RUN_ID = 'helloWorld';
const DEFAULT_SUITE_ID = 'suite_helloWorld';
const DEFAULT_SUITE_CONFIG = 'testSuite.config';
const DEFAULT_TEST_PROJECT_CONFIG_ID = 'myUnitTest';

function toPosixPath(p: string): string {
    return p.replace(/\\/g, '/');
}

async function ensureDir(dirPath: string, createdDirs: string[]): Promise<void> {
    await fs.mkdir(dirPath, { recursive: true });
    createdDirs.push(dirPath);
}

async function writeFileSmart(
    filePath: string,
    content: string,
    opts: ScaffoldOptions,
    createdFiles: string[],
    skippedFiles: string[],
): Promise<void> {
    try {
        await fs.access(filePath);
        if (!opts.overwrite) {
            skippedFiles.push(filePath);
            return;
        }
    } catch {
        // not existing
    }

    await fs.writeFile(filePath, content, { encoding: 'utf8' });
    createdFiles.push(filePath);
}

function defaultTestRunsConfig(): string {
    return JSON.stringify(
        {
            TEST_RUNS: {
                [DEFAULT_TEST_RUN_ID]: {
                    DESCRIPTION: 'My first testrun',
                    NAME: DEFAULT_TEST_RUN_ID,
                    TEST_SUITE: {
                        CONFIG: DEFAULT_SUITE_CONFIG,
                        ID: DEFAULT_SUITE_ID,
                    },
                },
            },
        },
        null,
        2,
    );
}

function defaultTestSuiteConfig(): string {
    return JSON.stringify(
        {
            NAME: 'Hello world test-suite',
            DESCRIPTION: 'Execute example from WinCC OA',
            TEST_PROJECTS: [DEFAULT_TEST_PROJECT_CONFIG_ID],
        },
        null,
        2,
    );
}

function defaultTestProjectConfig(): string {
    return JSON.stringify(
        {
            ID: 'TestProject_helloWorld',
            NAME: 'TestProject helloWorld',
            DESCRIPTION: 'My first test project.',
            PACK_SEL: 2,
            TEST_MANAGERS: [
                {
                    MANAGER_OPTIONS: 'examples/libs/classes/oaTest/OaTest.ctl -n',
                },
            ],
        },
        null,
        2,
    );
}

function tfCustomizedReadmeContent(testWorkspaceRoot: string): string {
    const rel = 'Projects/TfCustomized';
    return [
        '# TfCustomized',
        '',
        'This WinCC OA project is intended as a customized base project for the CTRL TestFramework.',
        '',
        'Created by the VS Code extension command `WinCC OA TestFramework: Create Default Workspace`.',
        '',
        `Workspace root: ${testWorkspaceRoot}`,
        '',
        `Expected location: ${rel}`,
        '',
    ].join('\n');
}

function tfCustomizedConfigContent(testWorkspaceRoot: string, opts: ScaffoldOptions): string {
    // Based on the documented example; paths are adapted to the chosen workspace root.
    const version = opts.oaVersion ?? '3.21';
    const oaPath = opts.oaInstallPath
        ? toPosixPath(opts.oaInstallPath)
        : `C:/Program Files/Siemens/WinCC_OA/${version}`;
    const rootPosix = toPosixPath(testWorkspaceRoot);
    const isWindows = process.platform === 'win32';
    const installPath = isWindows ? testWorkspaceRoot : rootPosix;

    return [
        '[general]',
        '#WinCC OA path',
        `pvss_path = "${oaPath}"`,
        '#TestFramework self',
        `proj_path = "${oaPath}/TestFramework_${version}"`,
        '#global test project',
        `proj_path = "${toPosixPath(path.join(testWorkspaceRoot, 'Projects', 'Global'))}"`,
        '#customized testFramework project',
        `proj_path = "${toPosixPath(path.join(testWorkspaceRoot, 'Projects', 'TfCustomized'))}"`,
        `proj_version = "${version}"`,
        '#default languages',
        'langs = "de_AT.utf8"',
        'langs = "en_US.utf8"',
        'lang = "en_US.utf8"',
        'pmonPort = 5999',
        '[testFramework]',
        '#path with tests',
        `installPath = "${installPath}"`,
        '',
    ].join('\n');
}

function tfCustomizedProgsContent(): string {
    // Based on the documented example; kept minimal and safe.
    return [
        'version 1',
        '',
        'auth "" ""',
        '#Manager         | Start  | SecKill | Restart# | ResetMin | Options',
        'WCCILpmon        | manual |      30 |        3 |        1 |',
        `WCCOActrl        | manual |      30 |        2 |        2 |testRunner.ctl ${DEFAULT_TEST_RUN_ID} -n`,
        'WCCOActrl        | manual |      30 |        2 |        2 |oaTestParsers/jsonToJUnit.ctl -n',
        '',
    ].join('\n');
}

export async function scaffoldDefaultTestWorkspace(
    testWorkspaceRootPath: string,
    opts: ScaffoldOptions = {},
): Promise<ScaffoldResult> {
    const createdFiles: string[] = [];
    const skippedFiles: string[] = [];
    const createdDirs: string[] = [];

    await ensureDir(testWorkspaceRootPath, createdDirs);

    // Core directories
    const testSuitesDir = path.join(testWorkspaceRootPath, 'TestSuites', DEFAULT_SUITE_ID);
    const projectsDir = path.join(testWorkspaceRootPath, 'Projects');
    const tfCustomizedDir = path.join(projectsDir, 'TfCustomized');
    const tfCustomizedConfigDir = path.join(tfCustomizedDir, 'config');
    const globalProjectDir = path.join(projectsDir, 'Global');

    await ensureDir(testSuitesDir, createdDirs);
    await ensureDir(tfCustomizedConfigDir, createdDirs);
    await ensureDir(globalProjectDir, createdDirs);

    // Files from the documented first steps
    await writeFileSmart(
        path.join(testWorkspaceRootPath, 'testRuns.config'),
        defaultTestRunsConfig() + '\n',
        opts,
        createdFiles,
        skippedFiles,
    );
    await writeFileSmart(
        path.join(testSuitesDir, DEFAULT_SUITE_CONFIG),
        defaultTestSuiteConfig() + '\n',
        opts,
        createdFiles,
        skippedFiles,
    );
    await writeFileSmart(
        path.join(testSuitesDir, `testProj.${DEFAULT_TEST_PROJECT_CONFIG_ID}.config`),
        defaultTestProjectConfig() + '\n',
        opts,
        createdFiles,
        skippedFiles,
    );

    // Professional baseline project for TF customization
    await writeFileSmart(
        path.join(tfCustomizedDir, 'README.md'),
        tfCustomizedReadmeContent(testWorkspaceRootPath),
        opts,
        createdFiles,
        skippedFiles,
    );
    await writeFileSmart(
        path.join(tfCustomizedConfigDir, 'config'),
        tfCustomizedConfigContent(testWorkspaceRootPath, opts),
        opts,
        createdFiles,
        skippedFiles,
    );
    await writeFileSmart(
        path.join(tfCustomizedConfigDir, 'progs'),
        tfCustomizedProgsContent(),
        opts,
        createdFiles,
        skippedFiles,
    );

    return {
        rootPath: testWorkspaceRootPath,
        createdFiles,
        skippedFiles,
        createdDirs,
    };
}
