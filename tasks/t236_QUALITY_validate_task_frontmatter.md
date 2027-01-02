---
id: t236
title: Validate task frontmatter at parse time with clear errors
status: Backlog
priority: P3
tags: [quality, parser, robustness]
ownerType: agent
created: 2026-07-25
order: 8
updated: 2026-09-05T09:16:18Z
category: QUALITY
rank: aA
---

# Validate task frontmatter at parse time

## Context

Task frontmatter is written by humans *and* by AI agents, then parsed with a
hand-rolled YAML subset. Today an unexpected shape is coerced or dropped silently
rather than reported — the failure mode is a field quietly disappearing, which is
the worst possible one for a file-over-app tool where the file is the database.

## Subtasks

- [ ] Define the frontmatter contract explicitly (which fields, which types,
      which are optional) in one place next to `src/lib/types.ts`
- [ ] Validate on parse and surface a precise, actionable message
      (`t42: "priority" must be one of P1-P4, got "high"`) instead of coercing
- [ ] Preserve unknown keys verbatim on round-trip — never drop what was not understood
- [ ] Surface validation failures in `kandown doctor` as a board-wide report
- [ ] Decide between a small hand-written validator and adding `zod`
      — the CLI bundle size argues for hand-written; note the decision in the task

## Notes

Source: `ameliorations_ideas_audit` §38. `zod` is not currently a dependency.

📖 **Related inconsistency to decide on while you are in the parser.**
`src/lib/parser.ts:213` and `:284` recognise subtask section headings in English
*and French only*:

```js
/^#{1,6}\s+(subtasks?|sous[- ]t[âa]ches?|crit[èe]res?)/i
```

kandown ships 48 locales, so accepting exactly one of them is arbitrary — either the
heading alias list should be driven by the locale catalogues, or it should be English
only. Left as-is for now because removing the French aliases would silently stop
parsing subtasks in any existing French task file. This is the last French text left
in the codebase outside the locale files, the native language names in the picker, and
`crème` / `Café Studio` in the Claude and Latte Macchiato theme metadata.
Related: the "preserve unknown lines verbatim" rule was also the recommended
mitigation for the old parser data-loss bug — worth keeping as an invariant with a
test in [[t227]].
