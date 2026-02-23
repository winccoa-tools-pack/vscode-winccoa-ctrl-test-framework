import * as assert from 'assert';
import * as vscode from 'vscode';

import {
    CTRLTF_TEST_CONTROLLER_ID,
    CTRLTF_TEST_CONTROLLER_LABEL,
    registerCtrlTfTestController,
} from '../../ctrlTfTestController';

suite('CtrlTfTestController Unit Tests', () => {
    test('Creates VS Code TestController with expected id/label', () => {
        const fakeContext = {
            subscriptions: [] as vscode.Disposable[],
        } as unknown as vscode.ExtensionContext;

        try {
            const controller = registerCtrlTfTestController(fakeContext);
            assert.strictEqual(controller.id, CTRLTF_TEST_CONTROLLER_ID);
            assert.strictEqual(controller.label, CTRLTF_TEST_CONTROLLER_LABEL);
            assert.ok(controller.items);
        } finally {
            // Ensure we don't leak a TestController between tests/activations.
            for (const d of fakeContext.subscriptions) {
                try {
                    d.dispose();
                } catch {
                    // ignore
                }
            }
        }
    });
});
