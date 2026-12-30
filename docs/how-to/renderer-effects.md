# Renderer Effects & Central Registry

## Creating a New Renderer Effect

1. Create the effect module under `src/Renderer/Effects/` (with `.vs`/`.fs` shaders if needed).
2. Implement the static lifecycle hooks (`init(gl)`, `free(gl)`, `beforeRender(gl, modelView, projection, fog, tick)`, `afterRender(gl)`) and instance hooks (`init()`, `render(gl, tick)`, `free()`, and `reset()` if WebGL context restoration should reinitialize a live effect without removing it).
3. Register the effect in `src/Renderer/EffectManager.js` and map its rows in `src/DB/Effects/EffectTable.js`.
4. Avoid per-frame allocations in `render()` by reusing module-scoped typed arrays/matrices and pooling short-lived particles.
5. Add unit checks for any DB metadata in `tests/db/` (respecting the CI boundary: never import `Renderer/`, `Engine/`, or `UI/` in Vitest tests).

---

## Effect Resolution Architecture (`DB/Effects/EffectRegistry.js`)

All visual effect sources are resolved through a single authority, `src/DB/Effects/EffectRegistry.js`, which combines:

- **Static `EffectTable` entries** (`src/DB/Effects/EffectTable.js`, snapshotted via `initStaticTable`).
- **Ported client effects** (`CRagEffect` → `'RAG'`, `CEffect` → `'CEFFECT'`, registered via `registerClientPorts`).
- **Dynamic GRF effects** (`ez2streffect.bson` named & `10000+` IDs via `registerEz2Effects`; `hateffectinfo.lub` at `2485 + hatId` via `registerHatEffects` from `src/DB/Bootstrap/DBLoadPlan.js`).
- **Map `.rsw` effects** (`src/Renderer/Map/Effects.js` queries `EffectRegistry.resolveMapKind(id)` and `EffectRegistry.resolve(id)`).

### `ragEffects` Resolution Modes

Configured via `ROConfig.ragEffects` (default `'verified'`, normalized by `EffectRegistry.normalizeMode`):

| Mode | Behavior |
| --- | --- |
| `'verified'` (default) | Prioritizes verified `RAG` (`drawsVerified`) and `CEFFECT` ports over legacy table approximations, while preserving curated modern roBrowser implementations in `TABLE_PRIORITY_IDS` and rows with `override: true`. Silent `MATCHED_SILENT_IDS` activate only when no visual table row exists. |
| `'table'` | Prefers visual `EffectTable` rows; non-visual stubs still fall through to verified/silent client ports. |
| `'legacy'` | Prefers visual `EffectTable` rows; falls back to `CEFFECT` or verified `RAG` (skips `MATCHED_SILENT_IDS`). |
| `'all'` / `'override'` | Runs all converted `RAG` and `CEFFECT` ports (even unverified), except protected sets below. |

### Protected Sets & Precedence Rules

- **`SONG_IDS` (`277..294`):** Bard/Dancer songs always keep roBrowser's `EffectTable` / `SongEffectMode` routing.
- **`MAP_PROTECTED_IDS` (`974, 1025, 1039, 1073, 1146, 1412, 2343`):** Map `EffectTool` indexed IDs and `EF_MAP_CLOUD` (`1146`) remain on `CEFFECT` unless an `EffectTable` row explicitly sets `override: true`.
- **`TABLE_PRIORITY_IDS` & `override: true`:** Curated roBrowser effects (such as `HitEffects` `0..5`, Endure `11`, Soul Strike `15`, Magnum Break `17`, Cold Bolt `26`, Frost Diver `27`/`28`, Fire Bolt `31`, 4th-job cast shapes, First Aid `309`, Black Body `812`) win over `RAG`/`CEFFECT` in `'verified'` mode without needing to modify ported client code.
- **Non-visual stubs (`hasVisualRow`):** Sound-only (`{ wav }`), empty (`{}`), or incomplete (`{ file }` without `type`) rows never block `RAG` or `CEFFECT`.
- **UI-only STR animations:** `Enchant`, `EnchantGrade`, and `ItemReform` use named string keys (`ef_ui_enchant_*`, `ef_ui_grade_*`) rather than numeric IDs shared with game effects (such as Windhawk traps `1874`, `1878`, `1882`).

---

## Bridging Direct Callers & Fallbacks

- **Consumers consult `EffectRegistry`:** `EffectManager` (`spam`, `hasEffect`, `isClientEffect`, `SkillUnit`), `RagEffectEngine` (`spawnEffect`, `spawnClientEffect`), `EntityAura`, `Map/Effects.js`, `Sky.js`, `Engine/MapEngine/Skill.js` (`onSpiritSphere`), `EffectPreload.js` (`getRenderableRows`), `Enchant.js` (`getRenderableRows`), and `EffectViewer.js` (`listEntries`) all query `EffectRegistry`.
- **Message & lifetime contracts in `RagEffectEngine.js`:** When `spawnEffect` or `spawnClientEffect` redirects a non-client table entry, it queues `EffectManager.spam` in a microtask and returns a synchronous handle preserving:
  - `AM_SETPOS` (`spiritNum` for `[228, 504, 629, 833]`; `otherEntity`/`otherPosition` for aimed skills), `AM_SETCOUNT` (`hitCount`), and `AM_SET_DURATION` (`duration`/`castDuration` in `frames * 16`).
  - `SetLifeTime` / `effectLifetime`, `SetDelay`, and `SetRepeat`, plus `persistent: true` / `duration: -1` for ground units (`skillUnitId !== undefined`).
  - Actor tracking and removal via `_pendingTableSpawns` + `setActorEffectHooks` (`HasId`, `AM_DELETE_EFFECT`), and replay-aware scene timestamps via `EffectManager.getSceneTick()`.
  - Exception: `EF_BASH3D6` (`885`) launched without an `owner.entity` retains the positional `RAG` renderer (still gated by `MapPreferences.effect`) because its table callback requires `entity.animations`.
- **Fallbacks (`EffectManager.spamFallback`):** Legacy `EffectTable` rows underneath an active `RAG`/`CEFFECT` remain attached as `fallback`. If allocation fails or `RagEffectRenderer.render()` throws before its first successful draw (`_drewOnce`), `spamFallback` replays those rows using populated `Init` parameters.
- **WebGL context restoration:** `RagEffectRenderer` implements instance `reset()` (`ready = false; needInit = true`) separately from `free()` (`needCleanUp = true; ready = false`) so `EffectManager.reset` preserves active effects across context loss.
