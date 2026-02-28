import * as vscode from 'vscode';

import { EXTENSION_CONFIG_SECTION } from './const';

const BUG_TRACKER_URL_TEMPLATE_KEY = 'bugTrackerUrlTemplate';
const PROMPT_ON_STARTUP_KEY = 'promptForBugTrackerUrlTemplateOnStartup';

function isValidTemplate(value: string): boolean {
    const v = value.trim();
    return v.length > 0 && v.includes('{id}');
}

export async function promptBugTrackerUrlTemplateOnActivation(): Promise<void> {
    const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
    const promptEnabled = config.get<boolean>(PROMPT_ON_STARTUP_KEY, true);
    if (!promptEnabled) {
        return;
    }

    const existingTemplate = config.get<string>(BUG_TRACKER_URL_TEMPLATE_KEY, '').trim();
    if (existingTemplate) {
        return;
    }

    const yes = 'Yes';
    const no = 'No';
    const never = 'Never';

    const choice = await vscode.window.showInformationMessage(
        'WinCC OA TestFramework: Set a bug tracker URL template for KnownBug links?',
        yes,
        no,
        never,
    );

    if (choice === never) {
        await config.update(PROMPT_ON_STARTUP_KEY, false, vscode.ConfigurationTarget.Workspace);
        return;
    }

    if (choice !== yes) {
        return;
    }

    const template = await vscode.window.showInputBox({
        title: 'Bug tracker URL template',
        prompt: "Enter a URL template containing '{id}' (e.g. https://jira.example.com/browse/{id})",
        placeHolder: 'https://jira.example.com/browse/{id}',
        ignoreFocusOut: true,
        validateInput: (value) => {
            const v = value.trim();
            if (!v) {
                return 'Template cannot be empty';
            }
            if (!v.includes('{id}')) {
                return "Template must contain the '{id}' placeholder";
            }
            return null;
        },
    });

    if (!template) {
        return;
    }

    const trimmed = template.trim();
    if (!isValidTemplate(trimmed)) {
        void vscode.window.showWarningMessage(
            "Bug tracker URL template was not saved. It must include the '{id}' placeholder.",
        );
        return;
    }

    await config.update(
        BUG_TRACKER_URL_TEMPLATE_KEY,
        trimmed,
        vscode.ConfigurationTarget.Workspace,
    );
}
