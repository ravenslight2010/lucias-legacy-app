Source: https://www.git-town.com/commands/sync.html
Title: sync - Git Town 24.3
Fetched: 2026-12-31T13:54:21.029Z

# [git town sync](https://www.git-town.com/commands/sync.html\#git-town-sync)

```

git town sync [-a | --all] [--(no)-auto-resolve] [-d | --(no)-detached] [--dry-run] [--gone] [-h | --help] [--(non)-interactive] [-p | --prune] [--(no)-push] [-s | --stack] [-v | --verbose]
```

The _sync_ command (“synchronize this branch”) updates your local Git workspace
with what happened in the rest of the repository.

You can (and should) sync all branches many times per day without thinking about
it, even in the middle of ongoing work.
If a sync goes wrong, you can safely go back to the exact state you repo was in
before the sync by running  [git town undo](https://www.git-town.com/commands/undo).

- pulls and pushes updates from all parent branches and the tracking branch
- deletes branches whose tracking branch was deleted at the remote
  if they contain no unshipped changes
- removes commits of deleted branches from their descendent branches,
  unless when using the
  [merge sync strategy](https://www.git-town.com/preferences/sync-feature-strategy#merge).
- safely stashes away uncommitted changes and restores them when done
- does not pull, push, or merge depending on the configured
  [branch type](https://www.git-town.com/branch-types)

If the parent branch is not known,
Git Town looks for a pull/merge request for this branch
and uses its parent branch.
Otherwise it prompts you for the parent.

### [Sync frequently](https://www.git-town.com/commands/sync.html\#sync-frequently)

Merge conflicts are not fun and can break code.
Minimize them by making it a habit to sync your branches regularly
and frequently.
When properly configured,
`git town sync --all` can synchronize all your local branches the right way
without losing changes, even in edge cases.

If you don’t sync because:

- you don’t want to pull in new changes from the main branch:
  [sync detached](https://www.git-town.com/commands/sync#-d--detached--no-detached).
- you don’t want to increase pressure on your CI server:
  [sync without pushing](https://www.git-town.com/commands/sync#--push--no-push)
  or indicate in your commit messages to CI to skip test runs
  - [BitBucket](https://support.atlassian.com/bitbucket-cloud/kb/how-to-skip-triggering-an-automatic-pipeline-build-using-skip-ci-label)
  - [Gitea](https://docs.gitea.com/administration/config-cheat-sheet#actions-actions)
  - [GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs)
  - [GitLab](https://docs.gitlab.com/ci/pipelines/#skip-a-pipeline)
  - [Forgejo](https://forgejo.org/docs/latest/admin/config-cheat-sheet/#actions-actions)

### [Why does Git Town sometimes not sync the tracking or parent branch?](https://www.git-town.com/commands/sync.html\#why-does-git-town-sometimes-not-sync-the-tracking-or-parent-branch)

Git Town detects whether there are any changes that need to be synced,
and might skip unnecessary sync operations that wouldn’t produce any changes.

### [Why does Git Town sometimes update a local branch whose tracking branch was deleted before deleting it?](https://www.git-town.com/commands/sync.html\#why-does-git-town-sometimes-update-a-local-branch-whose-tracking-branch-was-deleted-before-deleting-it)

If a remote branch was deleted at the remote,
it is considered obsolete and `git town sync` will remove its local counterpart.
To guarantee that this doesn’t lose unshipped changes in the local branch,
`git town sync` needs to prove
that the branch to be deleted contains no unshipped changes.

The easiest way to prove that is
when the local branch was in sync with its tracking branch
before Git Town runs `git fetch`.
This is another reason to run `git town sync` regularly.

If a local shipped branch is not in sync with its tracking branch on your
machine, Git Town must check for unshipped local changes by diffing the branch
to delete against its parent branch.
Only branches with an empty diff can be deleted safely.
For this to work, Git Town needs to sync the branch first,
even if it’s going to be deleted right afterwards.

## [Options](https://www.git-town.com/commands/sync.html\#options)

#### [`-a`\ \ `--all`](https://www.git-town.com/commands/sync.html\#-a--all)

By default this command syncs only the current branch.
The `--all` aka `-a` parameter syncs all local branches.

#### [`--auto-resolve`\ \ `--no-auto-resolve`](https://www.git-town.com/commands/sync.html\#--auto-resolve--no-auto-resolve)

Disables automatic resolution of
[phantom merge conflicts](https://www.git-town.com/stacked-changes#avoid-phantom-conflicts).

#### [`-d`\ \ `--detached`\ \ `--no-detached`](https://www.git-town.com/commands/sync.html\#-d--detached--no-detached)

The `--detached` aka `-d` flag enables
[detached mode](https://www.git-town.com/preferences/detached) for the current command.
If detached mode is enabled through
[configuration data](https://www.git-town.com/preferences/detached), the `--no-detached` flag
disables detached mode for the current command.

In detached mode, feature branches don’t receive updates from the perennial
branch at the root of your branch hierarchy.
This can be useful in busy monorepos.

#### [`--dry-run`](https://www.git-town.com/commands/sync.html\#--dry-run)

Use the `--dry-run` flag to test-drive this command.
It prints the Git commands that would be run but doesn’t execute them.

#### [`--gone`](https://www.git-town.com/commands/sync.html\#--gone)

Sync all local branches whose tracking branch is gone.
This removes all local branches that were shipped or deleted at the remote.

#### [`-h`\ \ `--help`](https://www.git-town.com/commands/sync.html\#-h--help)

Display help for this command.

#### [`--interactive`\ \ `--non-interactive`](https://www.git-town.com/commands/sync.html\#--interactive--non-interactive)

Enables or disables [interactive](https://www.git-town.com/preferences/interactive) dialogs.

#### [`-p`\ \ `--prune`](https://www.git-town.com/commands/sync.html\#-p--prune)

The `--prune` aka `-p` flag removes (prunes) empty branches,
i.e. branches that effectively don’t make any changes.

#### [`--push`\ \ `--no-push`](https://www.git-town.com/commands/sync.html\#--push--no-push)

The `--push`/`--no-push` argument overrides the
[push-branches](https://www.git-town.com/preferences/push-branches) config setting.

#### [`-s`\ \ `--stack`](https://www.git-town.com/commands/sync.html\#-s--stack)

The `--stack` aka `-s` parameter syncs all branches in the stack
that the current branch belongs to.

#### [`-v`\ \ `--verbose`](https://www.git-town.com/commands/sync.html\#-v--verbose)

The `--verbose` aka `-v` flag prints all Git commands run under the hood to
determine the repository state.

## [Configuration](https://www.git-town.com/commands/sync.html\#configuration)

[sync-perennial-strategy](https://www.git-town.com/preferences/sync-perennial-strategy) configures
whether perennial branches merge their tracking branch or rebase against it.

[sync-feature-strategy](https://www.git-town.com/preferences/sync-feature-strategy) configures
whether feature branches merge their parent and tracking branches
or rebase against them.

If the repository contains a Git remote called `upstream`
and the [sync-upstream](https://www.git-town.com/preferences/sync-upstream) setting is enabled,
Git Town also pulls new commits from the upstream’s main branch.

[sync-tags](https://www.git-town.com/preferences/sync-tags) configures
whether Git Town syncs Git tags with the
[development remote](https://www.git-town.com/preferences/dev-remote).

## [See also](https://www.git-town.com/commands/sync.html\#see-also)

When you run into merge conflicts:

- [continue](https://www.git-town.com/commands/continue) allows you to resume the suspended Git Town command
  after you have resolved the merge conflicts by re-running the failed Git
  command
- [skip](https://www.git-town.com/commands/skip) ignores all remaining merge conflicts on the current branch
  and then continues the currently suspended Git Town command
- [undo](https://www.git-town.com/commands/undo) aborts the currently suspended Git Town command
  and undoes all the changes it did,
  bringing your Git repository back to the state it was
  before you ran the currently suspended Git Town command