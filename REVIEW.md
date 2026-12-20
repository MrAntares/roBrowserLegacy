# REVIEW.md — Code Review Guidelines

For architecture, conventions, and subsystem details, see [AGENTS.md](AGENTS.md), scoped `src/*/AGENTS.md` files.

---

## Review Priorities

### 🔴 Critical — Block the PR

| Area                                   | What to check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **DB Constants** (`src/DB/`)           | Changing numeric IDs (skills, jobs, items, status, emotions) breaks server compatibility. CI tests pin these values — if a constant test fails, the change is wrong unless intentionally updating to match a new kRO version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Packet structures** (`src/Network/`) | Any change to `PacketStructure.js`, `PacketVersions.js`, or `PacketLength.js` can break one of 23 supported packet versions. Verify the change targets the correct PACKETVER date range and doesn't affect others.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Binary parsers** (`src/Loaders/`)    | Offset/endianness errors in GRF, SPR, GAT, GND, RSW, RSM, GR2, TGA parsers corrupt game assets silently.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **No proprietary files**               | Game assets (GRF, SPR, BMP, BGM) must never be committed. Test fixtures must be synthetic (built in-memory).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Proprietary / derived code**         | Do not add code copied, translated or mechanically converted from decompiled, leaked or otherwise proprietary **client** sources, including output of decompilers or tools that transliterate such code. Signs: headers or comments naming a generator, a decompilation project, an original source path/class or a client build date; identifiers or structure carried over verbatim from compiled code. Removing or obfuscating such markers does not make the code acceptable — the structure itself is the evidence. Behavior may be reimplemented from in-game observation, public documentation, and public-license server emulators (rAthena, Hercules). Fail the review if any sign is present or the provenance of the logic cannot be explained. |
| **GC Hell Pressure**                   | Per-frame/per-entity allocation in hot paths: `new Array`, object literals (e.g. returning `{x, y, z}`), `.map`/`.filter`/spread, or string building inside `render`/`update`/`onEnterFrame` loops. Render code must reuse module-scoped scratchpads (`Float32Array`, `mat4`, `vec3`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Non-module-level cache**             | Cache/buffer/scratchpad allocated inside a function or per-instance when it could be module-scoped and reused. Exception: state that genuinely differs per instance (e.g. entity position).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Un-abstracted linear algebra**       | Deeply nested arithmetic chains or manual matrix element indexing (`x*m[0] + y*m[3] + z*m[6] + m[9]`) where `mat4`/`vec3` helpers from `Utils/gl-matrix.js` exist. The same expansion repeated across files is duplication — extract or use the helper.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Unreadable-to-humans**               | **Blocker.** Code a reviewer can't verify: unexplained magic numbers (e.g. `0.20000000298023224`, `table[1508 + i]`), SSA-style temporaries, opaque global/manager names (`g_xxx`, `XxxMgr`, `XxxWnd`, `CFoo`), C++-style method names (`MakeYRotation`) instead of JS idioms, or functions without clear domain intent. Request idiomatic JS, named constants, and a clear explanation of the behavior.                                                                                                                                                                                                                                                                                                                                                   |
| **Rewrites of working code**           | PRs replacing existing, working effects/renderers must justify the change and must not regress visuals or frame time. Very large PRs adding whole directories should be split into reviewable pieces. Exceptions: splitting monolithic files into focused modules, S.O.L.I.D.-driven restructuring, WebAssembly refactors with benchmark tests, and rewrites with a concrete justification (measurable perf gain, correctness fix, removal of dead/duplicated logic) are welcome — provided behavior and frame time are verified and the scope stays limited per PR. "The client does it this way" alone is not a justification.                                                                                                                           |
| **Fix scope**                          | A localized bug (e.g. one wrong message) should get a localized fix (fallback/override), not a redesign of a shared system.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Duplicated lookup tables**           | Two structures holding the same data keyed differently (e.g. `MsgStringTable` + `MsgStringNames`) when one table + a derived view would do. For readable IDs, use frozen named constants (`MSI.XXX`) indexing a single table — not a parallel name→value table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

> **Why these rules exist:** the official client is compiled C++, where sloppy code still runs fast. The same sloppy code in JavaScript is just slow — there is no compiler to save it. roBrowserLegacy is a 15+ year old project whose player base includes legacy PCs and entry-level phones (2–4 GB RAM); the game has to run on them too. These flags are not style pedantry — they are hardware requirements.

### 🟡 Important — Request changes

| Area                          | What to check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Alias sync**                | Path aliases are defined in `aliases.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Full path imports**         | Always request changes to use full path on import's instead of `./`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Function guards**           | Always request changes to guard callback invocations with `typeof fn === 'function'` instead of truthiness checks like `if (fn) fn()`. Truthy non-function values throw `TypeError`; `typeof` is explicit and more robust.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Entity mixins**             | Entity uses 17 composition mixins, not inheritance. Don't convert to class hierarchy — mixins are applied dynamically at runtime.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Global state**              | New `window.*` or `self.*` assignments are not allowed. Existing **file-local** globals (values attached to `window`/`self`/`globalThis` or otherwise leaked to global scope) should be removed when touching the file. **Not globals:** module-scoped `const` scratchpads/caches (e.g. preallocated `Float32Array`/`mat4`/`vec3` buffers reused per frame to avoid GC in render paths, and module-private GL resources like `_program`/`_buffer` in `src/Renderer/`) are an intentional performance pattern — do NOT flag them, and do not request moving them into an instance/state owner. **Exception:** `window._OBJ_DRAG_` is a shared cross-component drag-and-drop contract (written by ~20 source components, read by Equipment/SwitchEquip/SkillList drop targets) — do NOT remove it piecemeal. It must be migrated atomically across all producers and consumers in a dedicated PR, not as a side effect of unrelated changes. See "What NOT to Review". |
| **Vendors**                   | `src/Vendors/` is frozen. Never modify vendored files, Only add allowed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Shadow DOM (GUIComponent)** | Never use jQuery `.show()`/`.hide()` inside Shadow DOM. Never use `$el.closest('body')` — use `el.isConnected`. Global CSS doesn't penetrate shadow boundaries — add shared rules to `Common.css`. See `docs/UIComponent_to_GUIComponent.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **AGENTS.md**                 | Newer modules require registration in the appropriate scoped `src/*/AGENTS.md` (or [AGENTS.md](AGENTS.md)) topological map.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### 🟠 Flags — Always investigate

| Requirement              | Detail                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Never skip**           | When the Bug Catcher flags something as **Investigate**, always leave a comment — never silently skip.                |
| **Comment must include** | 1) What the flagged code does. 2) Whether it's a real issue or false positive. 3) If action is needed, suggest a fix. |

