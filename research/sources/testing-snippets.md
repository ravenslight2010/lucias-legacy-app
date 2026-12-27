# Search-only evidence snippets: testing workflows and emulator coverage

Captured from four webSearch queries on 2026-12-26 (America/Chicago). These are search-result
excerpts, not independently fetched full-text evidence; snippets may be
incomplete. “Date not shown” means the search result did not expose a
publication/update date.

## Query 1 — Playwright CI practice

- **Continuous Integration | Playwright**
  (https://playwright.dev/docs/ci; date not shown; Playwright primary docs,
  Tier 1). Search excerpt: “Playwright tests can be executed in CI
  environments. We have created sample configurations for common CI
  providers.”
- **Retries | Playwright**
  (https://playwright.dev/docs/test-retries; date not shown; Playwright primary
  docs, Tier 1). Search excerpt: “Test retries are a way to automatically
  re-run a test when it fails. This is useful when a test is flaky and fails
  intermittently.”
- **Parallelism | Playwright**
  (https://playwright.dev/docs/test-parallel; date not shown; Playwright
  primary docs, Tier 1). Search excerpt: tests run in worker processes and
  test files run in parallel by default.

## Query 2 — browser-test isolation and artifacts

- **Isolation | Playwright**
  (https://playwright.dev/docs/browser-contexts; date not shown; Playwright
  primary docs, Tier 1). Search excerpt: tests execute in isolated clean-slate
  browser contexts, improving reproducibility and preventing cascading test
  failures.
- **Trace viewer | Playwright**
  (http://playwright.dev/docs/trace-viewer; date not shown; Playwright primary
  docs, Tier 1). Search excerpt: traces help debug tests after they run and
  are useful for failures on CI.
- **Best Practices | Playwright**
  (https://playwright.dev/docs/best-practices; date not shown; Playwright
  primary docs, Tier 1). Search excerpt: tests should verify user-visible
  behavior and avoid implementation details users do not see or use.

## Query 3 — device-independent mobile testing

- **Types of CI automation | Test your app on Android | Android Developers**
  (https://developer.android.com/training/testing/continuous-integration/automation;
  date not shown; Android/Google primary docs, Tier 1). Search excerpt
  describes local/host-side tests as part of Android CI automation.
- **Run Expo Simulators sessions in CI**
  (https://docs.expo.dev/eas/simulators/how-to/run-in-ci; date not shown; Expo
  primary docs, Tier 1). Search excerpt describes an agent-driven PR example
  using its own emulator and simulator in Expo Workflows jobs.
- **Appium Testing with Emulators and Simulators**
  (https://docs.saucelabs.com/mobile-apps/automated-testing/appium/virtual-devices;
  date not shown; commercial platform documentation, Tier 2). Search excerpt
  describes Appium runs against Android emulators and iOS simulators.
- **Run E2E tests with Maestro on Expo Workflows**
  (https://docs.expo.dev/tutorial/cicd/e2e-tests; date not shown; Expo primary
  docs, Tier 1). Search excerpt notes the referenced Maestro job type is in
  alpha.

## Query 4 — open-source coding-agent testing skills

- **LambdaTest/agent-skills**
  (https://github.com/LambdaTest/agent-skills; repository snippet records
  creation date 2026-03-27; vendor-maintained public repository, Tier 2).
  Search excerpt lists Playwright, Selenium, Cypress, Appium and unit-test
  framework skills, plus test-hardening and flaky-test workflows.
- **testdino-hq/playwright-skill**
  (https://github.com/testdino-hq/playwright-skill; date not shown;
  maintainer repository, Tier 2). Search excerpt describes guides for E2E,
  API, component, visual and accessibility testing.
- **fishzjp/qa-skills**
  (https://github.com/fishzjp/qa-skills; date not shown; community
  repository, Tier 3). Search excerpt describes evidence-backed strategy,
  executable cases, Playwright/API testing, regression and QA memory.

## Fetch status

