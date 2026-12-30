# AGENTS.md — Database Subsystem (`src/DB/`)

## Topological snapshot

- `DBManager.js` — public facade and compatibility proxies.
- `DBServices.js` — composition root for DB services and shared dependencies.
- `Bootstrap/` — initialization lifecycle, progress tracking, and the load plan (`DBLoadPlan.js` registers GRF `ez2streffect.bson` and `hateffectinfo.lub` entries into `EffectRegistry`).
- `Loaders/` — shared table readers, Lua runtime and alias handling.
- `Items/`, `Skills/`, `Status/`, `Jobs/`, `Map/`, `Monsters/`, `Pets/`, `Effects/` — game metadata, behavior tables, and `Effects/EffectRegistry.js` (central effect resolution authority).
- `*Const.js` files — stable numeric IDs and constants used across the client.
- `docs/Encoding.md` and `docs/LuaModuleResolution.md` — text decoding and Lua-backed table rules.
- `tests/db/` — regression tests for constants and mappings.

Instructions for working on `DBManager.js` and game data tables (`Effects/`, `Items/`, `Jobs/`, `Map/`, `Monsters/`, `Pets/`, `Skills/`, `Status/`, `Emotions.js`, `TownInfo.js`).

## Mandatory Prerequisites

- **Character encoding & text decoding (CRITICAL):** Read [`docs/Encoding.md`](../../docs/Encoding.md) (`Utils/CodepageManager.js`). Never assume UTF-8 or use `String.fromCharCode` / raw `TextDecoder` directly on GRF text tables.
- **Lua / `.lub` table loading:** Read [`docs/LuaModuleResolution.md`](../../docs/LuaModuleResolution.md) when working on Lua-backed tables (`itemInfo.lua`/`.lub`, `skilltreeview.lub`, etc.).

---

## Core DB Invariants

1. **Do Not Change Numeric Constants Without Explicit Justification:**
    - Numeric IDs in `src/DB/` (`JobConst.js`, `SkillConst.js`, `StatusConst.js`, `StatusProperty.js`, `EmotionsConst.js`, `EquipmentLocation.js`, `ItemType.js`, `WeaponType.js`, `EffectConst.js`, `PetMessageConst.js`) are pinned by regression tests in `tests/db/`.
    - Changing an existing numeric ID breaks server protocol compatibility unless intentionally updating to match an official kRO change.
2. **Respect the Text Encoding Contract (`docs/Encoding.md`):**
    - `Client.loadFile` / `FileManager` returns raw `Uint8Array` bytes.
    - User-facing text tables (item names/descriptions, messages, skill descriptions, town info) must decode bytes with `TextEncoding.decode(buffer, userCharpage)` (`useCharPage = true` in `loadTable`).
    - GRF filesystem paths and internal lookups use `'windows-1252'`.
    - Base64-encoded CSV tables (used in newer kRO clients) decode Base64 first, then UTF-8; plain-text tables are tab/line-separated.
3. **Preserve Skill Tree Merging (`src/DB/Skills/SkillTreeMerge.js`):**
    - `SkillTreeMerge.js` merges client-supplied `skilltreeview.lub` layouts with the built-in `SkillTreeView.js` definitions (`resetSkillTree`, `keepBuiltInSkills`). Preserve fallback behavior when client files are missing or partial.
4. **Central Effect Registry & Resolution Precedence (`src/DB/Effects/EffectRegistry.js`):**
    - `EffectRegistry` is the single resolution authority across static `EffectTable` rows, converted `CRagEffect` (`RAG`) / `CEffect` (`CEFFECT`) ports, GRF `ez2streffect.bson` (`registerEz2Effects`), and `hateffectinfo.lub` (`registerHatEffects` with base `2485`).
    - Keep `EffectRegistry.js` a **pure DB module** (imports only `Core/Configs.js`; never import `Renderer/`, `UI/`, `Engine/`, `Network/`, `Controls/`, or `Audio/`) so `tests/db/` stays compliant with CI test import boundaries.
    - Respect `ROConfig.ragEffects` modes (`'verified'` default, `'table'`, `'legacy'`, `'all'`/`'override'`): curated roBrowser rows in `TABLE_PRIORITY_IDS` or flagged `override: true` take precedence in `'verified'` mode; `SONG_IDS` (`277..294`) keep table/song-unit routing; `MAP_PROTECTED_IDS` (`974, 1025, 1039, 1073, 1146, 1412, 2343`) stay `CEFFECT` unless explicitly overridden on a row; non-visual stubs (`{ wav }`, `{}`, or `{ file }` without `type`, checked by `hasVisualRow`) never block `RAG`/`CEFFECT`.
    - Keep UI-only STR animations in named string keys (`ef_ui_enchant_*`, `ef_ui_grade_*`) rather than colliding numeric IDs shared with game effects (such as Windhawk traps `1874`, `1878`, `1882`).
