# Agency project source inventory for 3 December 2026

This supplement to the [4 November inventory](agency-source-inventory-20261104.json) records the source used for the AP-00.3 owner register. The observation was made on 03 December 2026 at 15:08 UTC for [AP-00.1](https://github.com/KhademOHAli1/warpdrive/issues/736).

## Source selection

The public main head was [fa2aadfc](https://github.com/KhademOHAli1/warpdrive/commit/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9) (`fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9`, tree `5e3af01f2514f0eb4302ea7ec0c9209326260fcd`). The public Agency review branch was [3df742e8](https://github.com/KhademOHAli1/warpdrive/commit/3df742e80ba764e03d0974eb326b35a4c1860a3d) (`3df742e80ba764e03d0974eb326b35a4c1860a3d`, tree `4fbdf87871cfcbebc72b7dfb91c74ff1da52ac61`). The branch changes only `docs/agency-projects/current-native-scope.md` and `docs/agency-projects/owner-extension-contracts.md`. Main supplied the application source. The branch supplied the two documents under review.

The following named historical owner refs were queried on the same remote. A dash means the queried ref was absent. The November cuts remain available by SHA and were verified as ancestors of the selected main. Their original observations, including dirty paths, retain their recorded dates.

| Owner                    | Historical branch                    | Retained owner cut                                                                                    | Public branch head at this check |
| ------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------- | -------------------------------- |
| Privacy primary          | `codex/privacy-data-lifecycle`       | [65a579ee](https://github.com/KhademOHAli1/warpdrive/commit/65a579eec99755b587f33b97445374093d91e4ff) | —                                |
| Mail and regional        | `codex/local-integrations`           | [57f1bae2](https://github.com/KhademOHAli1/warpdrive/commit/57f1bae20563fdc3699d40e4e0c2b631be7e67ba) | —                                |
| Combined mail candidate  | `codex/mail-platform-candidate`      | [fe478340](https://github.com/KhademOHAli1/warpdrive/commit/fe4783403010c8b3cba5b744c4a9e483d298baf0) | —                                |
| Integration and workflow | `codex/integration-platform-preview` | [994cecd2](https://github.com/KhademOHAli1/warpdrive/commit/994cecd20a6e56afe4866022c6d2d765ac23af0a) | —                                |
| Calendar                 | `codex/calendar-workflows`           | [28031838](https://github.com/KhademOHAli1/warpdrive/commit/2803183809c646a063f78fe954c110adbb2f453f) | —                                |
| Settings UX              | `codex/settings-ux`                  | [ec9b3f89](https://github.com/KhademOHAli1/warpdrive/commit/ec9b3f8943e42736edc6713c099fd2ef14068d0a) | —                                |
| Sales                    | `codex/sales-platform-20261031`      | [f006b5a5](https://github.com/KhademOHAli1/warpdrive/commit/f006b5a5026449fd2bf792439b9149ba3517feb8) | —                                |

## Working copy exclusions

Only committed Git objects from the two selected revisions were used. Read-only Git status reported the following working-copy entries immediately before this supplement was written. Paths are relative to each checkout. Directory entries are reported at the level returned by Git. Their contents were excluded.

- **main** `?? .DS_Store`, `?? .github/.DS_Store`, `?? deploy/.DS_Store`, `?? docs-site/.DS_Store`, `?? docs-site/.docusaurus/`, `?? docs-site/build/`, `?? docs/.DS_Store`, `?? docs/development/.DS_Store`, `?? docs/development/preserved/.DS_Store`, `?? drizzle/.DS_Store`, `?? pitant-global-sales-intelligence/`, `?? public/.DS_Store`, `?? scripts/.DS_Store`, `?? src/.DS_Store`, `?? tools/.DS_Store`.
- **Agency** `?? .DS_Store`, `?? docs/.DS_Store`, `?? docs/development/.DS_Store`, `?? docs/development/preserved/.DS_Store`, `?? src/.DS_Store`.

Other mutable owner workspaces and ignored build outputs were outside source selection. The [preservation manifest](../development/preserved/2026-11-02/agency/manifest.json) and the November inventory identify the original archives and dirty-source exclusions.

## Ownership, ledgers and T00

- The [shared work agreement](https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/AGENTS.md) assigns each feature owner its module, helpers, UI and tests. Authorized feature owners independently validate their changes and integrate reviewed PRs. Local validation resources belong to the task that starts them. Peer services and previews remain with their owners. No service or preview was accessed, stopped or reconfigured for this inventory. The nine 2 November owner receipts remain dated observations.
- The [canonical migration journal](https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/drizzle/meta/_journal.json) ends at 0120. Installed, owner-private database ledgers were outside the source selection. This inventory opened zero database connections. The journal establishes source order only.
- Compared the [approved task register](https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/delivery/sources/agency/approved/TASKS.csv) and [execution register](https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/delivery/sources/agency/execution-2026-11-02/TASKS.live.csv). Both contain 96 unique tasks and the same 201 dependency edges. All dependencies resolve, the graph is acyclic, and all 96 acceptance flags in the historical execution snapshot are false. Current issue status belongs to GitHub.
- The eight preserved module manifests and the original source inventory remain the provenance for the historical cuts. Acceptance of an owner interface, a populated database upgrade, installation, or release requires evidence for that separate scope.