### 🟢 Nice to have — Always Suggest but don't block

| Area                   | What to check                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Modernize on touch** | Legacy patterns (`constructor functions`, `var`, string concatenation, etc.) should be modernized when the file is already being changed. See [docs/Architecture.md](docs/Architecture.md) for the conversion table.            |
| **Test coverage**      | Only Loaders, Utils, and DB Constants should include Vitest unit tests (placed in `tests/` mirroring `src/`). NEVER test UI, rendering, or network flows with Vitest. These require real in-game inspection; Vitest is not E2E. |

### ✅ No Issues Found

When no bugs are found, confirm explicitly that the PR was reviewed and no issues were identified. Don't just skip the review silently.

---

## DB / Lua runtime – concurrent execution

- `DB.lazyInit` NEVER runs in parallel. It is guarded by the `DB.startedLazyInit`
  flag in `src/Engine/LoginEngine.js` (`LoginEngine.init`).
- `DB.startedLazyInit` is released only in:
    - `DB.onReady` (load finished);
    - the `catch` block of `DB.lazyInit` (load failed);
    - `onLoginServerSelected` in `src/Engine/GameEngine.js`, which resets
      `DB.isLoaded` / `DB.startedLazyInit` to reload the DB for a different server.
      This reset is safe because the server list (`WinList`) is removed before
      `LoginEngine.init` is called, and it is only reachable again after the
      previous load has completed and the login screen was shown.
