# Research Notes: Agent Skill Library Review

**Status:** cross-checking
**Depth:** Deep

## Plan

- **Question:** Which current skills are effective, where are the highest-value gaps or overlaps, and what public skill practices or candidates should be adopted?
- **Scope:** Review the workspace skill inventory, with emphasis on skill discoverability, testing/automation, safety, maintenance, and relevant public catalogs. Do not install third-party skills or edit current skills during this research.
- **Audience:** Project owner maintaining a Replit coding-agent skill library.
- **Deliverable:** Evidence-backed report with a skills inventory assessment, high-priority recommendations, candidate skills, and safe adoption steps.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Open skill formats and public catalogs | done | 11 |
| 2 | Skill authoring, scope, and discoverability | done | 8 |
| 3 | Skill evaluation, automated testing, and CI | done | 8 |
| 4 | Skill safety, provenance, and supply-chain review | done | 8 |
| 5 | Workspace inventory, overlaps, and testing-related gaps | done | 6 |

## Coverage Checklist

- [ ] Which public skill formats and catalogs are current, maintained, and portable?
- [ ] What makes skill descriptions and boundaries reliably discoverable?
- [ ] What repeatable tests can catch broken, skipped, or non-automated workflows?
- [ ] What security and provenance checks should happen before adopting external skills?
- [ ] Which workspace skills are duplicated, overlapping, stale, or hard to discover?
- [ ] Which concrete skills should be added, and which existing skills should be improved?
- [ ] Which recommendations directly improve automated test coverage without physical-device dependence?
- [ ] What low-risk adoption sequence provides evidence before broad changes?

## Findings Log

_[@key] markers reference sources in research/sources.json; they become numbered citations in the final report._

### Open skill formats and public catalogs

- A shared `SKILL.md` folder convention improves portability but does not guarantee matching host discovery, metadata, or runtime behavior [@agentskills-spec] [@openai-codex-skills] [@vscode-agent-skills].
- Treat official repositories as examples and community catalogs as discovery leads; verify maintenance, ownership, immutable source, license, and review process [@anthropic-skills-repo] [@openai-skills-catalog] [@suede-methodology] [@agentic-skills-method].
- An OpenAI catalog status and Agent Skills governance transition were found only in search excerpts; verify current state before acting [@openai-skills-catalog] [@anthropic-donation].

### Skill authoring, scope, and discoverability

- Metadata drives selection; descriptions need an explicit purpose, positive triggers, and clear neighboring-skill boundaries [@agentskills-descriptions] [@anthropic-skill-best-practices] [@openai-skill-evals].
- Keep skill entry points focused and move supporting detail to references; validate that a skill works alone and alongside existing skills [@agentskills-best-practices] [@anthropic-create-skills] [@claude-enterprise-skills].
- Use realistic positive, negative, and ambiguous prompts; tune false positives as well as missed triggers [@agentskills-eval] [@openai-skill-evals] [@claude-enterprise-skills].

### Skill evaluation, automated testing, and CI

- Compare a skill against no-skill or prior-version runs with repeatable cases and deterministic checks; record quality, trigger behavior, and regression results [@openai-skill-evals] [@agentskills-eval] [@skillsbench].
- Public benchmark results show aggregate lift but do not predict results for this skill library; local paired evaluations are required [@skillsbench] [@openai-agent-evals].
- Headless Playwright and Android emulators provide automated browser/app checks without routine physical-device dependence; retain hardware checks only for hardware-specific risks [@playwright-ci] [@playwright-best-practices] [@android-cli-test] [@android-ci-automation].

### Skill safety, provenance, and supply-chain review

- Review instruction text, references, scripts, network calls, tool access, secrets, and data flow; isolate any executable behavior [@claude-enterprise-skills] [@owasp-skill-checklist] [@owasp-agent-security].
- Provenance/signing, static scanning, behavioral testing, and independent review solve different problems; none alone proves a skill safe [@nvidia-trust-pipeline] [@nvidia-skill-scanning] [@nvidia-skill-signing] [@claude-enterprise-skills].
- Security prevalence figures from vendor and conference search results remain unverified and are not used as ecosystem-wide rates [@snyk-threat-landscape] [@usenix-malicious-skills].

### Workspace inventory, overlaps, and testing-related gaps

- Inventory has 169 skill files across four locations (4 project, 90 platform, 24 custom, 51 secondary); 12 custom skills have suffixed counterparts that require a content/ownership check before cleanup.
- The local testing skill governs expensive browser-subagent use, while V1/V2 browser regression guides document repository-specific automated checks; these are complementary rather than interchangeable.
- Existing V1/V2 guides already reject physical-device claims for browser emulation, require isolated test data, and identify real-browser limits. A repo-wide test policy/coverage skill and a skill-evaluation harness are possible gaps.
- A local mission skill describes unsupported mission workflows; it should be marked stale or updated only after checking which active consumers still depend on it.

## Conflicts & Open Questions

- Search-only results report the OpenAI catalog as deprecated and Agent Skills governance as changing; neither claim is used to prescribe a migration without a direct, current source check.
- Benchmark results vary by model/task and do not establish a universal skill pass threshold or expected lift.
- Suffix copies and stale mission references need repository-specific ownership/history review before destructive cleanup.

## Gaps

- Verify current OpenAI catalog and Agent Skills governance status from primary sources.
- Find primary evidence for skill-repository security risk and emulator-vs-hardware boundaries.
- Inspect duplicate-copy content and mission-skill activation/usage before recommending edits.
