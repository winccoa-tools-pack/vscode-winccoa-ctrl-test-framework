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
