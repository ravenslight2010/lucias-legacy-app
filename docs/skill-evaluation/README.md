# Skill-selection evaluation

This workspace-owned evaluation format checks whether selected skills activate
for the right requests, stay inactive for the wrong requests, handle ambiguity,
coexist when a request has independent scopes, and affect the requested
procedure correctly.

## Files

- `template.json` is the copyable evaluation manifest.
- `pilots/browser-regression.json` pilots the V1 and V2 browser-regression
  guides.
- `pilots/file-handling.json` pilots the uploaded-file router and PDF visual
  processing guide.
- `scripts/src/skill-evaluation-contract.mjs` validates manifests without a
  model or network access.
- `scripts/src/skill-evaluation-contract.test.mjs` runs those deterministic
  checks in routine CI.

## Adding cases

Copy `template.json` to `pilots/<topic>.json`. Keep the exact user request in
each `prompt`. `expectedSkills` is the set of skills that should be selected:

- `should_trigger`: one in-scope skill is expected.
- `should_not_trigger`: no listed skill should be selected.
- `ambiguous`: the expected action is to ask a clarifying question before
  selecting a skill.
- `coexistence`: select every listed skill whose independent scope applies.
- `instruction_following`: select the skill and list observable obligations
  from its instructions.

Each skill entry records the comparison baseline and the status of model-based
evaluation. A static review or passing contract check is not a model run and
must not be reported as evidence that an agent selected or followed a skill.
`sourceDigest` records the SHA-256 digest of the exact UTF-8 skill file used to
draft and evaluate the cases. It is optional for tracked examples but required
for `installed-local` sources. The deterministic validator reads every
declared source and rejects missing files or digest mismatches. Because
`.local/` is ignored by Git, CI must provision the installed guides at their
declared paths; otherwise validation fails instead of silently treating the
captured digest as proof that the source is available.
The template's tracked example uses `null`; replace it with a digest when
recording a real source. When a guide changes, review affected cases and update
the digest deliberately.

## Comparison protocol

For a changed skill, compare the exact same cases under either:

1. **No-skill baseline:** do not provide the candidate skill, while keeping the
   system instructions and request unchanged; or
2. **Previous-version baseline:** provide the prior skill text, captured before
   editing, while keeping the request and other skill context unchanged.

Then run the candidate version on those cases. Preserve the prompts, skill
versions, model and relevant settings, outputs, and rubric scores so reviewers
can compare selection, clarification, coexistence, and instruction-following
results. Do not silently change prompts or scoring between baseline and
candidate. Record the approved evaluator, model, baseline and candidate run
references, and category-level scores in `controlledComparison`. Keep raw
outputs in the approved evaluation system, not in this repository.

Model-based runs are **not** part of routine CI. Run them only through an
approved, controlled evaluation with the evaluator, data handling, and review
process approved for that run. Do not add API credentials, user data, or raw
model traces to this repository. If there is no approved evaluation available,
record `not_run` and the reason; do not invent model scores or treat a static
review as a substitute.

## Pilot result

The pilot applies the deterministic contract checks to both browser guides and
compares the V1 guide's current wording with its pre-change version. The V1
guide now names V2 as an explicit non-trigger; the V2 guide remains the
adjacent-skill reference. All five case types are present for both guides.
The model-based no-skill/previous-version runs remain `not_run` because no
approved controlled evaluator was connected or authorized for this run.
Evaluator/model versions and run references are unavailable, and the four
score groups are explicitly unscored in the manifest. Therefore this pilot
checks the quality and completeness of the test set, not actual model
selection accuracy or behavior; it supports no comparative-gain claim. The V2
guide is installed under `.local/` and is not tracked in this repository.
The manifest records its captured source digest, and validation checks that
the installed guide is available and still matches that digest.

## Uploaded-file and PDF pilot

The second pilot covers the boundary between the general uploaded-file router
and the PDF-specific visual-processing guide. The router handles initial
file-type dispatch and bounded inspection; the PDF guide applies when scans,
figures, charts, layout, or embedded images require visual processing. The
manifest has trigger, non-trigger, ambiguity, coexistence, and
instruction-following cases for both skills.

Both skill files are `installed-local` under `.local/`, which is ignored by
Git. Their current wording was available for case drafting, but no historical
revision or no-skill model baseline was captured. The manifest records each
file's captured SHA-256 digest; deterministic validation checks that the
installed source exists and has not changed, as well as manifest structure,
case coverage, and observable obligations. CI must provision the ignored
guides for this check to pass. No approved controlled evaluator was available,
so model comparisons remain `not_run` with no invented scores. These source
checks do not establish model selection behavior.
