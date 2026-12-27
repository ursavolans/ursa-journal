## Summary

<!-- What changed and why. -->

Closes #<number>  <!-- "Refs #<number>" if partly done. -->

OpenSpec change: <!-- its name, archived in this PR, or "none" for a fix or chore. -->

## Not done

<!-- What was left out and why, or "Nothing". -->

## How to verify

<!-- Steps. Say what was checked on real devices and what was emulated. -->

## Checklist

- [ ] `bun run check` and the relevant WebKit suites pass
- [ ] The OpenSpec change, if there is one, names its issue in `x-issue` and is archived in the last commit; `bun run check:specs:ci` passes in `platform/`
- [ ] Specifications in `docs/` describe the new behaviour, the text they replace is gone, and anything unbuilt is marked *Planned*
- [ ] The Status section of `AGENTS.md` is still true
- [ ] No secrets, real entries, personal details, third-party images or private discussion, here and in the text of this pull request
- [ ] The owner has seen the result
