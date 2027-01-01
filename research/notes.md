# Research Notes: Agent Skill Library Review

**Status:** complete
**Depth:** Deep

## Plan

- **Question:** Which current skills are effective, where are the highest-value gaps or overlaps, and what public skill practices or candidates should be adopted?
- **Scope:** Review the workspace skill inventory, with emphasis on skill discoverability, testing/automation, safety, maintenance, and relevant public catalogs. Do not install third-party skills or edit current skills during this research.
- **Audience:** Project owner maintaining a Replit coding-agent skill library.
- **Deliverable:** Evidence-backed report with a skills inventory assessment, high-priority recommendations, candidate skills, and safe adoption steps.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Open skill formats and public catalogs | done | 14 |
| 2 | Skill authoring, scope, and discoverability | done | 8 |
| 3 | Skill evaluation, automated testing, and CI | done | 8 |
| 4 | Skill safety, provenance, and supply-chain review | done | 8 |
| 5 | Workspace inventory, overlaps, and testing-related gaps | done | 12 |

## Coverage Checklist

- [x] Which public skill formats and catalogs are current, maintained, and portable?
- [x] What makes skill descriptions and boundaries reliably discoverable?
- [x] What repeatable tests can catch broken, skipped, or non-automated workflows?
- [x] What security and provenance checks should happen before adopting external skills?
- [x] Which workspace skills are duplicated, overlapping, stale, or hard to discover?
- [x] Which concrete skills should be added, and which existing skills should be improved?
- [x] Which recommendations directly improve automated test coverage without physical-device dependence?
- [x] What low-risk adoption sequence provides evidence before broad changes?

## Findings Log

Source-key markers reference entries in `research/sources.json`; the final report renders them as numbered citations.

### Open skill formats and public catalogs

- A shared `SKILL.md` folder convention improves portability but does not guarantee matching host discovery, metadata, or runtime behavior [@agentskills-spec] [@openai-codex-skills] [@vscode-agent-skills].
- Treat official repositories as examples and community catalogs as discovery leads; verify maintenance, ownership, immutable source, license, and review process [@anthropic-skills-repo] [@openai-skills-catalog] [@suede-methodology] [@agentic-skills-method].
- An OpenAI catalog status and Agent Skills governance transition were found only in search excerpts; verify current state before acting [@openai-skills-catalog] [@anthropic-aaif-donation].
- Anthropic's primary announcement confirms the Agent Skills standard donation to AAIF on 2026-10-22 and names initial maintainers; the full governance policy still needs review before relying on its detailed process [@anthropic-aaif-donation] [@agentskills-governance].
- GitHub documents source/ref/tree-SHA provenance and pinning, while explicitly warning that it does not verify installed skills [@github-copilot-skills].

### Skill authoring, scope, and discoverability

- Metadata drives selection; descriptions need an explicit purpose, positive triggers, and clear neighboring-skill boundaries [@agentskills-descriptions] [@anthropic-skill-best-practices] [@openai-skill-evals].
- Keep skill entry points focused and move supporting detail to references; validate that a skill works alone and alongside existing skills [@agentskills-best-practices] [@anthropic-skill-creation] [@claude-enterprise-skills].
- Use realistic positive, negative, and ambiguous prompts; tune false positives as well as missed triggers [@agentskills-eval] [@openai-skill-evals] [@claude-enterprise-skills].
- Platform guidance recommends evaluating each skill alone and in coexistence, with tests for trigger precision, isolation, instruction following, output quality, and conflicts [@claude-enterprise-skills] [@google-skill-lifecycle].

### Skill evaluation, automated testing, and CI

- Compare a skill against no-skill or prior-version runs with repeatable cases and deterministic checks; record quality, trigger behavior, and regression results [@openai-skill-evals] [@agentskills-eval] [@skillsbench].
- Public benchmark results show aggregate lift but do not predict results for this skill library; local paired evaluations are required [@skillsbench] [@openai-agent-evals].
- Headless Playwright and Android emulators provide automated browser/app checks without routine physical-device dependence; retain hardware checks only for hardware-specific risks [@playwright-ci] [@playwright-best-practices] [@android-ci-automation] [@android-managed-devices].
- Real mobile OS emulation is distinct from browser viewport emulation: Android's emulator simulates many device features; browser emulation covers browser settings, viewport, touch and related context only [@android-emulator] [@playwright-emulation].
- Apple recommends Simulator for frequent automated testing and hardware when features/services have hardware dependencies or when investigating performance [@apple-xcode-cloud] [@apple-device-hub].

### Skill safety, provenance, and supply-chain review

- Review instruction text, references, scripts, network calls, tool access, secrets, and data flow; isolate any executable behavior [@claude-enterprise-skills] [@owasp-skill-checklist] [@owasp-agent-security].
- Provenance/signing, static scanning, behavioral testing, and independent review solve different problems; none alone proves a skill safe [@nvidia-trust-pipeline] [@nvidia-skill-scanning] [@nvidia-skill-signing] [@claude-enterprise-skills].
- Security prevalence figures from vendor and conference search results remain unverified and are not used as ecosystem-wide rates [@snyk-threat-landscape] [@usenix-malicious-skills].

### Workspace inventory, overlaps, and testing-related gaps

- Inventory has 169 skill files across four locations (4 project, 90 platform, 24 custom, 51 secondary); 11 custom skills have suffixed counterparts, and all 11 file pairs differ, so they are not safe to treat as exact duplicates.
- The local testing skill governs expensive browser-subagent use, while V1/V2 browser regression guides document repository-specific automated checks; these are complementary rather than interchangeable.
- The current V1 coverage policy already fails readiness for missing/skipped required workflow results, requires no skipped or unattempted cases in full browser shards, records focused-lane assignments, and excludes physical-device checks; only some optional/private-corpus cases are deliberately outside required automation.
- Current V1/V2 browser guides correctly distinguish browser emulation from hardware proof, require test isolation, and identify CI limits. A project-specific test triage skill could make these existing rules easier to apply to skipped and focused-lane results.
- The local mission skill still describes `/mission` and mission-planning actions retired by the current platform; its availability/ownership needs a separate safe review before removing or editing managed files.

## Conflicts & Open Questions

- OpenAI's separate `openai/skills` repository is described as deprecated only by a search excerpt; current Codex skill docs remain available, so no migration is recommended on that claim.
- Benchmark results vary by model/task and do not establish a universal skill pass threshold or expected lift.
- The Agent Skills donation is verified, but detailed AAIF governance was only visible in a search excerpt.
- The Apple Simulator-vs-hardware URL returned a Device Hub page; the relevant guidance is present, but the title/redirect mismatch is disclosed in the report.
- Suffix copies differ in content, and the mission skill may be platform-managed; do not delete or rewrite either without ownership review.

## Gaps

- OpenAI catalog current maintenance status remains unverified; use the current Codex docs rather than the old catalog for adoption decisions.
- No full independent methodology review was made for vendor security prevalence claims; they are excluded from the recommendations.
- Local skills were inspected for overlap and files compared, but semantic ownership/history of the differing suffix variants remains unknown.
- No current hosted workflow run was inspected, so this report does not claim particular current skips or CI checks passed.
