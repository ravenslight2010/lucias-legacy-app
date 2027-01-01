Source: https://github.com/LambdaTest/agent-skills
Title: GitHub - LambdaTest/agent-skills: AI agent skills for TestMu AI (Formerly LambdaTest). · GitHub
Fetched: 2026-12-27T04:24:47.591Z

# TestMu AI (Formerly LambdaTest) Skills

[Permalink: TestMu AI (Formerly LambdaTest) Skills](https://github.com/LambdaTest/agent-skills#testmu-ai-formerly-lambdatest-skills)

[![Made by TestMu AI](https://camo.githubusercontent.com/e2804316e4eff6c43f2ebd87932b08120f5de48dd4c44dd41d5a45db10bb0cc0/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4d4144452532304259253230546573744d7525323041492d3030303030302e7376673f7374796c653d666f722d7468652d6261646765266c6162656c436f6c6f723d303030)](https://www.testmuai.com/)[![Latest release](https://camo.githubusercontent.com/929a37ab5e2288beac1b60caa59d32ba2412c5361d9c9f6312464bc8fabbdb57/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f762f72656c656173652f4c616d626461546573742f6167656e742d736b696c6c732e7376673f7374796c653d666f722d7468652d6261646765266c6162656c436f6c6f723d303030303030)](https://github.com/LambdaTest/agent-skills/releases)[![Community](https://camo.githubusercontent.com/a710f129b9b64c93cfc85deba17676049c7ef58d458f1cb172fa22f5a8afa6b5/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4a6f696e253230746865253230636f6d6d756e6974792d626c756576696f6c65742e7376673f7374796c653d666f722d7468652d6261646765266c6162656c436f6c6f723d303030303030)](https://community.testmuai.com/)

## Getting Started

[Permalink: Getting Started](https://github.com/LambdaTest/agent-skills#getting-started)

[TestMu AI](https://www.testmuai.com/) is the world's first full-stack AI Agentic Quality Engineering platform that empowers teams to test intelligently, smarter, and ship faster. Built for scale, it offers a full-stack testing cloud with 50,000+ real devices and 3,000+ browsers. With AI-native test management, MCP servers, and agent-based automation, TestMu AI supports Selenium, Appium, Playwright, and all major frameworks for End-to-End (E2E) testing.

With TestMu AI (Formerly LambdaTest), you can install production-grade Agent Skills for every major test automation framework across 15+ languages, enabling AI coding assistants like Claude Code, Copilot, Cursor, and Gemini CLI to write expert-level test automation code.

- [Sign up on TestMu AI](https://www.testmuai.com/register/) (Formerly LambdaTest).
- Follow the [TestMu AI Documentation](https://www.testmuai.com/support/docs/agent-skills/) for the full setup walkthrough.

### Prerequisites

[Permalink: Prerequisites](https://github.com/LambdaTest/agent-skills#prerequisites)

- Node.js and npm (latest stable) — required to run `npx agentskillsforall`
- An AI coding assistant (Claude Code, GitHub Copilot, Cursor, Gemini CLI, or similar)
- A TestMu AI (Formerly LambdaTest) account with your username and access key

### Setup

[Permalink: Setup](https://github.com/LambdaTest/agent-skills#setup)

Clone and install dependencies:

```
git clone https://github.com/LambdaTest/agent-skills && cd agent-skills
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git
```

Set your credentials as environment variables.

**macOS / Linux:**

```
export LT_USERNAME="YOUR_USERNAME"
export LT_ACCESS_KEY="YOUR_ACCESS_KEY"
```

**Windows:**

```
set LT_USERNAME="YOUR_USERNAME"
set LT_ACCESS_KEY="YOUR_ACCESS_KEY"
```

### Run tests

[Permalink: Run tests](https://github.com/LambdaTest/agent-skills#run-tests)

Install a specific skill and use it with your AI assistant:

```
# Install a specific skill
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill selenium-skill
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill playwright-skill
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill cypress-skill

# Browse all available skills
npx agentskillsforall list https://github.com/LambdaTest/agent-skills.git
```

### Install from your agent's plugin marketplace

[Permalink: Install from your agent's plugin marketplace](https://github.com/LambdaTest/agent-skills#install-from-your-agents-plugin-marketplace)

**Claude Code.** The skills are grouped into 8 plugins by job. Add the marketplace once, then install the plugins you need:

```
/plugin marketplace add LambdaTest/agent-skills
/plugin install testmu-web-e2e@testmu-agent-skills
```

| Plugin | Skills for |
| --- | --- |
| `testmu-web-e2e` | Playwright, Selenium, Cypress, WebdriverIO and 13 more browser E2E frameworks |
| `testmu-mobile` | Appium, Espresso, XCUITest, Flutter, Detox |
| `testmu-unit` | Jest, Vitest, pytest, JUnit 5, TestNG and 10 more |
| `testmu-bdd` | Cucumber, SpecFlow, Behave, Behat and 4 more |
| `testmu-practices` | Flaky test fixes, framework migration, CI/CD pipelines |
| `testmu-cloud` | Running existing suites on real devices and the browser grid, HyperExecute, SmartUI, accessibility |
| `testmu-agent-testing` | Coverage checklist for testing AI agents |
| `testmu-migrations` | Moving suites from other testing clouds to TestMu AI |

Install any of them the same way: `/plugin install <plugin>@testmu-agent-skills`.

On Claude Code 2.1.275 or later, one line does both steps: `/plugin install testmu-web-e2e --marketplace LambdaTest/agent-skills`.

**Vercel's `skills` CLI.** If you already use it, install a single skill with:

```
npx skills add LambdaTest/agent-skills --skill playwright-skill
```

Then ask your AI assistant naturally:

```
"Write Playwright tests for the login page and run them on TestMu AI cloud (Chrome + Firefox)"
"Create JUnit 5 tests for the payments service with Mockito and GitHub Actions CI"
```

View results on your TestMu AI dashboard.

### Local testing with TestMu AI Tunnel

[Permalink: Local testing with TestMu AI Tunnel](https://github.com/LambdaTest/agent-skills#local-testing-with-testmu-ai-tunnel)

To test locally hosted apps, set up the TestMu AI tunnel. OS-specific guides:

- [Local Testing on Windows](https://www.testmuai.com/support/docs/local-testing-for-windows/)
- [Local Testing on macOS](https://www.testmuai.com/support/docs/local-testing-for-macos/)
- [Local Testing on Linux](https://www.testmuai.com/support/docs/local-testing-for-linux/)

Add the following to your capabilities:

```
tunnel: true,
```

## Run Your Existing Tests on TestMu AI

[Permalink: Run Your Existing Tests on TestMu AI](https://github.com/LambdaTest/agent-skills#run-your-existing-tests-on-testmu-ai)

Two skills take a test suite you already have and get it running on TestMu AI (Formerly LambdaTest), step by step: they detect the framework, check your credentials, make the smallest change needed, run a smoke test, then the full run, and read back the results. Both install with one command:

| Skill | Install | Runs |
| --- | --- | --- |
| `real-device-skill` | `npx @testmuai/real-device-skill` | Appium, Espresso, XCUITest, Flutter, Maestro and mobile web tests on real Android and iOS devices |
| `web-automation-skill` | `npx @testmuai/web-automation-skill` | Selenium, Playwright, Cypress and WebdriverIO tests on the cloud browser grid, with HyperExecute as an optional next step |

The installer adds the skill to Claude Code (`~/.claude/skills`), Codex CLI and Gemini CLI (`~/.agents/skills`), for the agents it finds. `npx @testmuai/<package> uninstall` removes it. Both skills are also in the `testmu-cloud` plugin and work with `npx skills add LambdaTest/agent-skills --skill real-device-skill`.

Then set `LT_USERNAME` and `LT_ACCESS_KEY` and ask: "Run my Espresso tests on a Pixel and a Galaxy" or "Run our Playwright suite on Safari and Edge in the cloud".

No tests yet? Ask "Try a TestMu AI sample": the skill clones an official sample in Java, Python or JavaScript, sets it up and runs one test after one yes from you.

## Migration Skills: Move Test Suites to TestMu AI

[Permalink: Migration Skills: Move Test Suites to TestMu AI](https://github.com/LambdaTest/agent-skills#migration-skills-move-test-suites-to-testmu-ai)

These skills migrate an existing suite from another testing cloud or tool to TestMu AI (Formerly LambdaTest) with the smallest working diff: same tests, same framework, same language, new endpoints, capabilities, status hooks, uploads, tunnel and CI. Each skill first asks which TestMu AI product you are moving to (Browser Cloud and Real Device Cloud, or HyperExecute), then converts the repo, verifies it, and writes a `TESTMU_MIGRATION.md` record.

| Skill | Migrates from |
| --- | --- |
| `browserstack-migration-skill` | BrowserStack Automate, App Automate, SDK (`browserstack.yml`), Local, Cypress CLI |
| `saucelabs-migration-skill` | Sauce Labs (Selenium, Appium, saucectl, Sauce Connect, Sauce Bindings) |
| `perfecto-migration-skill` | Perfecto (Appium, Selenium, Reportium, Quantum) |
| `kobiton-migration-skill` | Kobiton |
| `headspin-migration-skill` | HeadSpin |
| `digitalai-migration-skill` | Digital.ai Continuous Testing (Experitest / SeeTest) |
| `aws-device-farm-migration-skill` | AWS Device Farm (Appium, Espresso, XCUITest, desktop browser grid) |
| `firebase-test-lab-migration-skill` | Firebase Test Lab (Espresso, XCUITest) |
| `azure-playwright-migration-skill` | Azure / Microsoft Playwright Testing |
| `cypress-cloud-migration-skill` | Cypress Cloud (`--record`, parallel groups) |
| `selfhosted-grid-migration-skill` | Selenium Grid, Selenoid, Moon, Zalenium, local Appium |
| `lowcode-tools-migration-skill` | Low-code and AI testing tools (Katalon, Testim, mabl, testRigor, ACCELQ and others) to KaneAI |
| `percy-migration-skill` | Percy visual testing to SmartUI |
| `applitools-migration-skill` | Applitools Eyes visual testing to SmartUI |

```
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill browserstack-migration-skill
```

Then ask: "Migrate this repo from BrowserStack to TestMu AI" or "Move our Sauce Labs suite to HyperExecute".

## Testing Best Practices Skills

[Permalink: Testing Best Practices Skills](https://github.com/LambdaTest/agent-skills#testing-best-practices-skills)

These skills do not generate a project. They teach the agent how to review and harden tests that already exist, fix flaky ones by finding the cause, and plan coverage for an AI agent. The three web testing skills end by verifying the behaviour in a real browser with [Kane CLI](https://github.com/LambdaTest/kane-cli) and walk the agent through installing it and the `kanecli-skill`. The agent testing skill points to [Rook](https://github.com/LambdaTest/rook) and the `rook-skill` instead.

| Skill | Use it for |
| --- | --- |
| `playwright-patterns-skill` | Locator priority, web-first assertions, isolation, network mocking, config and a review checklist for Playwright tests |
| `selenium-patterns-skill` | Explicit waits, locator priority, driver lifecycle, page objects and the common WebDriver exceptions |
| `flaky-test-fixes-skill` | Reproduce, classify, fix and prove for intermittent failures, with the fixes that only hide the problem |
| `agent-testing-checks-skill` | What to cover when testing an AI agent, how to assert on non-deterministic output, and how to run it with Rook |

```
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill flaky-test-fixes-skill
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill kanecli-skill
```

Then ask: "Review my Playwright tests" or "This test fails one run in ten, find out why".

## Kane CLI Skills: Test Any Site From a URL

[Permalink: Kane CLI Skills: Test Any Site From a URL](https://github.com/LambdaTest/agent-skills#kane-cli-skills-test-any-site-from-a-url)

Paste a URL and let Kane CLI plan the tests and run them in a real browser. These run in agents that can run commands (Claude Code, Cursor, Codex, Gemini CLI).

| Skill | Use it for |
| --- | --- |
| `test-coverage-teardown-skill` | Paste a URL and get a scored report: Kane CLI writes the test plan, runs every safe case in a real browser, failures are re-run, and the report gives a score out of 100, the site issues Kane confirmed, and coverage by scenario. Needs a free TestMu AI account (10,000 free credits); the agent signs you in. A copy-paste version is in its `prompt.md` |
| `test-plan-from-url-skill` | Paste a URL, get a test plan from Kane CLI: scenarios with positive, negative and edge cases. Works with no account on the free Kane CLI trial. A copy-paste version is in its `prompt.md` |

```
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill test-coverage-teardown-skill
npx agentskillsforall add https://github.com/LambdaTest/agent-skills.git --skill test-plan-from-url-skill
```

Then ask: "Run a test coverage teardown of [https://your-app.com](https://your-app.com/)" or "Write a test plan for [https://your-app.com](https://your-app.com/)".

## Rook: Skills for Testing AI Agents

[Permalink: Rook: Skills for Testing AI Agents](https://github.com/LambdaTest/agent-skills#rook-skills-for-testing-ai-agents)

[Rook](https://github.com/LambdaTest/rook) is the TestMu AI terminal tool that tests AI agents you own: it reads the agent's codebase, generates scenarios, invokes the agent for real and grades the evidence. Its coding-agent skill teaches Claude Code, Codex and Gemini CLI to drive Rook headlessly. It ships with its own installer rather than through `agentskillsforall`:

```
npx @testmuai/rook-skill
```

Requires Node.js 22+. The skill source, references and a user guide live in the [Rook repository](https://github.com/LambdaTest/rook#for-ai-coding-agents-reading-this); the [Agent Skills documentation](https://www.testmuai.com/support/docs/agent-skills/) lists it alongside the framework skills above.

## Contributions

[Permalink: Contributions](https://github.com/LambdaTest/agent-skills#contributions)

Contributions are welcome. Open an issue to discuss your idea before submitting a pull request. When reporting bugs, include your Node.js version, OS, and npm version.

## TestMu AI (Formerly LambdaTest) Community

[Permalink: TestMu AI (Formerly LambdaTest) Community](https://github.com/LambdaTest/agent-skills#testmu-ai-formerly-lambdatest-community)

Connect with testers and developers in the [TestMu AI Community](https://community.testmuai.com/). Ask questions, share what you are building, and discuss best practices in test automation and DevOps.

## TestMu AI (Formerly LambdaTest) Certifications

[Permalink: TestMu AI (Formerly LambdaTest) Certifications](https://github.com/LambdaTest/agent-skills#testmu-ai-formerly-lambdatest-certifications)

Earn free [TestMu AI Certifications](https://www.testmuai.com/certifications/) for testers, developers, and QA engineers. Validate your skills in Selenium, Cypress, Playwright, Appium, Espresso and more. Industry-recognized, shareable on LinkedIn, and built by practitioners, not marketers.

## Learning Resources by TestMu AI (Formerly LambdaTest)

[Permalink: Learning Resources by TestMu AI (Formerly LambdaTest)](https://github.com/LambdaTest/agent-skills#learning-resources-by-testmu-ai-formerly-lambdatest)

Learn modern testing through tutorials, guides, videos, and weekly updates:

- [TestMu AI Blog](https://www.testmuai.com/blog/)
- [TestMu AI Learning Hub](https://www.testmuai.com/learning-hub/)
- [TestMu AI on YouTube](https://www.youtube.com/@TestMuAI)
- [TestMu AI Newsletter](https://www.testmuai.com/newsletter/)

## LambdaTest is Now TestMu AI

[Permalink: LambdaTest is Now TestMu AI](https://github.com/LambdaTest/agent-skills#lambdatest-is-now-testmu-ai)

On **January 12, 2026**, [LambdaTest evolved to TestMu AI](https://www.testmuai.com/lambdatest-is-now-testmuai/), the world's first fully autonomous **Agentic AI Quality Engineering Platform**.

Same team. Same infrastructure. Same customer accounts. All existing LambdaTest logins, scripts, capabilities, and integrations continue to work without change.

Find the new home for [LambdaTest](https://www.testmuai.com/).

### How LambdaTest Evolved into TestMu AI

[Permalink: How LambdaTest Evolved into TestMu AI](https://github.com/LambdaTest/agent-skills#how-lambdatest-evolved-into-testmu-ai)

In 2017, we launched LambdaTest with a simple mission: make testing fast, reliable, and accessible. As LambdaTest grew, we expanded into Test Intelligence, Visual Regression Testing, Accessibility Testing, API Testing, and Performance Testing, covering the full depth of the testing lifecycle.

As software development entered the AI era, testing had to evolve, too. We rebuilt the architecture to be AI-native from the ground up, with autonomous agents that **plan, author, execute, analyze, and optimize tests** while keeping humans in the loop. The platform integrates with your repos, CI, IDEs, and terminals, continuously learning from every code change and development signal.

That evolution earned a new name: **TestMu AI**, built for an AI-first future of quality engineering. TestMu is not a new name for us. It is the name of our annual community conference, which has brought together 100,000+ quality engineers to discuss how AI would reshape testing, long before that became an industry norm.

What started as a high-performance cloud testing platform has transformed into an AI-native, multi-agent system powering a connected, end-to-end quality layer. That evolution defined a new identity: LambdaTest evolved into TestMu AI, built for an AI-first future of quality engineering.

## Support

[Permalink: Support](https://github.com/LambdaTest/agent-skills#support)

Got a question? Email [support@testmuai.com](mailto:support@testmuai.com) or chat with us 24x7 from our chat portal.