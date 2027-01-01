Source: https://developer.android.com/studio/test/command-line
Title: Test from the command line  |  Android Studio  |  Android Developers
Fetched: 2026-12-27T04:24:59.282Z

# Test from the command line    Stay organized with collections      Save and categorize content based on your preferences.

- On this page
- [Run tests with Gradle](https://developer.android.com/studio/test/command-line#run-tests-with-gradle)
  - [Run tests on a module](https://developer.android.com/studio/test/command-line#run-tests-module)
  - [Run tests on a build variant](https://developer.android.com/studio/test/command-line#run-tests-build-variants)
  - [Run specific test methods or classes](https://developer.android.com/studio/test/command-line#run-specific-test-methods-classes)
- [Run tests with adb](https://developer.android.com/studio/test/command-line#run-tests-with-adb)
  - [am instrument flags](https://developer.android.com/studio/test/command-line#am-instrument-flags)
  - [am instrument options](https://developer.android.com/studio/test/command-line#am-instrument-options)
  - [Usage examples](https://developer.android.com/studio/test/command-line#usage-examples)
- [View unified test reports](https://developer.android.com/studio/test/command-line#view-test-reports)

This document describes how to run tests directly from the command line. This
document assumes that you already know how to create an Android app and
write tests for your app. For more information on how to build tests for your
app, see [Test apps on Android](https://developer.android.com/training/testing).

The command-line tools and Gradle tasks described on this page are UI-toolkit
independent. If you want to write UI tests for Compose, see
[Test your Compose layout](https://developer.android.com/develop/ui/compose/testing). After your tests are
written, continue with this guide to run them from your terminal or your remote
continuous integration environment.

When you build your app using the Gradle build system, the [Android Gradle\
plugin](https://developer.android.com/tools/building/plugin-for-gradle) lets you run tests from your Gradle
project using the command line. For more fine-grained control, you can
choose to run your tests through an [Android Debug Bridge\
(adb)](https://developer.android.com/tools/help/adb) shell. This can be useful when running tests in a
[continuous integration](https://developer.android.com/studio/projects/continuous-integration) environment.

To learn how to run automated instrumented tests from the command line using
virtual devices that Gradle manages for you, see [Scale your tests with Gradle\
Managed Devices](https://developer.android.com/studio/test/gradle-managed-devices).

## Run tests with Gradle

The Android Gradle plugin lets you run tests from your Gradle project using the
command line.

The table below summarizes how to run your tests with Gradle:

**Table 1.** Different ways to run your tests with
Gradle

| Unit test type | Command to run | Test result location |
| --- | --- | --- |
| Local unit test | Run the `test` task:<br>```<br>./gradlew test<br>``` | HTML test result files:<br>`path_to_your_project/module_name/build/reports/tests/`<br> directory.<br> <br>XML test result files:<br>`path_to_your_project/module_name/build/test-results/`<br>directory. |
| Instrumented unit test | Run the `connectedAndroidTest` task:<br>```<br>./gradlew connectedAndroidTest<br>``` | HTML test result files:<br>`path_to_your_project/module_name/build/reports/androidTests/connected/`<br> directory.<br> <br>XML test result files:<br>`path_to_your_project/module_name/build/outputs/androidTest-results/connected/`<br>directory. |

Gradle supports
[task name abbreviations](https://docs.gradle.org/current/userguide/command_line_interface.html#sec:name_abbreviation).
For example, you can initiate the `connectedAndroidTest` task by
entering the following command:

```
./gradlew cAT
```

You can also choose to run the Gradle tasks `check` and `connectedCheck`. These
tasks run your local or instrumented tests, respectively, but
include other checks added by other Gradle plugins.

### Run tests on a module

The `test` and `connectedAndroidTest` tasks run tests on each module in your
project. You can run tests on a specific module by
prefixing the `test` or `connectedAndroidTest` task with the module name and a
colon (:). For example, the following command runs instrumented tests for just
the `mylibrary` module:

```
./gradlew mylibrary:connectedAndroidTest
```

### Run tests on a build variant

The `test` and `connectedAndroidTest` tasks run tests on each
[build variant](https://developer.android.com/studio/build/build-variants) in your project. You can target a
specific build variant using the following syntax:

- For local unit tests:








```
./gradlew testVariantNameUnitTest
```

- For instrumented tests:








```
./gradlew connectedVariantNameAndroidTest
```


### Run specific test methods or classes

When running local unit tests, Gradle lets you target specific tests using
the `--tests` flag. For example, the following command runs only the
`sampleTestMethod` tests for the specified build variant. To learn more about
using the `--tests` flag, read Gradle's documentation on
[test filtering](https://docs.gradle.org/current/userguide/java_testing.html#test_filtering).

```

./gradlew testVariantNameUnitTest --tests '*.sampleTestMethod'
```

## Run tests with adb

When you run tests from the command line with [Android Debug Bridge\
(adb)](https://developer.android.com/tools/help/adb), there are more options for
choosing the tests to run than with any other method. You can select individual
test methods, filter tests according to a custom annotation, or specify testing
options. Since the test run is controlled entirely from the command line, you
can customize your testing with shell scripts in various ways.

To run a test from the command line, run `adb shell` to start a command-line
shell on your device or emulator. Inside that shell you can interact with the
[activity manager](https://developer.android.com/studio/command-line/adb#am)
using the `am` command and use its `instrument` sub-command to run your tests.

As a shortcut, you can start an adb shell, call `am instrument`, and specify
command-line flags all on one input line. The shell opens on the device or
emulator, runs your tests, produces output, and then returns to the command line
on your computer.

To run a test with `am instrument`:

1. [Build](https://developer.android.com/studio/build/building-cmdline) or rebuild your main application and
test package.
2. [Install](https://developer.android.com/studio/command-line/adb#move) your test package and main
application Android package files (APK files) to your current Android-powered
device or emulator.
3. At the command line, enter:








```
adb shell am instrument -w <test_package_name>/<runner_class>
```


Where `<test_package_name>` is the Android package name of your test
application, and `<runner_class>` is the name of the Android test runner class
you are using. The Android package name is the value of the manifest element's
package attribute in your test package's manifest file
(`AndroidManifest.xml`).

The Android test runner class is usually
[`AndroidJUnitRunner`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner):








```
adb shell am instrument -w com.android.example/androidx.test.runner.AndroidJUnitRunner
```


Your test results appear in `STDOUT`.

### am instrument flags

To find a list of all the flags to use with the `am instrument` command,
run `adb shell am help`. Some important flags are described in the
following table:

**Table 2.** Important `am instrument`
flags

| Flag | Value | Description |
| --- | --- | --- |
| `-w` | (none) | Forces `am instrument` to wait until the instrumentation<br> terminates before terminating itself. This keeps the<br> shell open until the tests have finished. This flag is required to<br> see the results of your tests. |
| `-r` | (none) | Outputs results in raw format. Use this flag when you want to<br> collect performance measurements so that they are not formatted as<br> test results. This flag is designed for use with the flag<br> `-e perf true` (documented in the<br> [am instrument options](https://developer.android.com/studio/test/command-line#am-instrument-options) section). |
| `-e` | `<test_options>` | Provides testing options as key-value pairs. The<br> `am instrument` tool passes these to the specified<br> instrumentation class using its<br> [`onCreate()`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner#onCreate(android.os.Bundle))<br> method. You can specify multiple occurrences of<br> `-e <test_options>`. The keys and values are<br> described in the<br> [am instrument options](https://developer.android.com/studio/test/command-line#am-instrument-options) section. You can<br> only use these key-value pairs with<br> [`AndroidJUnitRunner`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner).<br> Using them with any other class has no effect. |
| `--no-hidden-api-checks` | (none) | Disables restrictions on the use of hidden APIs. For more<br> information on what hidden APIs are and how this can affect your<br> app, read<br> [Restrictions on non-SDK interfaces](https://developer.android.com/guide/app-compatibility/restrictions-non-sdk-interfaces). |

### am instrument options

The `am instrument` tool passes testing options to
`AndroidJUnitRunner` or `InstrumentationTestRunner`
in the form of key-value pairs, using the `-e` flag, with this syntax:

```
-e <key> <value>
```

Some keys accept multiple values. You specify multiple values in a
comma-separated list. For example, this invocation of
`AndroidJUnitRunner` provides multiple values for the `package` key:

```
adb shell am instrument -w -e package com.android.test.package1,com.android.test.package2 \
> com.android.test/androidx.test.runner.AndroidJUnitRunner
```

The following table lists the key-value pairs you can use with your test runner:

**Table 3.** -e flag key-value pairs to use with
your test runner

| Key | Value | Description |
| --- | --- | --- |
| `package` | `<Java_package_name>` | The fully qualified _Java_ package name for one of the<br> packages in the test application. Any test case class that uses this<br> package name is executed. Notice that this is not an<br> _Android_ package name; a test package has a single<br> Android package name but may have several Java packages within it. |
| `class` | `<class_name>` | The fully qualified Java class name for one of the test case<br> classes. Only this test case class is executed. |
| `<class_name>#method name` | A fully qualified test case class name and one of its methods. Only<br> this method is executed. Note the hash mark (#) between the class<br> name and the method name. |
| `size` | \[`small` \| `medium` \| `large`\] | Runs a test method annotated by size. The annotations are<br> `@SmallTest`, `@MediumTest`, and<br> `@LargeTest`. |
| `debug` | `true` | Runs tests in debug mode. |
| `log` | `true` | Loads and logs all specified tests but doesn't run them. The test<br> information appears in `STDOUT`. Use this to verify<br> combinations of other filters and test specifications. |
| `emma` | `true` | Runs an EMMA code coverage analysis and writes the output to<br> `/data/<app_package>/coverage.ec` on the device. To<br> override the file location, use the `coverageFile` key<br> that is described in the following entry.<br> <br>**Note:** This option requires an EMMA-instrumented<br>build of the test application, which you can generate with the<br>`coverage` target. |
| `coverageFile` | `<filename>` | Overrides the default location of the EMMA coverage file on the<br> device. Specify this value as a path and filename in UNIX format.<br> The default filename is described in the entry for the<br> `emma` key. |

When using the `-e` flag, be aware of the following:

- `am instrument` invokes
[`onCreate(Bundle)`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner#onCreate(android.os.Bundle))
with a [`Bundle`](https://developer.android.com/reference/kotlin/android/os/Bundle) containing the key-value
pairs.
- The `package` key takes precedence over the `class` key. If you specify a
package and then separately specify a class within that package, Android
runs all the tests in the package and ignores the class key.
- The `func` key and `unit` key are mutually exclusive.

### Usage examples

The following sections provide examples of using `am instrument` to run tests.
They are based on the following structure:

- The test package has the Android package name `com.android.demo.app.tests`.
- Two instrumented test classes:
  - `TestClass1`, which contains the test method `testMethod1`.
  - `TestClass2`, which contains test methods `testMethod2` and `testMethod3`.
- The test runner is
[`AndroidJUnitRunner`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner).

#### Run the entire test package

To run all of the test classes in the test package, enter:

```
adb shell am instrument -w com.android.demo.app.tests/androidx.test.runner.AndroidJUnitRunner
```

#### Run all tests in a test case class

To run all of the tests in the class `TestClass1`, enter:

```
adb shell am instrument -w  \
> -e class com.android.demo.app.tests.TestClass1 \
> com.android.demo.app.tests/androidx.test.runner.AndroidJUnitRunner
```

#### Select a subset of tests

To run all of the tests in the `TestClass1` class and the `testMethod3` method
in `TestClass2`, enter:

```
adb shell am instrument -w \
> -e class com.android.demo.app.tests.TestClass1,com.android.demo.app.tests.TestClass2#testMethod3 \
> com.android.demo.app.tests/androidx.test.runner.AndroidJUnitRunner
```

You can find more use cases in the
[`AndroidJUnitRunner`](https://developer.android.com/reference/kotlin/androidx/test/runner/AndroidJUnitRunner#execution-options:)
API reference.

## View unified test reports

The Android Gradle Plugin provides unified test tasks, which generate
HTML dashboards that merge results from unit and instrumented tests.

**Prerequisites**

- Android Gradle Plugin 9.5.0-alpha05 or higher.

To test all test suites, run one of the following tasks:

| Report scope | Command | Description | Report location |
| --- | --- | --- | --- |
| Current module | `./gradlew :module_name:testAllSuites --continue` | Generates a unified test report for the current module, merging unit and instrumented test results. | `path_to_your_project/module_name/build/reports/testAllSuites/test-report/` |
| Current module and dependencies | `./gradlew :module_name:testAllSuitesWithDependencies --continue` | Generates a unified test report for the current module and its library dependencies, merging unit and instrumented test results. | `path_to_your_project/module_name/build/reports/testAllSuitesWithDependencies/test-report/` |

Was this helpful?

No recommendations at this time.

Try [signing in](https://developer.android.com/studio/test/command-line#) to your Google account.