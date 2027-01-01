# Revert before merging

Temporary settings on branch `step2-app-reads-converter-1-13-8`. Each one points the app at this
branch's own `packs/` folder so the new workbooks load while testing. Put both back to the branch
the work is merging into (or its final name) before the merge, then delete this file.

| File | Setting | Testing value | Before merge |
|---|---|---|---|
| `js/packs.js` (line 22) | `GAMEPACKS_BRANCH` | `step2-app-reads-converter-1-13-8` | the merge target's branch name |
| `js/rules-viewer.js` (line 262) | `IMG_BASE` | `.../Rules_forge/step2-app-reads-converter-1-13-8/packs/` | same branch name in the URL |

Check: `grep -rn "step2-app-reads" js/` must return nothing after the revert.
