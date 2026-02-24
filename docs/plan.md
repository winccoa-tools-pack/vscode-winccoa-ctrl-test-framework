plan

---

done:

the next think is to select WinCC OA project which will be used to start the TestfFramework (the testRunner.ctl) On the first we can provide easy selector which will query all runnable wincc oa projects. In normal case it is Project called TfCustomized (fallback) or similar QgTfCustiomized ... . Se lets us implement selectTestRunnerProject. 

to make it simple now I will propose to use  vscode.window.showQuickPick. Fill it with all runnable projects `const runnable: ProjEnvProject[] = await getRunnableProjects();` from import('@winccoa-tools-pack/npm-winccoa-core');
The picker need to contains the WinCC OA version `runnable.getVersion()` in the tooltip (description). The selected project must be shown in the bottom bar.

---
done:

to start testRunner.ctl with selected project
That means you need to start the CtrlCompoment from src\types\components\implementations\CtrlComponent.ts from import('@winccoa-tools-pack/npm-winccoa-core');

```
const testRunner : CtrlComponent
testRunner.setVersion(selectedProj.getVersion())
testRunner.start(['testRunner.ctl', selectedTestRunID, '-n', '-config', selectedProj.getConfigPath()])
```

In return code must be 0. Everythik else is failure. The logs are located in  selectedProj.getDir(ProjEnvProjectFileSysStruct.LOG_REL_PATH) + 'PVSS_II.log'


---

done:

provide a function to get the root test-workspace-path
the testRuns.config is located always in root path,. So you need to find out, where the file is located (we did it just now) and 'rember' the path.


---

done: 
provide Test sidebars

User may choise / use one of this options.

1. with flatt TEST_RUNS 
 + Simple list of all TEST_RUN_IDs
 + no testSuite config file will be shown
 + each must be slectable and runnable
 + provide test results
 + refresh (recreate) this view, when testRuns.config has been changed

2. Tree TEST_RUNS view
 + Hierarchical view showing parent-child relationships
 + buid it up as tree.
 + the test runs with childer shall provide only 'link' to the child
 + the user may select every one, also parent test runs (the test framework can handle it)
 + no testSuite config file will be shown

3. testSuites view
 +  Physical folder structure based on testSuite*.config locations
 + bulit is as tree
 + one suite may contains subsuites.


---


done:

RichardJanisch.use winccoa-vscode-tests to show the test results

I hope we can use `export class JsonResultParser {`

the results are located in root-test-workspace/

Implemented:
 + TestResultParser: parses JSON result files from Results/Partly/{suiteId}/{projectName}/*.json
 + TestResultWatcher: FileSystemWatcher with live updates, result caching, statistics
 + Result types: TestResultFile, ParsedTestResult, TestCaseResult interfaces
 + Test Explorer integration: pass/fail status shown in item descriptions (✓/✗)
 + Activation prompt to scan existing results on startup


---


provide editor for test-framework config file and star the testRunner.ctl with the config instead of long json arg

---

add flag to activate CTRL_COVERAGE

---

provide developer -startIde mode

---

make test-suite config file editor

---

make test-proj config file editor

---

docs

all settings.json entries

---

tests