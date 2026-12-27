# Search-only evidence snippets

Captured during this review on 2026-12-26 (America/Chicago). These are excerpts, not independently fetched full-page text; source publication dates were not exposed by search.

## OpenAI / agent skill evaluation

- **Testing Agent Skills Systematically with Evals | OpenAI Developers** — https://developers.openai.com/blog/eval-skills — Source tier: primary/official. Publication date: not displayed in search result.
  > “When you’re iterating on a skill for an agent like Codex, it’s hard to tell whether you’re actually improving it or just changing its behavior. One version feels faster, another seems more reliable, and then a regression slips in: the skill doesn’t trigger, it skips a required step, or it leaves ext…”
- **Evaluation best practices | OpenAI API** — https://developers.openai.com/api/docs/guides/evaluation-best-practices — Source tier: primary/official. Publication date: not displayed in search result.
  > “Adopt eval-driven development: Evaluate early and often. Write scoped tests at every stage. Design task-specific evals: Make tests reflect model capability in real-world distributions. Save examples for evals as you develop.”
- **Evaluate agent workflows | OpenAI API** — https://developers.openai.com/api/docs/guides/agent-evals — Source tier: primary/official. Publication date: not displayed in search result.
  > “Use traces to diagnose failures in individual runs. Turn those failures into repeatable tests so you can detect regressions when you change a prompt, tool, or workflow.”

## AgentSkills

- **Evaluating skill output quality - Agent Skills** — https://agentskills.io/skill-creation/evaluating-skills — Source tier: primary project documentation. Publication date: not displayed in search result.
  > “A test case has three parts: Prompt: a realistic user message — the kind of thing someone would actually type. Expected output: a human-readable description of what success looks like. Input files (optional): files the skill needs to work with.”
  > “The core pattern is to run each test case twice: once with the skill and once without it (or with a previous version). This gives you a baseline to compare against.”
- **Optimizing skill descriptions - Agent Skills** — https://agentskills.io/skill-creation/optimizing-descriptions — Source tier: primary project documentation. Publication date: not displayed in search result.
  > “To test triggering, you need a set of eval queries — realistic user prompts labeled with whether they should or shouldn’t trigger your skill.”

## SkillsBench

- **SkillsBench: Benchmarking How Well Agent Skills Work Across Diverse Tasks** — https://arxiv.org/abs/2602.12670 — Source tier: research preprint (primary study). Submitted 13 Feb 2026; search result says latest version revised 14 Jun 2026.
  > “Agent Skills are structured packages of procedural knowledge that augment large language model (LLM) agents at inference time. Despite rapid adoption, there is no standard way to measure whether they actually help. We present SkillsBench…”
  > Search metadata: “Submitted on 13 Feb 2026 … last revised 14 Jun 2026 (this version, v4).”

## Browser testing / CI

- **Continuous Integration | Playwright** — https://playwright.dev/docs/ci — Source tier: primary/official tool documentation. Publication date: not displayed in search result.
  > “Playwright tests can be executed in CI environments. We have created sample configurations for common CI providers.”
- **Best Practices | Playwright** — https://playwright.dev/docs/best-practices — Source tier: primary/official tool documentation. Publication date: not displayed in search result.
  > “Automated tests should verify that the application code works for the end users, and avoid relying on implementation details…”
- **Continuous integration - GitHub Docs** — https://docs.github.com/en/actions/get-started/continuous-integration — Source tier: primary/official platform documentation. Publication date: not displayed in search result.
  > “Continuous integration (CI) is a software practice that requires frequently committing code to a shared repository. Committing code more often detects errors sooner and reduces the amount of code a developer needs to debug…”
