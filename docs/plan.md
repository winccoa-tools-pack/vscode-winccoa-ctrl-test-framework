# WinCC OA CTRL Test Framework - Development Plan

## Completed Features

### #10 - Core runner: execute TestFramework

- ✅ Select WinCC OA project (`selectTestRunnerProject` command)
- ✅ Quick pick UI with runnable projects from `getRunnableProjects()`
- ✅ Status bar indicator showing selected test runner project
- ✅ Start `testRunner.ctl` via CtrlComponent with proper version and config path
- ✅ Return code handling (0 = success, else failure)
- ✅ Logs located in `selectedProj.getDir(ProjEnvProjectFileSysStruct.LOG_REL_PATH) + 'PVSS_II.log'`

### #9 - Spec: config files (partial)

- ✅ Configurable test workspace root setting (`winccoaCtrlTestFramework.testWorkspaceRoot`)
- ✅ `testRuns.config` parsing with OaJSON parser
- ✅ Caching of test run definitions

### #12 - VS Code: Test Explorer discovery + grouping

- ✅ **Flat View**: Simple list of all TEST_RUN_IDs
- ✅ **Tree View**: Hierarchical view with parent-child relationships
- ✅ **Suite Folder View**: Physical folder structure based on testSuite*.config locations
- ✅ Each test run is selectable and runnable
- ✅ Refresh when testRuns.config changes

### #11 - Results: parse TestFramework output

- ✅ TestResultParser: parses JSON from `Results/Partly/{suiteId}/{projectName}/*.json`
- ✅ TestResultWatcher: FileSystemWatcher with live updates, result caching, statistics
- ✅ Result types: TestResultFile, ParsedTestResult, TestCaseResult interfaces
- ✅ Test Explorer integration: pass/fail status shown (✓/✗)
- ✅ Activation prompt to scan existing results on startup

---

## Open Issues (GitHub)

### #13 - VS Code: run single/suite (P0) ✅

- ✅ Run from Test Explorer (all 3 views: flat, tree, suite folder)
- ✅ Run from testRuns.config context
- ✅ Run from testSuite directory (right-click)
- ✅ Run from testSuite.config file (right-click)
- ✅ Run via VS Code command palette

### #14 - CI: GitHub workflow/job (P0)

- [ ] GitHub Actions workflow for automated testing
- [ ] Build and release pipeline

### #15 - Containers: OCI base image (P1)

- [ ] Docker/OCI container support
- [ ] Base image for CI runners

### #16 - VS Code: CodeLens Run Test (P2)

- [ ] CodeLens integration for running tests from editor

### #17 - Reporting: performance (P2)

- [ ] Performance metrics and reporting
- [ ] Include per-testcase `StdOut` / `StdErr` (WinCC OA 3.21+) in report views for debugging

### #18 - Docs: usage (P1)

- [ ] Document all `settings.json` entries
- [ ] Usage guide for VS Code extension
- [ ] CI integration documentation

---

## Pending Features (GitHub Issues Created)

### Config File Editors

- [ ] **#32 - Test-framework config editor**: GUI editor for test-framework config file, start testRunner.ctl with config file instead of long JSON args
- [ ] **#33 - testSuite.config editor**: Visual editor for test suite configuration
- [ ] **#34 - testProj.config editor**: Visual editor for test project configuration

### TestFramework Options

- [ ] **#35 - CTRL_COVERAGE flag**: Add option to activate CTRL code coverage during test runs
- [ ] **#36 - Developer -startIde mode**: Launch TestFramework with IDE for debugging

### Testing

- [ ] **#37 - Unit and integration tests**: Tests for parser, watcher, controllers, VS Code extension

### AI Integration

- [ ] **#38 - Language Model Tools**: Add VS Code `lm.registerTool()` integration for GitHub Copilot / AI assistants
  - Run test suite from chat
  - Query test results (passed/failed/crashed)
  - List available TEST_RUN_IDs
  - Explain test failures using result JSON

---

## Planned Feature: VS Code command to create a default TestFramework workspace ✅

