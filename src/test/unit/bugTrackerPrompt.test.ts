import * as assert from 'assert';
import * as vscode from 'vscode';

import { EXTENSION_CONFIG_SECTION } from '../../const';
import { promptBugTrackerUrlTemplateOnActivation } from '../../bugTrackerPrompt';

suite('Bug tracker activation prompt', () => {
    const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);

    const promptKey = 'promptForBugTrackerUrlTemplateOnStartup';
    const templateKey = 'bugTrackerUrlTemplate';

    let originalInfo: typeof vscode.window.showInformationMessage;
    let originalInput: typeof vscode.window.showInputBox;

    async function resetSettings(): Promise<void> {
        await config.update(promptKey, true, vscode.ConfigurationTarget.Global);
        await config.update(templateKey, '', vscode.ConfigurationTarget.Global);
    }

    setup(async () => {
        originalInfo = vscode.window.showInformationMessage;
        originalInput = vscode.window.showInputBox;
        await resetSettings();
    });

    teardown(async () => {
        (vscode.window as any).showInformationMessage = originalInfo;
        (vscode.window as any).showInputBox = originalInput;
        await resetSettings();
    });

    test('Never disables future prompts', async () => {
        (vscode.window as any).showInformationMessage = async () => 'Never';

        await promptBugTrackerUrlTemplateOnActivation();

        const updated = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
        assert.strictEqual(
            updated.get<boolean>(promptKey),
            false,
            'Expected prompt setting to be disabled after choosing Never',
        );
    });

    test('Yes stores the template', async () => {
        (vscode.window as any).showInformationMessage = async () => 'Yes';
        (vscode.window as any).showInputBox = async () => 'https://jira.example.com/browse/{id}';

        await promptBugTrackerUrlTemplateOnActivation();

        const updated = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
        assert.strictEqual(
            updated.get<string>(templateKey),
            'https://jira.example.com/browse/{id}',
            'Expected template to be saved after choosing Yes',
        );
    });

    test('No does not change settings', async () => {
        (vscode.window as any).showInformationMessage = async () => 'No';

        await promptBugTrackerUrlTemplateOnActivation();

        const updated = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
        assert.strictEqual(
            updated.get<boolean>(promptKey),
            true,
            'Expected prompt setting to remain enabled after choosing No',
        );
        assert.strictEqual(
            updated.get<string>(templateKey),
            '',
            'Expected template to remain empty after choosing No',
        );
    });
});