- While loading, only the `Background` screen is displayed (background image +
  progress bar). It has no buttons or any other interaction, so the player cannot
  go back to server selection or switch servers until loading completes.
- Pressing F5 reloads the whole page and wipes all JS state (Lua VMs, trackers,
  flags), so it does not cause concurrent execution either.
- Therefore, do NOT flag issues such as "switching servers during loading",
  "overlapping `startLua` calls", "a stale tracker invoking `DB.onReady`", or the
  absence of generation/invalidation counters in `src/DB/Loaders/LuaRuntime.js`
  and `src/DB/Bootstrap/DBBootstrap.js`.
- Only raise a concern if a PR:
    - adds a new code path that calls `DB.lazyInit` / `startLua` without going
      through the `DB.startedLazyInit` gate;
    - adds a new place that resets `DB.startedLazyInit` / `DB.isLoaded`;
    - makes `WinList` / `onLoginServerSelected` (or any interactive UI) reachable
      while a load is in progress;
    - removes or changes this gate.

---

## JavaScript Modernization Review Guidelines

When reviewing code check modernized the code are already changed when doing so is safe and behavior-preserving. Do **not** flag modernization outside of code changed.

| Older Pattern                            | Preferred Pattern                                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Callback `function(a, b) { ... }`        | `(a, b) => { ... }` **only** when lexical `this` is safe.                                          |
| String concatenation with variables      | Template literals (`` `${a}${b}` ``).                                                              |
| Constructor function + prototype methods | ES `class` and instance methods (except `Entity.js` mixins and `Entity.prototype` data whitelist). |
| Object-literal singleton methods         | Static `class` methods when safe and consistent with the module.                                   |
| `var x = obj.x \|\| defaultVal`          | `const` / `let` with destructuring defaults or explicit defaulting where semantics match.          |
| File-local global assignment             | Explicit ES module imports/exports after auditing all consumers.                                   |

**Critical `this` Caveat:** Arrow functions capture `this` lexically. Before converting callbacks, event handlers, asset/canvas loaders, or prototype methods, verify whether the caller invokes the function with dynamic `this` (`.call()` / `.apply()`). Keep a regular `function()` wherever dynamic binding is required.

---

## Deduplication JS into Factory Patterns Review Rules

When reviewing JS deduplication into a `FooCommon.js` factory pattern, hunt for
missing code, deduplication logic errors, and code injected outside of its
original version.

| Check                       | What to verify                                                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Component `name`**        | Each version keeps its exact original component name string — `UIManager`/`UIVersionManager` lookups depend on it.                      |
| **Preference keys**         | Every `Preferences.get(...)` key stays verbatim (per-version or shared, copied as-is). Renamed/merged keys reset or leak user settings. |
| **`versionInfo` mapping**   | PACKETVER→version mapping in the aggregator unchanged — a wrong map loads the wrong version for a client date.                          |
| **No shared mutable state** | Per-instance state lives inside `createFoo`, never at module scope shared across versions.                                              |
| **Flag minimalism**         | Each config flag maps to a real, pre-existing version difference — no invented/speculative options.                                     |
| **Faithful HTML/CSS**       | In-factory generated HTML matches legacy node-for-node (classes, ids, `data-*`, asset paths).                                           |
| **No behavior added**       | No new tabs/buttons/options; pre-existing bugs migrated 1:1 with a `// TODO`, not "fixed" here.                                         |

---

## WASM + JS fallback

Some "hot paths" have dual implementations: WASM embedded as Base64 (generated from eg:
`src/Loaders/wasm/*.wat`) and a JS fallback. E.g., `paletteConvert.wat` +
`SPR.switchToRGBA()` in `Sprite.js`.

When reviewing PRs that affect either implementation:

- [ ] If a `.wat` file is changed, has the corresponding Base64 in the `.js` file been
      regenerated? The two must never fall out of sync.
- [ ] If the JS fallback is changed (byte order, vertical flip, palette layout,
      buffer sizes), has the `.wat` file been updated to produce identical output?
