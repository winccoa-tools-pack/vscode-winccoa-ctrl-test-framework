# Template for single test project

This template can be used to make new test-suite.

__NOTE__ Please fill this document in real test-suite correctly or remove it.

# configurations

## testSuite.config

Config file for whole test suite. This config is documented in WinCC OA help.

When you use only default values, remove the entries from config file.

see also:
+ Subprojects\TestFramework\data\docuSources\configs\testSuite.config.md
+ testSuite.config for special jenkins configurations

## testProject.config

Config file for the test project. This config is documented in WinCC OA help.

When you use only default values, remove the entries from config file.

see also:
+ Subprojects\TestFramework\data\docuSources\configs\testProj.Name.config.md

## qc.config

Defines which test case must running in the suite. For each testSuite.config must exist qc.config


File name rule example

test suite config | qc config
----------------- | ----------
testSuite.config | qc.config
testSuite.NFR.config | qc.NFR.config

The format is easy comma separated value
```csv
QC_ID;TC_ID
0;TEST_CASE_ID
0;TEST_CASE_ID2
```
