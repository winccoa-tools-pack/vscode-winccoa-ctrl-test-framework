import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension command contributions', () => {
    test('registers scan results command', async () => {
        const ext = vscode.extensions.getExtension(
            'winccoa-tools-pack.vscode-winccoa-ctrl-test-framework',
        );
        assert.ok(ext, 'Extension should be discoverable by VS Code test host');

        await ext.activate();

        const commands = await vscode.commands.getCommands(true);
        assert.ok(
            commands.includes('winccoa.ctrlTestFramework.scanResults'),
            'Expected scanResults command to be registered',
        );
    });

    test('registers create default workspace command', async () => {
        const ext = vscode.extensions.getExtension(
            'winccoa-tools-pack.vscode-winccoa-ctrl-test-framework',
        );
        assert.ok(ext, 'Extension should be discoverable by VS Code test host');

        await ext.activate();

        const commands = await vscode.commands.getCommands(true);
        assert.ok(
            commands.includes('winccoa.ctrlTestFramework.createDefaultWorkspace'),
            'Expected createDefaultWorkspace command to be registered',
        );
    });
});
