// Results module exports
export * from './types';
export { TestResultParser } from './testResultParser';
export {
    TestResultWatcher,
    TestResultsChangedEvent,
    getTestResultWatcher,
    disposeTestResultWatcher,
} from './testResultWatcher';