- ✅ VS Code command: `winccoaCtrlTestFramework.createDefaultWorkspace`
- ✅ Scaffolds complete workspace: `testRuns.config`, `TestSuites/suite_helloWorld/` (suite + project configs)
- ✅ Scaffolds `Projects/TfCustomized/` with `config/config`, `config/progs`, and `README.md`
- ✅ Interactive path selection (default or custom relative path, must be inside opened workspace folder)
- ✅ Post-create verification prompt: offers to start `testRunner.ctl helloWorld -n`
- ✅ Auto-prompt: when no `testRuns.config` is found during discovery, offers to create workspace (once per session)
- ✅ WinCC OA version picker: auto-selects if only one version installed, shows QuickPick if multiple, uses `getAvailableWinCCOAVersions()` / `getWinCCOAInstallationPathByVersion()`
- ✅ Scaffolded `TfCustomized` config uses selected WinCC OA version and install path (falls back to 3.21)
- ✅ Updates `winccoaCtrlTestFramework.testWorkspaceRoot` setting after creation
- ✅ Unit tests for scaffolder and command registration (including version parameterization)

**Implementation files:**

- `src/testWorkspace/scaffolder.ts` — file-system scaffolding logic
- `src/extension.ts` — command handler, interactive prompts, auto-prompt on missing config
- `src/test/unit/workspaceScaffolder.test.ts` — scaffolder unit tests

**Manual reference procedure (from TestFramework "First steps")**

<details>
<summary>Expand for step-by-step manual setup</summary>

1. Create a standard runnable WinCC OA project
   - Add the `TestFramework_<Version>` project as a sub project.
   - Recommendation: store this project in the TestFramework workspace under `Projects/TfCustomized`.

2. Define a Test Workspace
   - Create a new default Test-Workspace directory:
     - Windows: `C:\\WinCC_OA_Test`
     - Linux: `/opt/WinCC_OA_Test/`

3. Open the project console and add a TestFramework CTRL manager
   - Open the project console **without starting the project**.
   - Add a new CTRL manager with start parameter: `testRunner.ctl -n`.
   - Start `testRunner.ctl` once to create the basic folder structure in the TestFramework workspace.
   - Configure that CTRL manager to start **manually** (otherwise tests can run in a loop).

4. Define a TestFramework base configuration file
   - Create `testRuns.config` in the base folder of the TestFramework workspace:
     - Windows: `C:\\WinCC_OA_Test\\testRuns.config`
     - Linux: `/opt/WinCC_OA_Test/testRuns.config`

```json
{
  "TEST_RUNS":{
    "helloWorld":{
      "DESCRIPTION":"My first testrun",
      "NAME":"helloWorld",
      "TEST_SUITE":{
        "CONFIG":"testSuite.config",
        "ID":"suite_helloWorld"
      }
    }
  }
}
```

5. Create a test suite
   - Create a suite folder under `TestSuites/` with the same name as the suite ID.
     - Windows: `C:\\WinCC_OA_Test\\TestSuites\\suite_helloWorld`
     - Linux: `/opt/WinCC_OA_Test/TestSuites/suite_helloWorld/`
   - Create the suite config file:
     - Windows: `C:\\WinCC_OA_Test\\TestSuites\\suite_helloWorld\\testSuite.config`
     - Linux: `/opt/WinCC_OA_Test/TestSuites/suite_helloWorld/testSuite.config`

```json
{
    "NAME": "Hello world test-suite",
    "DESCRIPTION": "Execute example from WinCC OA",
    "TEST_PROJECTS": [
        "myUnitTest"
    ]
}
```

6. Define a test project
   - Create the test project configuration:
     - Windows: `C:\\WinCC_OA_Test\\TestSuites\\suite_helloWorld\\testProj.myUnitTest.config`
     - Linux: `/opt/WinCC_OA_Test/TestSuites/suite_helloWorld/testProj.myUnitTest.config`

```json
{
  "ID":"TestProject_helloWorld",
  "NAME":"TestProject helloWorld",
  "DESCRIPTION":"My first test project.",
  "TEST_MANAGERS":[
    {
      "MANAGER_OPTIONS":"examples/libs/classes/oaTest/OaTest.ctl -n"
    }
  ]
}
```

7. Run the tests
   - Trigger the test run by starting the CTRL manager with `testRunner.ctl` and the testRunId:

```shell
testRunner.ctl helloWorld -n
```

</details>

## Priority Order (Next Steps)

1. ~~Create issues for pending features above~~ ✅ Done
2. Close/update #9, #10, #11, #12, #13 with implementation status
3. ~~Continue with #13 (run single/suite)~~ ✅ Done
4. Add config editors (#32, #33, #34) for better UX
5. Implement CTRL_COVERAGE (#35) and -startIde (#36) options
6. Documentation (#18)
7. Testing (#37)
8. AI Integration / Language Model Tools (#38)
9. CI/CD (#14)
