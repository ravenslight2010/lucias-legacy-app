Source: https://docs.mergify.com/workflow/actions/update
Title: Update
Fetched: 2026-12-31T13:54:25.838Z

# Update

Update the pull request branch with its base branch.

* * *

The `update` action instructs Mergify to update the pull request branch with
its base branch.

![Mergify Branch Update](https://docs.mergify.com/_astro/update-branch.DBheDUtF_203uog.webp)

When this action is added to a rule, Mergify will update the pull request
branch with the latest changes from its base branch, if necessary. This is done
by merging the base branch into the pull request branch.

## Update requirements

[Section titled Update requirements](https://docs.mergify.com/workflow/actions/update/#update-requirements)

Whatever your conditions are, Mergify adds its own requirements before running
the action. A pull request is updated only when it is open, has no conflict, is
not in a merge queue
( [`queue-position = -1`](https://docs.mergify.com/configuration/conditions#attributes-list)), and is
behind its base branch (`#commits-behind > 0`).

## Fork pull requests

[Section titled Fork pull requests](https://docs.mergify.com/workflow/actions/update/#fork-pull-requests)

This action writes the pull request’s head branch, which on a pull request
opened from another repository is not yours. Mergify refuses to write it, and
says why on the check run, when the head repository does not descend from
yours, has been deleted, or is one it cannot read.

On a public repository, Mergify also needs the pull request’s author to have
ticked GitHub’s [“Allow edits from\
maintainers”](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork)
box, and the check run asks them to tick it. Setting
[`bot_account`](https://docs.mergify.com/configuration/data-types#bot-account) makes the box required
on a private repository too, unless that account owns the fork and opened
the pull request.

A queue that uses [in-place\
checks](https://docs.mergify.com/merge-queue/batches#in-place-checks-no-batch-prs) writes the head
branch too, and holds a pull request asking to be queued to the same
requirements, with the box required whatever your repository’s visibility, so
such a pull request is refused as it enters the queue rather than dequeued
later.

## Parameters

[Section titled Parameters](https://docs.mergify.com/workflow/actions/update/#parameters)

`bot_account`[Bot account](https://docs.mergify.com/configuration/data-types#bot-account) or `null`·default`null` [Link to bot_account](https://docs.mergify.com/workflow/actions/update/#update-action-model-bot_account)

Mergify can impersonate a GitHub user to update a pull request. If no `bot_account` is set, Mergify will update the pull request itself. The user account must have logged in to the Mergify dashboard at least once. It needs **write**, **maintain** or **admin** permission on the repository, unless it is the author of a pull request from a fork. On a pull request from a fork, Mergify only impersonates a user when edits from maintainers are allowed on it, or when that user owns the fork and opened the pull request.

## Examples

[Section titled Examples](https://docs.mergify.com/workflow/actions/update/#examples)

### Update when behind

[Section titled Update when behind](https://docs.mergify.com/workflow/actions/update/#update-when-behind)

You can ask Mergify to update your pull requests when they are a few commits
behind their base branch, for example:

.mergify.ymlyaml

```
pull_request_rules:

  - name: automatic update of pull requests that are more than 5 commits behind

    conditions:

      - base = main

      - "#commits-behind > 5"

    actions:

      update:
```

### Linear history

[Section titled Linear history](https://docs.mergify.com/workflow/actions/update/#linear-history)

As GitHub supports linear history in pull request settings, it is very handy to
use a rule to keep your pull requests up-to-date. As you do not want to trigger
your CI too often by always re-running it on every pull request (especially
when there is still work in progress), you can limit this action to labeled
pull requests.

.mergify.ymlyaml

```
pull_request_rules:

  - name: automatic update for pull requests marked as "keep-up-to-date"

    conditions:

      - -draft # filter-out draft PRs

      - label = keep-up-to-date

    actions:

      update:
```

When a pull request is not a draft, and has the label `keep-up-to-date`, it
will be automatically updated with its base branch.