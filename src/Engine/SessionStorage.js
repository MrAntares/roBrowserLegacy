/**
 * Engine/SessionStorage.js
 *
 * Session Storage
 * Manage session variables
 *
 * @author Vincent Thibault
 */

/** @typedef {import('Renderer/Entity/Player.js').default} Player */
/** @typedef {import('Renderer/Entity/Entity.js').default} Entity */

export default {
	isTouchDevice: false,
	isRenewal: false,
	TouchTargeting: false,
	AutoTargeting: false,

	FreezeUI: false,

	AuthCode: 0,
	AID: 0,
	GID: 0,
	UserLevel: 0,
	Sex: 0,
	LangType: 0,
	ServerName: null,
	ratesInfo: null,

	/** @type {Player|Entity|null} The entity currently controlled by the client */
	Entity: null,

	AdminList: [],

	underAutoCounter: false,

	moveAction: null,

	// weight and max_weight now live on the player entity (Session.Entity)

	/**
	 * Player money, stored on the player entity.
	 * Kept here as an accessor for the many consumers reading it from the session.
	 */
	get zeny() {
		return this.Entity ? this.Entity.money : 0;
	},

	set zeny(value) {
		if (this.Entity) {
			this.Entity.money = value;
		}
	},

	/** @type {number} The bank's balance, as ZC_BANKING_CHECK and the deposits/withdrawals last told it */
	bankMoney: 0,

	/**
	 * Weight percentage at which the Basic Info window shows the weight in red.
	 * The server sends it with ZC 0x0ade; the official client keeps 50 until then.
	 */
	overWeightPercent: 50,

	petId: 0,
	pet: {},

	// The summoned elemental's GID, -1 for none (the client's session)
	elementalId: -1,

	hasParty: false,
	isPartyLeader: false,

	hasGuild: false,
	guildPermission: 0,
	guildName: '',
	isGuildMaster: false,
	guildOnlineCount: 0, // online member count, from ZC_GUILD_INFO

	Playing: false,
	isReplay: false,
	replayPaused: false,
	_replayPausedAt: 0,
	_replayPausedDuration: 0,
	hasCart: false,
	CartNum: 0,

	homCustomAI: false,
	merCustomAI: false,

	autoFollow: false,
	autoFollowTarget: null,

	noMove: false,
	noMoveStartTick: 0,

	ping: {
		pingTime: 0,
		pongTime: 0,
		returned: false,
		value: 0,
		syncRequestTick: 0,
		samples: [],
		averagePing: 0
	},

	_serverTick: 0,
	serverTimeOffset: 0,
	serverTimeAdjustCount: 0,
	serverTimeSyncCount: 0,
	serverTimeInitialized: false,

	/**
	 * Scene clock timestamp that freezes while a replay is paused and excludes
	 * elapsed pause time upon resume. Returns wallNow unchanged in live gameplay.
	 *
	 * @param {number} [wallNow=Date.now()]
	 * @returns {number}
	 */
	getReplayNow(wallNow = Date.now()) {
		if (!this.isReplay) {
			return wallNow;
		}
		if (this.replayPaused) {
			return this._replayPausedAt - this._replayPausedDuration;
		}
		return wallNow - this._replayPausedDuration;
	},

	/**
	 * Pause or resume the replay scene clock without dropping prior pause offsets.
	 *
	 * @param {boolean} paused
	 * @param {number} [wallNow=Date.now()]
	 */
	setReplayPaused(paused, wallNow = Date.now()) {
		if (paused) {
			if (!this.replayPaused) {
				this.replayPaused = true;
				this._replayPausedAt = wallNow;
			}
		} else if (this.replayPaused) {
			this._replayPausedDuration += Math.max(0, wallNow - this._replayPausedAt);
			this.replayPaused = false;
			this._replayPausedAt = 0;
		}
	},

	/**
	 * Reset replay clock state on exit or stop so live sessions use wall time.
	 */
	resetReplayClock() {
		this.isReplay = false;
		this.replayPaused = false;
		this._replayPausedAt = 0;
		this._replayPausedDuration = 0;
	},

	/**
	 * Synchronized server time in ms with the official 72ms interpolation buffer
	 * (matches the client).
	 *
	 * @param {number} [now=this.getReplayNow()]
	 * @returns {number}
	 */
	getServerTime(now = this.getReplayNow()) {
		if (!this.serverTimeInitialized) {
			return this._serverTick || now;
		}
		return (now - this.serverTimeOffset - 72) >>> 0;
	},

	/**
	 * Initialize server clock offset from an authoritative server timestamp
	 * (matches the client).
	 *
	 * @param {number} serverTime
	 * @param {number} [now=this.getReplayNow()]
	 * @returns {number}
	 */
	setServerTime(serverTime, now = this.getReplayNow()) {
		const offset = (now - serverTime) | 0;
		this.serverTimeOffset = offset;
		this.serverTimeAdjustCount = 0;
		this.serverTimeInitialized = true;
		this._serverTick = (now - offset - 72) >>> 0;
		return offset;
	},

	/**
	 * Smoothly synchronize local clock offset against an inbound server timestamp
	 * (matches the client).
	 *
	 * @param {number} serverTime
	 * @param {number} [now=this.getReplayNow()]
	 * @returns {number}
	 */
	syncServerTime(serverTime, now = this.getReplayNow()) {
		if (!this.serverTimeInitialized) {
			return this.setServerTime(serverTime, now);
		}
		const current = (now - this.serverTimeOffset - 72) >>> 0;
		const forwardDiff = (current + 72 - serverTime) | 0;
		if (forwardDiff < 0) {
			this.serverTimeOffset = (now - serverTime) | 0;
			this.serverTimeAdjustCount = 0;
			return this.serverTimeOffset;
		}

		const lagDiff = (current + 72 - (serverTime + 144)) | 0;
		if (lagDiff > 0) {
			if (++this.serverTimeAdjustCount < 4) {
				return (serverTime + 144) >>> 0;
			}
			this.serverTimeOffset = (now + 72 - current) | 0;
			this.serverTimeAdjustCount = 0;
			return this.serverTimeOffset;
		}

		this.serverTimeAdjustCount = 0;
		return (serverTime + 144) >>> 0;
	},

	/**
	 * Record a ping RTT sample (rolling 3-sample average, as the client does).
	 *
	 * @param {number} sample
	 * @returns {number}
	 */
	addPingSample(sample) {
		const samples = this.ping.samples;
		samples.push(Math.max(0, sample | 0));
		while (samples.length > 3) {
			samples.shift();
		}
		let sum = 0;
		for (let i = 0; i < samples.length; ++i) {
			sum += samples[i];
		}
		this.ping.averagePing = samples.length ? Math.floor(sum / samples.length) : 0;
		return this.ping.averagePing;
	},

	/**
	 * Reset clock synchronization state (e.g. on map-server reconnect).
	 */
	resetServerTime() {
		this._serverTick = 0;
		this.serverTimeOffset = 0;
		this.serverTimeAdjustCount = 0;
		this.serverTimeSyncCount = 0;
		this.serverTimeInitialized = false;
		this.ping.samples.length = 0;
		this.ping.averagePing = 0;
		this.ping.syncRequestTick = 0;
		this.clearRequestTimers();
	},

	/**
	 * Server-driven skill cooldown & global post-delay timers
	 * (matches the client's request timers).
	 * Global post-delay uses sentinel ID 0x241 (577), matching EFST_POSTDELAY.
	 */
	GLOBAL_POSTDELAY_ID: 0x241,
	SKILL_REQUEST_TOLERANCE_MS: 100,
	requestTimers: [],

	/**
	 * Register or update a skill cooldown timer.
	 *
	 * @param {number} skillId
	 * @param {number} delayMs
	 * @param {number} [now=Date.now()]
	 */
	setSkillDelay(skillId, delayMs, now = Date.now()) {
		const timers = this.requestTimers;
		const id = Number(skillId);
		if (!Number.isFinite(id)) {
			return;
		}
		const duration = Number(delayMs) || 0;
		if (duration <= 0) {
			for (let i = timers.length - 1; i >= 0; --i) {
				if (timers[i].id === id) {
					timers.splice(i, 1);
				}
			}
			return;
		}
		const end = now + duration;
		for (let i = 0; i < timers.length; ++i) {
			if (timers[i].id === id) {
				// Matches the desktop client:
				// overwrite existing timer for the same ID so cooldown reductions apply immediately.
				timers[i].end = end;
				timers[i].duration = duration;
				return;
			}
		}
		timers.push({ id, end, duration });
	},

	/**
	 * Register or update global skill after-cast post-delay (EFST_POSTDELAY -> ID 0x241).
	 *
	 * @param {number} delayMs
	 * @param {number} [now=Date.now()]
	 */
	setGlobalSkillDelay(delayMs, now = Date.now()) {
		this.setSkillDelay(this.GLOBAL_POSTDELAY_ID, delayMs, now);
	},

	/**
	 * Clear global skill after-cast post-delay timer.
	 */
	clearGlobalSkillDelay() {
		this.setSkillDelay(this.GLOBAL_POSTDELAY_ID, 0);
	},

	/**
	 * Clear all active skill cooldown timers.
	 */
	clearRequestTimers() {
		this.requestTimers.length = 0;
	},

	/**
	 * Check whether a skill request is ready to send, matching the desktop client
	 * with the official 100ms early-send tolerance (end - 100 > now).
	 *
	 * @param {number} skillId
	 * @param {number} [now=Date.now()]
	 * @returns {boolean}
	 */
	isRequestReady(skillId, now = Date.now()) {
		const timers = this.requestTimers;
		const id = Number(skillId);
		const globalId = this.GLOBAL_POSTDELAY_ID;
		const tolerance = this.SKILL_REQUEST_TOLERANCE_MS;
		let ready = true;

		for (let i = timers.length - 1; i >= 0; --i) {
			const record = timers[i];
			if (record.end <= now) {
				timers.splice(i, 1);
				continue;
			}
			if ((record.id === id || record.id === globalId) && record.end - tolerance > now) {
				ready = false;
			}
		}

		return ready;
	},

	get serverTick() {
		return this.getServerTime();
	},

	set serverTick(value) {
		this._serverTick = value;
	},

	mapState: {
		property: 0,
		type: 0,
		flag: 0,
		isPVPZone: false,
		isAgitZone: false,
		isPVP: false,
		isGVG: false,
		isSiege: false,
		isNoLockOn: false,
		showPVPCounter: false,
		showBFCounter: false,
		isBattleField: false
	},

	/** The player's team: our battleground team (ZC_BATTLEFIELD_NOTIFY_CAMPINFO) */
	battleTeam: 0,

	/** Battle chat: /battlechat sends what is typed to the battleground team */
	battleChat: false,

	/** Camera info: the camera info window is on (/viewpointvalue); kept until the page closes */
	showCameraInfo: false,

	requestCashShop: true,

	captchaGetIdOnEntityClick: false,
	captchaGetIdOnFloorClick: false,
	captchaGetIdOnFloorRange: 1,

	Achievement: {
		total_achievements: 0,
		total_points: 0,
		rank: 0,
		current_rank_points: 0,
		next_rank_points: 0,
		list: {}
	},

	/**
	 * Reset per-character and per-map-session state on logout, kick, disconnect, or character switch.
	 * Preserves account/server connection metadata (AID, AuthCode, ServerName, LangType, WebToken, isRenewal).
	 */
	resetCharacter() {
		this.Entity = null;
		this.Playing = false;
		this.FreezeUI = false;
		this.underAutoCounter = false;
		this.moveAction = null;
		this.bankMoney = 0;
		this.overWeightPercent = 50;
		this.petId = 0;
		this.pet = {};
		this.homunId = 0;
		this.mercId = 0;
		this.mercenaryId = 0;
		this.elementalId = -1;
		this.hasParty = false;
		this.isPartyLeader = false;
		this.hasGuild = false;
		this.guildPermission = 0;
		this.guildName = '';
		this.isGuildMaster = false;
		this.guildOnlineCount = 0;
		this.hasCart = false;
		this.CartNum = 0;
		this.autoFollow = false;
		this.autoFollowTarget = null;
		this.noMove = false;
		this.noMoveStartTick = 0;
		this.battleTeam = 0;
		this.battleChat = false;
		this.requestCashShop = true;
		this.captchaGetIdOnEntityClick = false;
		this.captchaGetIdOnFloorClick = false;
		this.captchaGetIdOnFloorRange = 1;
		this.Achievement = null;
		this.PCGoldTimer = null;

		this.mapState.property = 0;
		this.mapState.type = 0;
		this.mapState.flag = 0;
		this.mapState.isPVPZone = false;
		this.mapState.isAgitZone = false;
		this.mapState.isPVP = false;
		this.mapState.isGVG = false;
		this.mapState.isSiege = false;
		this.mapState.isNoLockOn = false;
		this.mapState.showPVPCounter = false;
		this.mapState.showBFCounter = false;
		this.mapState.isBattleField = false;
		this.mapState.isPKZone = false;
		this.mapState.isSiegeMode = false;
		this.mapState.isEventPVPMode = false;
		this.mapState.partyRestricted = false;

		this.resetServerTime();
	}
};