- [ ] Both implementations must be bit-exact: the same input must yield the same
      output bytes. Request evidence (e.g., array comparison or a sprite screenshot).
- [ ] The fallback must remain functional if `WebAssembly` is unavailable or if
      instantiation fails—never assume that WASM is present.
- [ ] Do not introduce SIMD opcodes (`v128`, `i32x4`, `FD` prefix) without verifying
      support in the target engine; not all runtimes used in this project support SIMD.

#### If missing regenerated files for wasm, teach user how to do it manually.

---

## Testing

```bash
npm test          # Vitest — runs all tests in tests/**/*.test.js
```

- **Environment**: `jsdom` (browser globals `window`, `self` are available)
- **Canvas API** must be mocked for tests that touch `Texture.js` or any 2D context
- **All fixtures must be synthetic** — built in-memory from `ArrayBuffer`/`DataView`, no game files
- **DB constant tests are regression guards** — they pin numeric IDs so accidental changes are caught by CI
- **Node.js**: `>=22` required (`.nvmrc` pins Node 22; CI uses Node 24). Note: Node 25+ has experimental native `localStorage` on `globalThis` that can conflict with `jsdom`.

---

## CI Pipeline

Five workflows run on PRs/pushes to `master`:

| Workflow                | Trigger               | What it does                                                  |
| ----------------------- | --------------------- | ------------------------------------------------------------- |
| **build.yml**           | PR + push to `master` | `npm test` → `npm run build` → validates `dist/Web/` exists   |
| **lint.yml**            | PR                    | `npm run lint` (ESLint)                                       |
| **format.yml**          | PR                    | `npm run format:check` (Prettier, `continue-on-error: true`)  |
| **analysis_codeql.yml** | PR + push to `master` | CodeQL security analysis (skips `src/Vendors/`, docs, config) |
| **lintandformat.yml**   | push to `master` only | Auto-fixes lint+format and commits directly                   |

> **Note**: `format.yml` uses `continue-on-error: true` — it won't block the PR, but failures should still be fixed.  
> **Note**: `lintandformat.yml` auto-commits to `master` after merge. Don't be surprised by `"code-quality: auto lint + format"` commits.

Both `npm test` (Vitest) and `npm run build` (custom builder) resolve imports through the same alias set. If one passes and the other fails, check **alias sync** (see above).

---

## What NOT to Review

- Auto-generated files in `dist/` — build output, not committed
- `src/Vendors/` — frozen third-party code, excluded from lint
- Lock files (`package-lock.json`) — unless dependencies changed intentionally
- `window.electronAPI` in Electron files — platform requirement, not removable
- `docs/*.md` — reference/prose docs (skip), EXCEPT agent operational memory (`AGENTS.md`, `src/*/AGENTS.md`, `docs/Architecture.md`, `docs/UIComponent_to_GUIComponent*.md`, `docs/GUIComponent_Version_Dedup_Factory.md`) which is reviewed for correctness, not prose.
- `window._OBJ_DRAG_` — shared drag-and-drop state across ~20 source components (Inventory, Storage, Cart, Mail, SkillList, Equipment, ShortCut, etc.). The HTML5 DnD `dataTransfer` API can't read its payload during `dragover`, which is why this global exists. Don't flag it as removable global state in single-file PRs; it requires a coordinated migration (e.g. a shared `DragDropState` module).
- Module-scoped scratchpad buffers / caches in render code (`src/Renderer/**`) — these are deliberate per-frame allocation avoidance, not global state.

---

## PR Checklist (for authors)

- [ ] `npm run lint` passes (ESLint)
- [ ] `npm run format:check` passes (Prettier)
- [ ] `npm test` passes (Vitest)
- [ ] `npm run build` succeeds and `dist/Web/` is created
- [ ] No proprietary game files added (GRF, SPR, BMP, BGM)
- [ ] Path aliases synced in both `vite.config.js` and `applications/tools/builder-web.mjs`
- [ ] DB constant changes are intentional and documented in PR description
- [ ] Packet changes specify which PACKETVER date range is affected
- [ ] New loaders/utilities include tests in `tests/` mirroring `src/` structure
