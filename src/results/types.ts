/**
 * Type definitions for WinCC OA TestFramework result JSON files.
 * These are parsed from Results/Partly/{suiteId}/{projectName}/*.json
 */

/**
 * Individual test case result from oaUnit assertions
 */
export interface TestCaseResult {
    /** Test case identifier (e.g., "CTRL-READ_BLOB-010") */
    TcId: string;
    /** Human-readable description/note */
    Note?: string;
    /** Assertion method used (e.g., "oaUnitAssertEqual", "oaUnitAssertTrue") */
    Method?: string;
    /** Call stack at assertion point (use this for source navigation) */
    StackTrace?: string[];
    /** Result status (some TestFramework versions/edge cases may omit this field) */
    Result?: 'Pass' | 'Fail' | 'Abort' | string;
    /** Duration in seconds */
    Duration?: number;
    /** Actual value from test */
    CurrentValue?: unknown;
    /** Expected value */
    ReferenceValue?: unknown;
    /** Error/success message */
    ErrMsg?: string;
    /** Known bug tracking ID(s). When present, the failure can be downgraded to a warning. */
    KnownBug?: string | string[];
    /** Optional STDOUT captured up to the point the test case was executed (WinCC OA 3.21+). */
    StdOut?: string | string[];
    /** Optional STDERR captured up to the point the test case was executed (WinCC OA 3.21+). */
    StdErr?: string | string[];
    /** Start timestamp (ISO 8601) */
    StartTimeStamp?: string;
    /** End timestamp (ISO 8601) */
    EndTimeStamp?: string;
}

/**
 * Test manager execution details
 */
export interface TestManagerResult {
    /** Manager identifier (e.g., "CTRL_0") */
    Id?: string;
    /** Manager type */
    Type?: string;
    /** Manager number */
    Num?: string;
    /** Command line arguments */
    Arguments?: string;
    /** Full command executed */
    Cmd?: string;
    /** Program name (e.g., "WCCOActrl") */
    ProgName?: string;
    /** Duration in seconds */
    Duration?: number;
    /** Process exit code (0 = success) */
    ExitCode?: number;
    /** Start timestamp (ISO 8601) */
    StartTimestamp?: string;
    /** End timestamp (ISO 8601) */
    EndTimestamp?: string;
    /** Input options mapping */
    InputOptions?: Record<string, unknown>;
}

/**
 * Test statistics summary
 */
export interface TestStatistic {
    Passed: number;
    Failed: number;
    Aborted: number;
    /** Number of known-bug assertions (some TestFramework versions emit this field) */
    KnownBugs?: number;
}

/**
 * Environment information
 */
export interface TestEnvironment {
    /** System environment variables */
    SystemEnvironment?: Record<string, string>;
    /** Host machine name */
    Hostname?: string;
    /** WinCC OA version */
    Version?: string;
    /** Test framework version */
    TestVersion?: string;
}

/**
 * Complete test result file structure
 */
export interface TestResultFile {
    /** Environment details (optional - may be absent on crash) */
    Environment?: TestEnvironment;
    /** Time range for test execution */
    Time?: {
        Start?: string;
        End?: string;
    };
    /** Test manager execution info (always present) */
    TestManager: TestManagerResult;
    /** Aggregate statistics (optional - absent on crash) */
    Statistic?: TestStatistic;
    /** Individual test case results (optional - absent on crash) */
    TestCases?: TestCaseResult[];
}

/**
 * Parsed result with metadata
 */
export interface ParsedTestResult {
    /** Source file URI */
    fileUri: string;
    /** Suite ID extracted from path */
    suiteId: string;
    /** Project name extracted from path */
    projectName: string;
    /** Timestamp from filename */
    timestamp: number;
    /** GUID from filename */
    guid: string;
    /** Raw parsed result */
    result: TestResultFile;
    /** Overall status */
    status: 'passed' | 'failed' | 'crashed' | 'unknown';
    /** Total test cases */
    totalTests: number;
    /** Passed test cases */
    passedTests: number;
    /** Failed test cases */
    failedTests: number;
    /** Test script name (extracted from arguments) */
    scriptName?: string;
}
