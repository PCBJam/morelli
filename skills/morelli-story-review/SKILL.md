---
name: morelli-story-review
description: Turn Playwright story evidence into numbered screenshot overlays, plain-language step explanations, and a GitHub PR review summary for projects using Morelli. Use after a capture run or when updating an existing story review.
---

# Morelli story review

Write for the person deciding whether to merge. They should be able to describe what the user does, what they now see, and which part of the screen proves it.

## Gather the evidence

Read the project's story definitions or acceptance criteria, PR intent, and capture report. Use its existing story IDs, step IDs, categories, tags, and writing language. If the project has no story mapping, derive a draft from the actual test actions and label it as a draft. Preserve the distinction between consecutive actions in one journey and independent tests that each start fresh.

For a PR, pair the target branch at the tested base commit with the result of merging the proposed change onto that same commit. Staging is the target when the PR merges into staging. Record the target and candidate revisions, run IDs, and accepted baseline identifier when available. If either side is stale or missing, label the comparison incomplete. For local demonstrations, describe the two variants actually captured.

## Annotate the story

1. Match stories and ordered steps by stable ID and compare like-for-like browser, viewport, and state. Include unchanged steps that make the journey understandable. Classify new stories, changed steps, removed steps, and explanation-only edits explicitly. Only infer removal from complete evidence covering that story.
2. Inspect both screenshots at readable resolution. Identify meaningful visual changes and what triggered each one. Ground the *reason* in the PR, story criterion, or test assertion. When the reason is unknown, say what the image shows and leave the reason open.
3. Choose the smallest useful set of callouts. Use measured DOM rectangles or pixel-diff regions as candidates. The LLM chooses, combines, labels, and explains regions. For long pages, inspect viewport-height tiles and translate tile coordinates back to the full image. Record integer rectangles in original PNG pixels with an explicit image side. Use the target image for a removed control. Keep the source PNG intact so the overlay can be toggled.
4. Give each region a stable descriptive ID and a step-local display number. Write a short label for the bubble and one sentence for its linked note. Name the action, location and visible consequence when supported. For example, **“Reset restores the default color”** is appropriate only when the post-click step shows the restored swatch. A screenshot of a Reset button alone supports **“Reset is available beside the preview.”**
5. Check the image hash and dimensions, box bounds, numbering, step order and cited criteria. Inspect the crop under each box. Flag a claimed visual change with identical pixels and any meaningful changed region left unexplained. For added or removed screens, identify the available side. Where geometry cannot be verified, include the observation as text and flag the missing anchor. Run the project's annotation validator when available.

## Produce both review views

Use the installed Morelli story schema and project reporter when available. For installations that only accept screenshot runs, produce a **draft annotation sidecar** and a **draft PR summary**. Keep the sidecar separate from the v1 run marker and v3 baseline manifest. Write review artifacts to the requested output folder, or return them directly when no file output is requested.

The sidecar should carry the comparison identity, coverage, and stories. Each story has its stable ID, title and ordered steps. Each step references the images by hash and dimensions and carries its visual status, explanation status, and numbered regions. For each region include its ID, number, side, pixel rectangle `[x, y, width, height]`, label, note, and evidence reference. Carry forward existing region IDs across revisions when their meaning stays the same.

In the standalone Swatchbook example, edit `story-notes.json` using the measured anchors from `journeys.spec.js`. Run `./capture-pr.sh PR OUTPUT` to materialize the installed v1 format. The publisher stores `stories.json` beside `meta.json`, pins the two commit SHAs and images, and derives visual status from image hashes. Region order supplies the display numbers. The v1 viewer shows pixel changes and one-sided steps; explain an editorial-only change in the GitHub summary when applicable.

Generate the GitHub summary from those same annotations. Lead with the user-visible outcome, then list each affected story, its changed steps, and any missing evidence. Include a verified Morelli link to the candidate or step when available. A reviewer should understand the change in GitHub and be able to inspect its evidence in Morelli. Publishing the summary, promoting baselines, and approving a merge are separate actions that require authorization.
