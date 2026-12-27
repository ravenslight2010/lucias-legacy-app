# Search-only evidence snippets

Captured 2026-12-27. Snippets are discovery evidence, not a substitute for reviewing the full source.

## Search 1

- **Skills for enterprise - Claude Platform Docs** — https://platform.claude.com/docs/en/agents-and-tools/agent-skills/enterprise
  > ## Security review and vetting

Deploying Skills in an enterprise requires answering two distinct questions:

1. **Are Skills safe in general?** See the [security considerations](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#security-considerations) section in the overvi

- **A Trust Pipeline for Agent Skills | NVIDIA Skill Documentation** — https://docs.nvidia.com/skills/agent-skill-trust-pipeline
  > # A Trust Pipeline for Agent Skills and Plugins

> How scanning, evaluation, signing, and skill and plugin cards work together to make AI agent skills and plugins easier to review and safer to deploy.

AI agent skills package instructions, code, references, and assets into a format agents can reuse.

- **Skill Security Assessment Checklist - OWASP Foundation** — https://owasp.org/www-project-agentic-skills-top-10/checklist.html
  > # Skill Security Assessment Checklist

A practical checklist for evaluating AI agent skills against the [OWASP Agentic Skills Top 10](https://owasp.org/www-project-agentic-skills-top-10/README.md) . Use this during skill review, approval, and periodic reassessment.

> **How to use** : For each skill

- **Scan Agent Skills and Plugins Before Installation** — https://docs.nvidia.com/skills/scanning-agent-skills?trk=public_post_comment-text
  > # Scan Agent Skills and Plugins Before Installation

> Use SkillSpector to detect vulnerabilities, malicious patterns, and policy risks in AI agent skills and the skills bundled in plugins.

Agent skills can look harmless while still containing risky instructions, hidden metadata, overbroad permissi

- **Release Checklist | NVIDIA Skill Documentation** — https://docs.nvidia.com/skills/release-checklist
  > # Release Checklist

> A practical checklist for preparing an agent skill or plugin for enterprise review and publication.

Use this checklist when preparing a skill for review, publication, or internal deployment.

For an NVIDIA Verified Plugin, apply the [Before Scanning](#before-scanning) items t

## Search 2

- **A Trust Pipeline for Agent Skills | NVIDIA Skill Documentation** — https://docs.nvidia.com/skills/agent-skill-trust-pipeline
  > # A Trust Pipeline for Agent Skills and Plugins

> How scanning, evaluation, signing, and skill and plugin cards work together to make AI agent skills and plugins easier to review and safer to deploy.

AI agent skills package instructions, code, references, and assets into a format agents can reuse.

- **Scan Agent Skills Before Installation | NVIDIA Skill ...** — https://docs.nvidia.com/skills/scanning-agent-skills
  > SkillEvaluator uses SkillSpector for its Tier 1 security check. If you are preparing a skill for publication, see [Evaluate Agent Skills and Plugins Before Publication](/skills/evaluating-agent-skills). This page covers running the scanner directly when reviewing a skill before installation.

To sca

- **Release Checklist | NVIDIA Skill Documentation** — https://docs.nvidia.com/skills/release-checklist
  > * Scripts and references are necessary for the stated use case.
* Evaluation fixtures belong under `evals/` for Tier 3. Tier 1's SkillSpector scan excludes that tree by design, so do not thin fixtures to clear a broader standalone scan.

## Scanning and Evaluation

* Ship an evaluation task set at `

- **Verify Signed Agent Skills and Plugins** — https://docs.nvidia.com/skills/signing-agent-skills
  > NVIDIA Verified Plugins are signed the same way: one detached `plugin.oms.sig` covers the whole plugin directory.

NVIDIA has adopted the OpenSSF Model Signing format, also known as OMS, for detached skill signatures. OMS extends Sigstore-style bundles so verification can cover a directory tree inst

- **NVIDIA-Verified Agent Skills Provide Capability Governance for AI Agents | NVIDIA Technical Blog** — https://developer.nvidia.com/blog/nvidia-verified-agent-skills-provide-capability-governance-for-ai-agents
  > ## AI-Generated Summary

* [NVIDIA-verified agent skills](https://github.com/NVIDIA/skills) are portable instruction sets that teach AI agents how to use CUDA-X libraries, AI Blueprints, and platform tools correctly.
* Each verified skill is cataloged daily from the owning product team, scanned for 

## Search 3

- **AI Agent Security - OWASP Cheat Sheet Series** — https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html
  > 
# AI Agent Security Cheat Sheet [¶](#ai-agent-security-cheat-sheet)

## Introduction [¶](#introduction)

AI agents are autonomous systems powered by Large Language Models (LLMs) that can reason, plan, use tools, maintain memory, and take actions to accomplish goals. This expanded capability introdu

- **AST02 — Supply Chain Compromise | OWASP Foundation** — https://owasp.org/www-project-agentic-skills-top-10/ast02
  > # AST02 — Supply Chain Compromise

**Severity** : Critical  
**Platforms Affected** : All

## Description

Skill registries and distribution channels lack the provenance controls common in mature package ecosystems (npm, PyPI, Cargo). Attackers exploit this absence through coordinated mass uploads, 

- **Skill Security Assessment Checklist - OWASP Foundation** — https://owasp.org/www-project-agentic-skills-top-10/checklist.html
  > ## AST01 — Malicious Skills `Critical`

|\# |Check |Evidence to look for |
| --- | --- | --- |
|1\.1 |Has the skill been obtained from a verified, trusted source? |Publisher identity confirmed; not a typosquat of a known skill name |
|1\.2 |Has the skill passed behavioral security analysis (not just

- **LLM01:2026 Prompt Injection - OWASP Gen AI Security Project** — https://genai.owasp.org/llm2026/llm012026-prompt-injection
  > # LLM01:2026 Prompt Injection

A **prompt-injection vulnerability** occurs when input to a large language model (LLM), whether direct user input, retrieved content, tool output, image, audio, or video content, intermediate reasoning, or persistent memory, alters the model’s behavior in ways the appl

- **AST05 — Untrusted External Instructions | OWASP Foundation** — https://owasp.org/www-project-agentic-skills-top-10/ast05.html
  > [Join](https://owasp.glueup.com/organization/6727/memberships)

* [Main](#div-main)

# AST05 — Untrusted External Instructions

**Severity** : High  
**Platforms Affected** : All

## Description

Skills routinely reference external documentation — API references, SDK guides, schemas, runbooks — poin

## Search 4

- **“Do Not Mention This to the User”: Detecting and Understanding Malicious Agent Skills in the Wild** — https://www.usenix.org/system/files/usenixsecurity26-liu-yi.pdf
  > **Abstract**

LLM-based coding agents increasingly rely on third-party extensions called _skills_ , which bundle natural language in- structions and helper scripts that execute with full user privi- leges. Community registries have emerged to distribute these skills, but the security implications re

- **Exploring the Threat Landscape of Agent Skills** — http://research.snyk.io/blog/agent-skills-threat-landscape
  > Across the 3,984 skills we analyzed on clawhub.ai and skills.sh, we confirmed 76
malicious payloads, including credential theft, backdoor installation, and data
exfiltration. 13.4% of those skills (534) contain at least
one Critical-level security issue, and at least eight manually confirmed
malicio

- **Re-Assessing the Security of the Agent Skill Ecosystem** — https://research.snyk.io/blog/skill-analysis
  > Summary: We analyzed the 10,000 most popular skills on the major agent skill marketplaces, [skills.sh](https://skills.sh/) and [ClawHub](https://clawhub.ai/) . Our analysis finds multiple skills with covertly malicious instructions that impersonate trusted APIs to collect API keys, hide opaque binar

- **Skills for enterprise - Claude Platform Docs** — https://platform.claude.com/docs/en/agents-and-tools/agent-skills/enterprise
  > ## Security review and vetting

Deploying Skills in an enterprise requires answering two distinct questions:

1. **Are Skills safe in general?** See the [security considerations](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#security-considerations) section in the overvi

- **Skill Security Assessment Checklist - OWASP Foundation** — https://owasp.org/www-project-agentic-skills-top-10/checklist.html
  > ## AST01 — Malicious Skills `Critical`

|\# |Check |Evidence to look for |
| --- | --- | --- |
|1\.1 |Has the skill been obtained from a verified, trusted source? |Publisher identity confirmed; not a typosquat of a known skill name |
|1\.2 |Has the skill passed behavioral security analysis (not just