- Playwright CI fetch at `https://playwright.dev/docs/ci` failed with HTTP 429;
  a retry at a different Playwright URL (`https://playwright.dev/docs/browser-contexts`)
  also failed with HTTP 429. The search excerpts above remain search-only.
- Android automation fetch at
  `https://developer.android.com/training/testing/continuous-integration/automation`
  failed with HTTP 429. A different official Android page succeeded and is
  saved at `research/sources/testing-05-android-emulator.md`.
- LambdaTest/agent-skills full-page fetch succeeded and is saved at
  `research/sources/testing-03-agent-skills.md`.
- Playwright Best Practices fetch succeeded and is saved at
  `research/sources/testing-06-playwright-best-practices.md`.

## Gap-fill — automated emulator coverage versus physical devices

Fetched 2026-12-26 (America/Chicago). These short excerpts support the distinction between browser
viewport emulation, OS-level simulators/emulators, and hardware-dependent tests.
Full fetched pages and provenance are saved at the paths listed.

### Android emulator CI automation

- **Types of CI automation | Android Developers**
  (https://developer.android.com/training/testing/continuous-integration/automation;
  date not shown; Android/Google primary docs, Tier 1). “Tests that run on
  emulators or physical devices” are instrumented tests; Android lists Gradle
  Managed Devices, CI plugins, and device farms as CI execution options.
  “Automation of performance tests during development requires physical devices
  to ensure consistent and realistic test results.”
  Full evidence: `gapfill-device-01-android-ci.md`.
- **Scale your tests with build-managed devices | Android Developers**
  (https://developer.android.com/studio/test/managed-devices; date not shown;
  Android/Google primary docs, Tier 1). Gradle build-managed devices may be
  “virtual or remote physical test devices”; the plugin can create, deploy to,
  and tear down devices when executing automated tests. Firebase Test Lab
  supports “both physical and virtual” devices.
  Full evidence: `gapfill-device-02-android-managed-devices.md`.
- **Run apps on the Android Emulator | Android Developers**
  (https://developer.android.com/studio/run/emulator; date not shown;
  Android/Google primary docs, Tier 1). The emulator simulates many device
  capabilities and “almost all the capabilities of a real Android device,”
  including simulated calls, texts, location, network speeds, rotation, and
  other sensors. This describes broad coverage, not proof of physical hardware
  behavior.
  Full evidence: `gapfill-device-06-android-emulator.md`.

### iOS Simulator CI automation and hardware boundary

- **About continuous integration and delivery with Xcode Cloud | Apple Developer
  Documentation**
  (https://developer.apple.com/documentation/xcode/about-continuous-integration-and-delivery-with-xcode-cloud;
  date not shown; Apple primary docs, Tier 1). Xcode Cloud can “build and test
  your code automatically,” test apps on Apple devices in Simulator
  automatically and frequently, and run tests on multiple simulated devices.
  Apple notes automated CI does not replace hands-on testing by team members and
  testers.
  Full evidence: `gapfill-device-03-apple-xcode-cloud.md`.
- **Testing in Simulator versus testing on hardware devices | Apple Developer
  Documentation** (source URL currently resolves to Device Hub content;
  date not shown; Apple primary docs, Tier 1). Apple says simulated devices are
  useful for quickly evaluating features, fixing bugs, and checking interfaces;
  physical devices are for testing features/services with hardware dependencies
  or investigating performance issues. The fetched page title is “Device Hub.”
  Full evidence: `gapfill-device-04-apple-simulator-vs-hardware.md`.

### Browser viewport/device emulation

- **Emulation | Playwright**
  (https://playwright.dev/docs/emulation; date not shown; Playwright primary
  docs, Tier 1). Playwright device profiles simulate browser behavior, including
  user agent, screen size, viewport, and touch, with options for locale,
  timezone, permissions, geolocation, and media preferences. This is browser
  emulation—not an iOS or Android OS simulator or a real-device hardware test.
  Full evidence: `gapfill-device-05-playwright-emulation.md`.
