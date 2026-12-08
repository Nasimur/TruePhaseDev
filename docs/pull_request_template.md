<!--
Thanks for contributing. See CONTRIBUTING.md for the full guidelines.
Never include real health data in this PR, its screenshots or its comments.
-->

## Linked issues

<!-- "Closes #N" only if this PR fully completes the issue on main; otherwise "Related to #N". -->

Closes #

## What changed and why

<!-- What a reviewer needs to know: the change, the reason, and anything surprising. -->

-

## Migration impact

<!-- Any Dexie schema change, and how existing records are preserved. See docs/DATA_MODEL.md. -->

- [ ] No schema change
- [ ] Schema change: added `version(n + 1)` without editing earlier versions, and tested an upgrade from the previous version

## Privacy impact

- [ ] No new stored field
- [ ] No new network request
- [ ] No new dependency that could make network requests
- [ ] Tests, fixtures and screenshots use synthetic data only

<!-- If any box is unticked, explain here and request a privacy review. -->

## Commands run

<!-- From frontend/ (the same checks CI runs). For research/ changes, list the Python commands instead. -->

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] Changed the service worker, offline behaviour or storage: also tested `npm run build && npm run preview` online, then offline

## Screenshots

<!-- For UI changes: mobile and desktop widths, with synthetic data. Delete this section otherwise. -->

| Mobile | Desktop |
| --- | --- |
|  |  |

## Known limitations

-

## Docs

- [ ] Updated the docs this change affects (README.md, PRIVACY.md, plan.md or docs/), or none were affected
