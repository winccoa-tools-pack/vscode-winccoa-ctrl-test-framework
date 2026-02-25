# AI Coding Assistant Instructions

This file provides instructions for AI coding assistants (GitHub Copilot, Claude, Cursor, etc.) working on this repository.

## Project Overview

This is a VS Code extension for running **WinCC OA CTRL TestFramework** tests. It integrates with the VS Code Test Explorer API and provides multiple views for test discovery and execution.

## Key Technologies

- **TypeScript** - Primary language
- **VS Code Extension API** - Test Controller, TestItem, FileSystemWatcher
- **@winccoa-tools-pack/npm-winccoa-core** - WinCC OA project discovery and CTRL execution
- **Webpack** - Bundling
- **Mocha** - Testing framework

## Repository Structure

```
src/
├── extension.ts           # Main entry point, command registrations
├── testControllers/       # Test Explorer controllers (flat, tree, suite folder)
├── results/               # Test result parsing and watching
├── testframework/         # OaJSON parser for config files
└── test/                  # Unit and integration tests
docs/
├── plan.md                # Development plan and issue tracking
└── automation/            # CI/CD and GitFlow documentation
```

## Contribution Guidelines

### 1. Feature Completion First

- **Complete one feature before starting another** - Do not leave partial implementations
- Verify the feature works end-to-end before moving on
- Mark todos as completed immediately after finishing each task

### 2. Documentation Requirements

- Document new features, APIs, and commands as you implement them
- Update `README.md` when adding commands or settings
- Update `docs/plan.md` with progress on issues
- Propose creating screenshots for UX documentation when applicable

### 3. Code Quality Standards

Before committing any changes:

```bash
npm run format      # Format code with Prettier
npm run lint        # Run ESLint
npm run lint:md     # Run ESLint for Markdown files
npm run compile     # Build the extension
npm test            # Run all tests
```

### 4. Testing Requirements

**All new features must have automated tests:**

- **Unit tests** (`src/test/unit/`) - Focus on code coverage and isolated logic
- **Integration tests** (`src/test/integration/`) - Test functionality with WinCC OA and OS interactions

Run tests:

```bash
npm run test:unit          # Unit tests only
npm run test:integration   # Integration tests
npm run test:coverage      # With coverage report
```

### 5. GitFlow Branching

This project uses GitFlow. The branching model is fully automated via GitHub Actions.

**Branch from `develop` for new work:**

```bash
git checkout develop
git pull origin develop
git checkout -b feature/<issue-id>/<short-description>
```

**Branch naming convention:**

- `feature/<gh-issue-id>/<what-will-be-done>` - New features
- `bugfix/<gh-issue-id>/<short-description>` - Bug fixes

Examples:

- `feature/32/config-editor`
- `bugfix/45/fix-result-parsing`

### 6. Pull Request Format

Use the PR template at `.github/PULL_REQUEST_TEMPLATE/feature-bugfix.md`.

**Link issues using keywords:**

- `Fixes #123` - Closes the issue when merged
- `Closes #123` - Closes the issue when merged
- `Related to #123` - References without closing

**PR Description must include:**

- Description of changes
- Related issue links
- Testing checklist

## Code Patterns

### Test Controller Pattern

All test controllers extend `BaseTestController`:

```typescript
export class MyTestController extends BaseTestController {
    constructor() {
        super('winccoa.myController', 'My Controller Label');
    }

    async discoverTests(): Promise<void> {
        // Implement test discovery
    }

    protected extractTestRunId(item: vscode.TestItem): string | null {
        // Extract TEST_RUN_ID from item.id
    }

    protected mapResultToTestItemId(result: ParsedTestResult): string | null {
        // Map result to test item for status display
    }
}
```

### Result Parsing

Results are JSON files in `Results/Partly/{suiteId}/{projectName}/*.json`:

```typescript
const parser = new TestResultParser();
const result = await parser.parseFile(uri);
// result.status: 'passed' | 'failed' | 'crashed' | 'unknown'
// result.totalTests, result.passedTests, result.failedTests
```

### Config File Parsing

Use `parseOaJson()` for WinCC OA config files (handles comments, trailing commas):

```typescript
import { parseOaJson } from './testframework/oaJson';
const config = parseOaJson(fileContent);
```

## Important Files

| File | Purpose |
|------|---------|
| `src/extension.ts` | Main entry, commands, activation |
| `src/testControllers/baseTestController.ts` | Abstract base for test controllers |
| `src/results/testResultParser.ts` | Parse test result JSON files |
| `src/results/testResultWatcher.ts` | Watch for result file changes |
| `package.json` | Commands, settings, activation events |

## Current Issues (GitHub)

Check `docs/plan.md` for the current development plan and open issues. Priority issues:

- P0 = Must-have (blocking)
- P1 = Important
- P2 = Nice-to-have

## Do NOT

- Start new features before completing current ones
- Skip running tests before committing
- Commit without formatting (`npm run format`)
- Create PRs without linking issues
- Push directly to `main` or `develop` branches
