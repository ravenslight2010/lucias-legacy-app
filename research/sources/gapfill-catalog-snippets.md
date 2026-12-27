# Gap-fill catalog research: snippet-only evidence

These items were returned by targeted web searches but were not fetched into full source files. Treat statements below as search-result snippets, not independently checked full-page text. Search result appearance/order is not a quality assessment.

## Agent Skills project governance page
- **Tier:** Primary project source (GitHub project repository); snippet-only.
- **Title:** “Agent Skills Governance” — agentskills/agentskills, GOVERNANCE.md
- **URL:** https://github.com/agentskills/agentskills/blob/main/GOVERNANCE.md
- **Snippet evidence:** “Adopted November 4, 2026”; describes Agent Skills as lightweight open format and says the project maintains the specification, agentskills.io documentation, and reference validation library.
- **Limitation:** Search snippet does not expose decision-making structure, membership, maintainers, release authority, or confirm governance implementation.

## Anthropic first-party skill repository
- **Tier:** Primary vendor repository; snippet-only.
- **Title:** anthropics/skills — Public repository for Agent Skills
- **URL:** https://github.com/anthropics/skills
- **Snippet evidence:** Repository is described as “Public repository for Agent Skills”; search metadata lists skills/, spec/, template/, and .claude-plugin/ at top level.
- **Limitation:** Snippet does not establish current maintenance policy, branch protections, latest commit provenance, or completeness of Anthropic's first-party catalog.

## OpenAI first-party skill repository
- **Tier:** Primary vendor repository; snippet-only.
- **Title:** openai/skills — Skills Catalog for Codex
- **URL:** https://github.com/openai/skills
- **Snippet evidence:** Repository is described as “Skills Catalog for Codex”; search metadata lists skills/, README.md, and contributing.md at top level.
- **Limitation:** Snippet does not establish the whole catalog, current maintenance policy, or any cryptographic verification guarantees.

## OpenAI product documentation
- **Tier:** Primary vendor documentation; snippet-only.
- **Title:** Skills | OpenAI API
- **URL:** https://developers.openai.com/api/docs/guides/tools-skills
- **Snippet evidence:** Describes a skill as a directory with a SKILL.md manifest and instructions, available with Responses API shell tools or in an Agents API sandbox.
- **Limitation:** Product API usage documentation, not a full catalog or repository trust policy.

## Anthropic product documentation
- **Tier:** Primary vendor documentation; snippet-only.
- **Title:** Agent Skills overview — Claude Platform Docs
- **URL:** https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview
- **Snippet evidence:** Says Anthropic provides pre-built Agent Skills for common document tasks (PowerPoint, Excel, Word, PDF), alongside custom skills.
- **Limitation:** Documentation snippet does not identify all catalog entries, source repository or versioning policy.

## Vendor-neutral specification and discovery docs
- **Tier:** Primary standard documentation; snippet-only.
- **Specification URL:** https://agentskills.io/specification
- **Discovery/implementation URL:** https://agentskills.io/client-implementation/adding-skills-support
- **Snippet evidence:** Specification says a skill directory minimally contains SKILL.md. Implementation guidance distinguishes local filesystem discovery from alternatives for cloud-hosted/sandboxed agents.
- **Limitation:** These excerpts describe format/client discovery mechanics, not a canonical trusted third-party catalog.

## Official GitHub skill-management docs
- **Tier:** Primary platform documentation; full-page evidence saved separately at research/sources/gapfill-catalog-02-github-trust.md.
- **URL:** https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills
- **Snippet evidence:** gh skill supports discovery/installation from repositories; public preview subject to change; specifically recommends preview and says GitHub does not verify skills.