5. **Known Incomplete Areas:**
    - The DB load plan and domain modules contain legacy TODOs and incomplete mappings for newer kRO content; verify callers before altering existing lookup return types.

---

## Subsystem Structure (`src/DB/`)

- `DBManager.js` — Public facade exposing initialization, status and compatibility lookups (`DB.getMessage()`, `DB.getItemInfo()`, `DB.formatMsgToHtml()`, `DB.INTERFACE_PATH`, etc.). It owns legacy mutable static fields whose data-property descriptors are public compatibility contracts.
- `DBServices.js` and `Bootstrap/` — Create the domain services, coordinate startup and register the version-dependent file loads.
- `Loaders/` — Shared TXT, CSV, XML, BSON and Lua loading primitives; domain-specific parsing remains with the domain.
- `Effects/` — `EffectConst.js`, `EffectRegistry.js` (mode normalization, static/port precedence, GRF `ez2str`/`hat` registration, `resolve`, `resolveMapKind`, `getRenderableRows`, `listEntries`), `EffectTable.js` (snapshots static rows via `initStaticTable` and registers `RAG`/`CEFFECT` ports via `registerClientPorts`), `Ez2EffectMerge.js`, `HatEffectLoader.js` (`getHatEffectIds`, `isHatEffect`), `WeatherEffect.js`, `EndureEffect.js` (effect 11's rows, motion in `Renderer/Effects/EndureSim.js`), `ArrowShowerEffects.js` (Arrow Shower's arrows to the cells around the target), `SoulStrikeEffect.js` (effect 15's rows, motion in `Renderer/Effects/SoulStrikeSim.js`).
- `Items/` — `EquipmentLocation.js`, `HatTable.js`, `ItemEffect.js`, `ItemRandomOptionTable.js`, `ItemTable.js`, `ItemType.js`, `RobeTable.js`, `ShieldTable.js`, `WeaponHitSoundTable.js`, `WeaponSoundTable.js`, `WeaponTable.js`, `WeaponTrailTable.js`, `WeaponType.js`, `WeaponTypeExpansion.js`.
- `Jobs/` — `AllMountTable.js`, `BabyTable.js`, `HairIndexTable.js`, `JobConst.js`, `JobHitSoundTable.js`, `JobNameTable.js`, `JobPropertyTable.js`, `MountTable.js`, `PalNameTable.js`, `RankingTypes.js`, `WeaponAction.js`, `WeaponJobTable.js`.
- `Map/` — `MapState.js`, `MapTable.js`, `PrivateAirship.js` (Private Airship start/end maps and payment items from `PrivateAirplane_True.lub`), `WorldMap.js`.
- `Monsters/` — `AttackEffectTable.js`, `MonsterNameTable.js`, `MonsterTable.js`, `ShadowTable.js`.
- `Pets/` — `PetAction.js`, `PetEmotionTable.js`, `PetFriendlyState.js`, `PetHungryState.js`, `PetIllustration.js`, `PetMessageConst.js`.
- `Skills/` — `CastAuraRule.js` (which skills get the element cast aura; 4th-job skills play only their own `castAuraEffectId` / `beginCastEffectId`), `SkillAction.js`, `SkillConst.js`, `SkillEffect.js`, `SkillInfo.js`, `SkillMotionEffect.js` (the caster's motion effect per skill damage packet: which effect, and when the client skips it; played by `EffectManager.spamSkillMotion`), `SkillTreeMerge.js`, `SkillTreeView.js`, `SkillUnit.js`, `SkillUnitConst.js`.
- `Status/` — `StatusConst.js`, `StatusEffectTable.js` (effects drawn on an actor while a status is on), `StatusInfo.js`, `StatusProperty.js`, `StatusState.js`.
- `Emotions.js`, `EmotionsConst.js`, `TownInfo.js`.

---

## Playbook: Change a DB Table or Mapping

1. Read [`docs/Encoding.md`](../../docs/Encoding.md) if the change touches string/table parsing.
2. Trace the data source (built-in JS table vs GRF `.txt`/`.xml`/`.lua`/`.lub`), `DBManager.js` loader, caching layer, and all engine/renderer/UI consumers.
3. Check whether the format or ID mapping varies by `PACKETVER` or client episode.
4. Preserve existing constant names and return structures expected by callers.
5. Run `npx vitest run tests/db/` and add/update tests in `tests/db/` (such as `tests/db/EffectRegistry.test.js`) for new or modified mappings. Note that `tests/db/Ez2StatusLoops.test.js` runs `EffectTable.js` in a VM sandbox and expects an `EffectRegistry` binding in its sandbox context.
