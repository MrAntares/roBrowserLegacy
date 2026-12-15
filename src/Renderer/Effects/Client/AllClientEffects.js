/**
 * Renderer/Effects/Client/AllClientEffects.js
 *
 * Every hand-written class of the client's CEffect family, each module registering the ids it plays with the effect
 * lists (registerAllocator, ClientEffect.js): the skill and item effects here, and the map emitters of
 * Renderer/Effects/Emitter/ that are CEffect classes (EF_EMITTER, EF_ANIMATED_EMITTER, EF_SMOKE, EF_MAGIC_FLOOR,
 * EF_EVILS_PAW, EF_WIND_EFFECT). The effect lists have no class for an id until its module is loaded: the game loads
 * them all through ClientEffectRenderer.js, tests that spawn effects through this module.
 */

import './MaxLevelAura.js';
import './StrSkillEffects.js';
import './GroundRangeEffects.js';
import './ActorQuadEffects.js';
import './RingEffects.js';
import './SpriteEffects.js';
import './ShowEffect.js';
import './ResourceSwitcher.js';
import './StrStrikeEffects.js';
import './StrFieldEffects.js';
import './StrAttackEffects.js';
import './StrAreaEffects.js';
import './QuadSkillEffects.js';
import './SwirlSkillEffects.js';
import './ThrowAndGroundEffects.js';
import './Ez2ScreenEffect.js';
import './Ez2NamedEffect.js';
import '../Emitter/MapEmitter.js';
import '../Emitter/MapAnimatedEmitter.js';
import '../Emitter/MapSmoke.js';
import '../Emitter/MapMagicFloor.js';
import '../Emitter/MapEvilsPaw.js';
import '../Emitter/MapWind.js';
