Source: https://code.visualstudio.com/docs/agents/reference/agent-skills-reference
Title: Agent Skills reference
Fetched: 2026-12-27T04:24:54.174Z

[🎬 Watch the VS Code session recordings from Microsoft Ignite.](https://ignite.microsoft.com/sessions?source=vsc-website-banner)

# Agent Skills reference

Use this reference for supported Agent Skill directories, `SKILL.md` frontmatter fields, forked subagent execution, and extension contributions in Visual Studio Code.

For step-by-step instructions to discover, create, invoke, and verify skills, see [Use Agent Skills in VS Code](https://code.visualstudio.com/docs/agent-customization/agent-skills).

## [Skill locations](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_skill-locations)

Store project skills in the repository when you want to share them with contributors. Store personal skills in your home directory to use them across workspaces. Each skill has its own directory containing `SKILL.md`.

The following table gives a supported project and personal location for each harness, not every directory it recognizes. The Agent Customizations editor offers creation locations for the selected harness.

| Harness | Skill directories |
| --- | --- |
| Copilot | Project: `.github/skills/`<br>Personal: `~/.copilot/skills/` |
| Anthropic Claude | Project: `.claude/skills/`<br>Personal: `~/.claude/skills/` |
| OpenAI Codex | Project: `.agents/skills/`<br>Personal: `~/.agents/skills/` |
| Local The Local harness is deprecated and will be removed in February 2027. Move your workflows to the Copilot harness before then. [Learn more about Local harness deprecation](https://code.visualstudio.com/docs/agents/run/move-to-copilot). | Project: `.github/skills/`<br>Personal: `~/.copilot/skills/` |

### [Codex](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_codex)

In addition to native `.agents/skills/` discovery, the built-in [OpenAI Codex integration](https://code.visualstudio.com/docs/agents/run/agent-harnesses#_codex) discovers workspace skills in `.github/skills/` before your first prompt, without additional skill-location configuration.

If skills in `.github/skills/` have duplicate names across workspace roots, the primary root takes precedence.

The Codex harness is disabled when [Copilot enterprise-managed settings apply](https://code.visualstudio.com/docs/enterprise/manage-ai-settings#_claude-and-codex-availability), unless your administrator explicitly permits it. Contact the IT team that deployed the settings to discuss access.

### [Local (Deprecated)](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_local-deprecated)

Local sessions also read project skills from `.claude/skills/` and `.agents/skills/`, and personal skills from `~/.claude/skills/` and `~/.agents/skills/`.

The deprecated
chat.agentSkillsLocations

setting adds other skill locations for Local sessions and remains available for compatibility. When another harness runs in VS Code, the editor forwards skills from these locations. Independent harness clients do not inherit this setting. To use these skills from native locations, [move them to supported locations](https://code.visualstudio.com/docs/agent-customization/migrate-customizations#_move-customizations-from-configured-locations).

### [Monorepos](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_monorepos)

If you open a subfolder of a monorepo, check the [parent repository discovery requirements](https://code.visualstudio.com/docs/agent-customization/overview#_use-customizations-in-a-monorepo) before storing skills above the open workspace folder.

## [SKILL.md file format](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_skillmd-file-format)

The `SKILL.md` file is a Markdown file with YAML frontmatter that defines the skill's metadata and behavior.

### [Header (required)](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_header-required)

The header is formatted as YAML frontmatter with the following fields:

| Field | Required | Description |
| --- | --- | --- |
| `name` | Yes | A unique identifier for the skill. Only lowercase letters, numbers, and hyphens are allowed (for example, `webapp-testing`). Do not use slashes, colons, dots, or namespace prefixes. Must match the parent directory name. Maximum 64 characters. Names with invalid characters cause the skill to silently fail to load. |
| `description` | Yes | A description of what the skill does **and when to use it**. Be specific about both capabilities and use cases to help Copilot decide when to load the skill. Maximum 1024 characters. |
| `argument-hint` | No | Hint text shown in the chat input field when the skill is invoked as a slash command. Helps users understand what additional information to provide (for example, `[test file] [options]`). |
| `user-invocable` | No | Controls whether the skill appears as a slash command in the chat menu. Defaults to `true`. Set to `false` to hide the skill from the `/` menu while still enabling the agent to load it automatically. |
| `disable-model-invocation` | No | Controls whether the agent can automatically load the skill based on relevance. Defaults to `false`. Set to `true` to require manual invocation through the `/` slash command only. |
| `context`**Forked skill context** is experimental and might change or be removed. | No | Controls how the skill is loaded. Defaults to inline (the skill's instructions are added to the parent agent's context). Set to `fork` to run the skill in a dedicated subagent context. See [Run a skill in a forked context](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference#_run-a-skill-in-a-forked-context). |


Important


When a skill is distributed through a [plugin](https://code.visualstudio.com/docs/agent-customization/agent-plugins), the plugin name is automatically used as a command prefix (for example, `/my-plugin:test-runner`). Do not manually add namespace prefixes to the skill `name` field. Using prefixes like `myorg/skillname` or `myorg:skillname` causes the skill to silently fail to load.

### [Body](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_body)

The skill body contains the instructions, guidelines, and examples that Copilot should follow when using this skill. Write clear, specific instructions that describe:

- What the skill helps accomplish
- When to use the skill
- Step-by-step procedures to follow
- Examples of the expected input and output
- References to any included scripts or resources

You can reference files by using Markdown links or the `#file:` syntax. For files within the skill directory, use paths relative to the `SKILL.md` file, such as `[test script](./test-template.js)`. To reference your environment user home folder, use `~`, or start a path with `~/`, such as `#file:~/skill-resources/test-template.js`. Use Unix-style `/` path separators to keep skills portable across operating systems.

### [Run a skill in a forked context](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_run-a-skill-in-a-forked-context)

By default, when VS Code loads a skill, the skill's instructions are added to the parent agent's context window. For large skills, or skills whose intermediate reasoning isn't relevant to the rest of your conversation, you can instead run the skill in a **forked context**. In a forked context, the skill executes in a dedicated subagent and only its final result is returned to the parent agent. This keeps your main conversation's context clean.

To run a skill in a forked context, set the `context` field in the `SKILL.md` frontmatter to `fork`:

```
---
name: review-pr
description: Review a pull request for code quality, style, and correctness. Use when asked to review a PR.
context: fork
---

# PR review

Follow these steps to review the pull request...
```

Use `context: fork` for skills that:

- Read many files or run lengthy investigations whose details don't need to stay in the main conversation
- Produce a focused result (such as a summary, a report, or a small set of edits) that the parent agent can act on directly
- Should not influence the parent agent's behavior beyond their final output


Note


To run a skill in a forked context, enable the
github.copilot.chat.skillTool.enabled

setting in VS Code.

## [Contribute skills from extensions](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_contribute-skills-from-extensions)

Extensions can contribute skills using the `chatSkills` contribution point in their `package.json`. The path must point to a directory that contains a `SKILL.md` file, following the [Agent Skills specification](https://agentskills.io/specification).

### [Required folder structure](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_required-folder-structure)

The skill directory must follow this structure:

```
extension-root/
└── skills/
    └── my-skill/           # Directory name must match the `name` field in SKILL.md
        └── SKILL.md         # Required
```

### [Register the skill in package.json](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_register-the-skill-in-packagejson)

Add the `chatSkills` contribution point in your extension's `package.json`. The `path` property must point to the corresponding `SKILL.md` file:

```
{
  "contributes": {
    "chatSkills": [
      {
        "path": "./skills/my-skill/SKILL.md"
      }
    ]
  }
}
```


Important


The `name` field in the `SKILL.md` frontmatter must match the parent directory name. For example, if the directory is `skills/my-skill/`, the `name` field must be `my-skill`. If the name does not match, the skill is not loaded.

The `SKILL.md` file follows the same format as [project and personal skills](https://code.visualstudio.com/docs/agent-customization/agent-skills#_create-a-skill). For example:

```
---
name: my-skill
description: Description of what the skill does and when to use it.
---

# My Skill

Detailed instructions for the skill...
```

## [Agent Skills standard](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_agent-skills-standard)

Agent Skills is an open standard that enables portability across different AI agents. Skills you create in VS Code work with multiple agents, including:

- **GitHub Copilot in VS Code**: Available in chat and agent mode
- **GitHub Copilot CLI**: Accessible when working in the terminal
- **GitHub Copilot app**: Available in the dedicated desktop experience
- **OpenAI Codex integration**: Discovers workspace skills in `.github/skills/` when using the [built-in Agent Host integration](https://code.visualstudio.com/docs/agents/run/agent-harnesses#_codex)

Learn more about the Agent Skills standard at [agentskills.io](https://agentskills.io/).

## [Related resources](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference\#_related-resources)

- [Use Agent Skills in VS Code](https://code.visualstudio.com/docs/agent-customization/agent-skills)
- [Agent plugin authoring reference](https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference)
- [Customize agents for your workflow](https://code.visualstudio.com/docs/agent-customization/overview)

## Help and support

### Still need help?

- [Ask the community](https://stackoverflow.com/questions/tagged/vscode)
- [Request features](https://github.com/microsoft/vscode/issues/new/choose)
- [Report issues](https://www.github.com/Microsoft/vscode/issues)

### Help us improve

12/15/2026

- [![RSS](https://code.visualstudio.com/assets/community/sidebar/rss.svg)RSS Feed](https://code.visualstudio.com/feed.xml)
- [![Stackoverflow](https://code.visualstudio.com/assets/community/sidebar/stackoverflow.svg)Ask questions](https://stackoverflow.com/questions/tagged/vscode)
- [![Twitter](https://code.visualstudio.com/assets/community/sidebar/twitter.svg)Follow @code](https://go.microsoft.com/fwlink/?LinkID=533687)
- [![GitHub](https://code.visualstudio.com/assets/community/sidebar/github.svg)Request features](https://github.com/microsoft/vscode/issues/new/choose)
- [![Issues](https://code.visualstudio.com/assets/community/sidebar/issue.svg)Report issues](https://www.github.com/microsoft/vscode/issues)
- [![YouTube](https://code.visualstudio.com/assets/community/sidebar/youtube.svg)Watch videos](https://www.youtube.com/channel/UCs5Y5_7XK8HLDX0SLNwkd3w)