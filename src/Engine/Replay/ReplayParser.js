/**
 * Engine/Replay/ReplayParser.js
 *
 * Ragnarok Online Replay Format (.rrf) Parser
 * Specification aligned with the decompiled Ragnarok Online client (Replay.cpp,
 * ClientState.cpp, GameMode.cpp, ItemInfo.cpp, MessengerMember.cpp,
 * RenewQuestMgr.cpp, NavigationRoute.cpp, ActorNameCache.cpp, UIWindowMgr.cpp).
 */

import BinaryReader from 'Utils/BinaryReader.js';
import ItemType from 'DB/Items/ItemType.js';
import EquipmentLocation from 'DB/Items/EquipmentLocation.js';
import {
	REPLAY_SIGNATURE_CLEAN,
	REPLAY_SIGNATURE_UNCLOSED,
	REPLAY_MAX_SECTIONS,
	ContainerType,
	ContainerTypeNames,
	ItemChunkKind,
	ItemRecordTag,
	MessengerMemberTag,
	ReplayOpCodes,
	ReplayOpCodeName,
	replayLog
} from 'Engine/Replay/ReplayTypes.js';

// 100 byte prefix string + 12 bytes of signature/key0/key1
const HEADER_BYTES = 112;
const DESCRIPTOR_BYTES = 10;
const DESCRIPTOR_COUNT = REPLAY_MAX_SECTIONS;

const _euckrDecoder = new TextDecoder('euc-kr');

function viewOf(uint8) {
	return new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
}

function readU8At(uint8, offset = 0) {
	return uint8 && uint8.byteLength > offset ? uint8[offset] : null;
}

function readI16At(uint8, offset = 0) {
	return uint8 && uint8.byteLength >= offset + 2 ? viewOf(uint8).getInt16(offset, true) : null;
}

function readU16At(uint8, offset = 0) {
	return uint8 && uint8.byteLength >= offset + 2 ? viewOf(uint8).getUint16(offset, true) : null;
}

function readI32At(uint8, offset = 0) {
	return uint8 && uint8.byteLength >= offset + 4 ? viewOf(uint8).getInt32(offset, true) : null;
}

function readU32At(uint8, offset = 0) {
	return uint8 && uint8.byteLength >= offset + 4 ? viewOf(uint8).getUint32(offset, true) : null;
}

function readI64At(uint8, offset = 0) {
	if (!uint8 || uint8.byteLength < offset + 8) {
		return null;
	}
	return Number(viewOf(uint8).getBigInt64(offset, true));
}

function readF32At(uint8, offset = 0) {
	return uint8 && uint8.byteLength >= offset + 4 ? viewOf(uint8).getFloat32(offset, true) : null;
}

function decodeEucKr(uint8) {
	if (!uint8 || uint8.byteLength === 0) {
		return '';
	}
	let length = 0;
	while (length < uint8.length && uint8[length] !== 0) {
		length++;
	}
	return _euckrDecoder.decode(uint8.subarray(0, length));
}

/**
 * Parses a stream of 6-byte ReplayTaggedRecordHeader entries ([int16 id, int32 bytes, payload]).
 *
 * @param {Uint8Array} uint8
 * @param {number} [maxBytes]
 * @returns {Array<{id: number, length: number, data: Uint8Array}>}
 */
function parseTlvStream(uint8, maxBytes = uint8.byteLength) {
	const entries = [];
	const limit = Math.min(maxBytes, uint8.byteLength);
	const view = viewOf(uint8);
	let ptr = 0;
	while (ptr + 6 <= limit) {
		const id = view.getInt16(ptr, true);
		const length = view.getInt32(ptr + 2, true);
		const dataStart = ptr + 6;
		const dataEnd = dataStart + length;
		if (length < 0 || dataEnd > limit) {
			break;
		}
		entries.push({ id, length, data: uint8.subarray(dataStart, dataEnd) });
		ptr = dataEnd;
	}
	return entries;
}

function buildTagMap(chunks) {
	const map = new Map();
	for (const chunk of chunks) {
		map.set(chunk.id, chunk.data);
	}
	return map;
}

export default class ReplayParser {
	constructor(fileBuffer) {
		this.fp = new BinaryReader(fileBuffer);
		this.header = {};
		this.containers = [];
		this.size = fileBuffer.byteLength;
	}

	parse() {
		this.readHeader();
		replayLog('[ReplayParser] Header parsed:', this.header);

		if (
			this.header.signature === REPLAY_SIGNATURE_CLEAN ||
			this.header.signature === REPLAY_SIGNATURE_UNCLOSED ||
			this.header.version === 5
		) {
			this.readContainersV5();
		} else {
			console.warn(
				`[ReplayParser] Unsupported version: ${this.header.version} (0x${this.header.signature.toString(16)})`
			);
		}

		return this.buildBuffers();
	}

	readHeader() {
		if (this.size < HEADER_BYTES) {
			throw new Error(`Replay file is truncated: ${this.size} bytes, expected at least ${HEADER_BYTES}`);
		}

		this.fp.seek(0, 0);

		// 100-byte header prefix string (e.g. "<< Ragnarok Replay File Version...")
		this.header.rawPrefix = this.fp.readBinaryString(100);

		// ReplayHeader first 12 bytes: signature (4B), key0 (4B), key1 (4B)
		const sigPos = this.fp.tell();
		const signature = this.fp.readULong();
		this.fp.seek(sigPos, 0);

		this.header.signature = signature;
		this.header.version = this.fp.readUByte();
		this.header.sig = this.fp.readBinaryString(3);

		const key0 = this.fp.readULong();
		const key1 = this.fp.readULong();
		this.header.key0 = key0;
		this.header.key1 = key1;

		this.header.recordedAt = {
			year: key0 & 0xffff,
			month: (key0 >>> 16) & 0xff,
			day: (key0 >>> 24) & 0xff,
			hour: (key1 >>> 8) & 0xff,
			minute: (key1 >>> 16) & 0xff,
			second: (key1 >>> 24) & 0xff
		};
		this.header.dateUnused = key1 & 0xff;
		this.header.date = this.header.recordedAt;
		this.keys = {
			k1: key0 >>> 5,
			k2: key1 >>> 3
		};
	}

	decryptChunk(data, size) {
		const out = new Uint8Array(data.length);
		out.set(data);

		const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
		const wordCount = Math.floor(size / 4);

		for (let cursor = 0; cursor < wordCount; cursor++) {
			const old = view.getInt32(cursor * 4, true);
			const xorVal = Math.imul(this.keys.k1 + cursor + 1, this.keys.k2);
			view.setInt32(cursor * 4, old ^ xorVal, true);
		}

		return out;
	}

	readContainersV5() {
		const tableOffset = HEADER_BYTES;
		const tableEnd = tableOffset + DESCRIPTOR_COUNT * DESCRIPTOR_BYTES;

		if (this.size < tableEnd) {
			throw new Error(`Replay descriptor table is truncated: ${this.size} bytes, expected at least ${tableEnd}`);
		}

		for (let i = 0; i < DESCRIPTOR_COUNT; i++) {
			this.fp.seek(tableOffset + i * DESCRIPTOR_BYTES, 0);
			const type = this.fp.readShort();
			const declaredLength = this.fp.readULong();
			const offset = this.fp.readULong();

			// Sentinel (sections[25].id = 111) or out-of-range id stops section table scan
			if (type < 0 || type > REPLAY_MAX_SECTIONS) {
				break;
			}

			let realLength = declaredLength;
			if (realLength === 0 && offset > 0) {
				realLength = this.size - offset;
			}

			const container = {
				type,
				declaredLength,
				offset,
				realLength,
				data: []
			};

			this.containers.push(container);

			if (offset === 0 && declaredLength === 0) {
				continue;
			}

			if (offset < 0 || offset >= this.size || realLength <= 0 || offset + realLength > this.size) {
				console.warn(
					`[ReplayParser] Skipping out of bounds container ${ContainerTypeNames[type] || type} at ${offset} (${realLength} bytes)`
				);
				continue;
			}

			this.fp.seek(offset, 0);
			const body = new Uint8Array(this.fp.buffer, this.fp.view.byteOffset + offset, realLength);

			if (type === ContainerType.PacketStream) {
				this.parsePacketStream(container, body);
			} else {
				this.parseGenericContainer(container, body, declaredLength);
			}
		}
	}

	parsePacketStream(container, body) {
		const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
		let ptr = 0;
		while (ptr + 10 <= body.byteLength) {
			const id = view.getInt32(ptr, true);
			const time = view.getInt32(ptr + 4, true);
			const length = view.getUint16(ptr + 8, true);
			const dataStart = ptr + 10;
			const dataEnd = dataStart + length;
			if (dataEnd > body.byteLength) {
				break;
			}
			const encrypted = body.subarray(dataStart, dataEnd);
			const decrypted = this.decryptChunk(encrypted, length);
			const packetId = decrypted.length >= 2 ? decrypted[0] | (decrypted[1] << 8) : 0;

			container.data.push({ id, time, length, data: decrypted, packetId });
			ptr = dataEnd;
		}
	}

	parseGenericContainer(container, body, declaredLength) {
		if (declaredLength <= 0) {
			return;
		}

		const decrypted = this.decryptChunk(body, declaredLength);
		container.data = parseTlvStream(decrypted, declaredLength);
	}

	buildBuffers() {
		const sessionBuffer = this.buildSessionBuffer();
		const statusBuffer = this.buildStatusBuffer();
		const itemsBuffer = this.buildItemsBuffer();
		const companionsBuffer = this.buildCompanionsBuffer();
		const petBuffer = companionsBuffer.pet;
		const homunBuffer = companionsBuffer.homunculus;
		const mercenaryBuffer = companionsBuffer.mercenary;
		const elementalBuffer = companionsBuffer.elemental;
		const efstListBuffer = this.buildEfstListBuffer();
		const hotkeysBuffer = this.buildHotkeysBuffer();
		const questsBuffer = this.buildQuestsBuffer();
		const groupAndFriendsBuffer = this.buildGroupAndFriendsBuffer();
		const memorialDungeonBuffer = this.buildMemorialDungeonBuffer();
		const entryQueueBuffer = this.buildEntryQueueBuffer();
		const shopsBuffer = this.buildShopsBuffer();
		const navigationBuffer = this.buildNavigationBuffer();
		const nameCardBuffer = this.buildNameCardBuffer();
		const openWindowsBuffer = this.buildOpenWindowsBuffer();
		const windowDragAllBuffer = this.buildWindowDragAllBuffer();
		const initialActors = this.buildInitialActors();

		// Merge status & companions into sessionBuffer
		Object.assign(sessionBuffer, statusBuffer);
		if (petBuffer) {
			sessionBuffer.pet = petBuffer;
		}
		if (homunBuffer) {
			sessionBuffer.homun = homunBuffer;
		}
		if (mercenaryBuffer) {
			sessionBuffer.mercenary = mercenaryBuffer;
		}
		if (elementalBuffer) {
			sessionBuffer.elemental = elementalBuffer;
		}
		if (questsBuffer.isOnQuest !== undefined) {
			sessionBuffer.isOnQuest = questsBuffer.isOnQuest;
		}

		// Initial network packets from sections 15 (excluding custom tags 218/401), 16, and 17.
		// Section 14 is Shops (BuildShopReplayRecords), NOT network packets.
		const initialBuffer = [];
		if (initialActors.packets.length > 0) {
			initialBuffer.push({
				type: ContainerType.InitialEntities,
				typeName: ContainerTypeNames[ContainerType.InitialEntities],
				chunks: initialActors.packets
			});
			replayLog(`[Replay] Loaded InitialEntities (15): ${initialActors.packets.length} packets`);
		}

		for (const type of [ContainerType.InitialFloorItems, ContainerType.SkillGroundUnits]) {
			const container = this.containers.find(c => c.type === type);
			if (!container || container.data.length === 0) {
				continue;
			}
			const typeName = ContainerTypeNames[type] || `Unknown(${type})`;
			const chunks = container.data
				.filter(
					chunk => chunk.data && chunk.data.byteLength >= 2 && (chunk.data[0] | (chunk.data[1] << 8)) !== 0
				)
				.map(chunk => chunk.data);

			if (chunks.length > 0) {
				initialBuffer.push({ type, typeName, chunks });
				replayLog(`[Replay] Loaded ${typeName} (${type}): ${chunks.length} packets`);
			}
		}

		const packetStreamContainer = this.containers.find(c => c.type === ContainerType.PacketStream);
		let packetStreamBuffer = packetStreamContainer ? packetStreamContainer.data : [];

		// If cleanly closed and header packetCount matches or is smaller than parsed count, trim trailing padding
		if (
			this.header.signature === REPLAY_SIGNATURE_CLEAN &&
			sessionBuffer.tailMagic === REPLAY_SIGNATURE_CLEAN &&
			sessionBuffer.packetCount > 0 &&
			packetStreamBuffer.length > sessionBuffer.packetCount
		) {
			packetStreamBuffer = packetStreamBuffer.slice(0, sessionBuffer.packetCount);
		}
		replayLog(`[Replay] Packet stream loaded: ${packetStreamBuffer.length} chunks`);

		// Determine true duration in ms (if unclosed, prefer LastRecordTick per Replay::ParseMetadata)
		let lastPacketTime = 0;
		if (packetStreamBuffer.length > 0) {
			lastPacketTime = packetStreamBuffer[packetStreamBuffer.length - 1].time || 0;
		}
		const isUnclosed = sessionBuffer.tailMagic !== undefined && this.header.signature !== sessionBuffer.tailMagic;
		const durationMs = isUnclosed
			? lastPacketTime || sessionBuffer.durationMs || 0
			: Math.max(sessionBuffer.durationMs || 0, lastPacketTime);
		sessionBuffer.durationMs = durationMs;

		return {
			header: this.header,
			sessionBuffer,
			itemsBuffer,
			companionsBuffer,
			petBuffer,
			homunBuffer,
			mercenaryBuffer,
			elementalBuffer,
			statusBuffer,
			efstListBuffer,
			hotkeysBuffer,
			questsBuffer,
			groupAndFriendsBuffer,
			memorialDungeonBuffer,
			entryQueueBuffer,
			shopsBuffer,
			navigationBuffer,
			nameCardBuffer,
			actorNamesBuffer: nameCardBuffer,
			openWindowsBuffer,
			windowDragAllBuffer,
			standingPcs: initialActors.standingPcs,
			actorStatusChanges: initialActors.actorStatusChanges,
			initialBuffer,
			packetStreamBuffer,
			durationMs
		};
	}

	buildSessionBuffer() {
		const buf = {};

		// Container 2: ReplayData
		const replayData = this.containers.find(c => c.type === ContainerType.ReplayData);
		if (replayData) {
			const tags = buildTagMap(replayData.data);

			const sexVal =
				readI32At(tags.get(ReplayOpCodes.SessionSyncValue)) ??
				readU8At(tags.get(ReplayOpCodes.SessionSyncValue));
			if (sexVal !== null) {
				buf.sex = sexVal === 0 || sexVal === 1 ? sexVal : 0;
			}

			let name = decodeEucKr(tags.get(ReplayOpCodes.Charactername));
			if (!name && replayData.data.length > 4 && replayData.data[4].data?.byteLength > 0) {
				name = decodeEucKr(replayData.data[4].data);
			}
			if (name) {
				buf.characterName = name;
			}

			let mapName = decodeEucKr(tags.get(ReplayOpCodes.Mapname));
			if (!mapName && replayData.data.length > 5 && replayData.data[5].data?.byteLength > 0) {
				mapName = decodeEucKr(replayData.data[5].data);
			}
			if (mapName) {
				if (!mapName.endsWith('.rsw')) {
					mapName += '.rsw';
				}
				buf.mapName = mapName;
			}

			const gx = readI32At(tags.get(ReplayOpCodes.PosX));
			if (gx !== null) {
				buf.startX = gx;
			}

			const gy = readI32At(tags.get(ReplayOpCodes.PosY));
			if (gy !== null) {
				buf.startY = gy;
			}

			const dir = readI32At(tags.get(ReplayOpCodes.Direction)) ?? readU8At(tags.get(ReplayOpCodes.Direction));
			if (dir !== null) {
				buf.startDir = dir;
			}

			const lengthMs = readI32At(tags.get(ReplayOpCodes.TotalTimeMs));
			if (lengthMs !== null) {
				buf.durationMs = lengthMs;
			}

			const tailMagic = readU32At(tags.get(ReplayOpCodes.TailMagic));
			if (tailMagic !== null) {
				buf.tailMagic = tailMagic;
			}

			const service = readI32At(tags.get(ReplayOpCodes.Service)) ?? readU8At(tags.get(ReplayOpCodes.Service));
			if (service !== null) {
				buf.service = service;
			}

			const serviceType =
				readI32At(tags.get(ReplayOpCodes.ServiceType)) ?? readU8At(tags.get(ReplayOpCodes.ServiceType));
			if (serviceType !== null) {
				buf.serviceType = serviceType;
				buf.serverType = serviceType;
			}

			const accountId =
				readI32At(tags.get(ReplayOpCodes.AccountId)) ?? readU8At(tags.get(ReplayOpCodes.AccountId));
			if (accountId !== null) {
				buf.mapPropertyId = accountId;
				buf.mapType = accountId;
			}

			const packetCount = readU32At(tags.get(ReplayOpCodes.PacketCount));
			if (packetCount !== null) {
				buf.packetCount = packetCount;
			}

			const endFileOffset = readU32At(tags.get(ReplayOpCodes.EndFileOffset));
			if (endFileOffset !== null) {
				buf.endFileOffset = endFileOffset;
			}

			const optionsRaw = tags.get(ReplayOpCodes.SaveUiOptions);
			if (optionsRaw && optionsRaw.byteLength > 0) {
				buf.options = Array.from(optionsRaw);
				buf.recordRestricted = optionsRaw.byteLength > 6 ? optionsRaw[6] !== 0 : true;
				buf.showItemSlots = optionsRaw.byteLength > 7 ? optionsRaw[7] !== 0 : true;
				buf.saveUiOptions = optionsRaw[0];
			}
		}

		// Container 3: Session / Character
		const sessionContainer = this.containers.find(c => c.type === ContainerType.Session);
		if (sessionContainer) {
			const tags = buildTagMap(sessionContainer.data);

			if (!buf.characterName) {
				const charName = decodeEucKr(tags.get(ReplayOpCodes.Charactername));
				if (charName) {
					buf.characterName = charName;
				}
			}

			const aid = readU32At(tags.get(ReplayOpCodes.Aid));
			if (aid !== null) {
				buf.AID = aid;
				buf.GID = aid;
			}

			const gid = readU32At(tags.get(ReplayOpCodes.Gid));
			if (gid !== null) {
				buf.GID = gid;
			}

			const value0 = readF32At(tags.get(ReplayOpCodes.Value0));
			if (value0 !== null) {
				buf.replayValue0 = value0;
			}

			const value1 = readF32At(tags.get(ReplayOpCodes.Value1));
			if (value1 !== null) {
				buf.replayValue1 = value1;
			}

			const job = readI32At(tags.get(ReplayOpCodes.Job));
			if (job !== null) {
				buf.job = job;
			}

			const expData = tags.get(ReplayOpCodes.Exp);
			const exp = readI64At(expData) ?? readU32At(expData);
			if (exp !== null) {
				buf.exp = exp;
			}

			const level = readI32At(tags.get(ReplayOpCodes.Level));
			if (level !== null) {
				buf.level = level;
				buf.clevel = level;
			}

			const statusPoint = readI32At(tags.get(ReplayOpCodes.JobPoint));
			if (statusPoint !== null) {
				buf.statusPoint = statusPoint;
				buf.jobPoint = statusPoint;
			}

			const nextExpData = tags.get(ReplayOpCodes.NextExp);
			const nextExp = readI64At(nextExpData) ?? readU32At(nextExpData);
			if (nextExp !== null) {
				buf.exp_next = nextExp;
			}

			const jobLevel = readI32At(tags.get(ReplayOpCodes.JobLevel));
			if (jobLevel !== null) {
				buf.joblevel = jobLevel;
			}

			const skillPoint = readI32At(tags.get(ReplayOpCodes.SkillPoint));
			if (skillPoint !== null) {
				buf.skillPoint = skillPoint;
			}

			const guildSkillPoint = readI32At(tags.get(ReplayOpCodes.GuildSkillPoint));
			if (guildSkillPoint !== null) {
				buf.guildSkillPoint = guildSkillPoint;
			}

			const homunSkillPoint = readI32At(tags.get(ReplayOpCodes.HomunSkillPoint));
			if (homunSkillPoint !== null) {
				buf.homunSkillPoint = homunSkillPoint;
			}

			const mercSkillPoint = readI32At(tags.get(ReplayOpCodes.MercenarySkillPoint));
			if (mercSkillPoint !== null) {
				buf.mercenarySkillPoint = mercSkillPoint;
			}

			// Base stats (1024..1029)
			const baseStatKeys = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
			for (let i = 0; i < baseStatKeys.length; i++) {
				const val = readI32At(tags.get(ReplayOpCodes.Str + i));
				if (val !== null) {
					buf[baseStatKeys[i]] = val;
				}
			}

			// Status point upgrade costs (1030..1035: STATUS_POINT_COST_0..5)
			const costKeys = ['strCost', 'agiCost', 'vitCost', 'intCost', 'dexCost', 'lukCost'];
			for (let i = 0; i < costKeys.length; i++) {
				const val = readI32At(tags.get(ReplayOpCodes.StatusPointCostStr + i));
				if (val !== null) {
					buf[costKeys[i]] = val;
				}
			}

			const intFieldMap = [
				[ReplayOpCodes.ASPD, 'aspd'],
				[ReplayOpCodes.AttackPower, 'atk'],
				[ReplayOpCodes.MDefPower, 'mdef'],
				[ReplayOpCodes.PlusASPD, 'plusAspd'],
				[ReplayOpCodes.ItemDefPower, 'def'],
				[ReplayOpCodes.PlusDefPower, 'plusDef'],
				[ReplayOpCodes.RefiningPower, 'refiningPower'],
				[ReplayOpCodes.MaxMattPower, 'maxMatk'],
				[ReplayOpCodes.MinMattPower, 'minMatk'],
				[ReplayOpCodes.PlusMDefPower, 'plusMdef'],
				[ReplayOpCodes.HitSuccessValue, 'hit'],
				[ReplayOpCodes.AvoidSuccessValue, 'flee'],
				[ReplayOpCodes.CriticalSuccessValue, 'crit'],
				[ReplayOpCodes.PlusAvoidSuccessValue, 'plusFlee'],
				[ReplayOpCodes.Money, 'money'],
				[ReplayOpCodes.Speed, 'speed'],
				[ReplayOpCodes.Honor, 'honor'],
				[ReplayOpCodes.NextJobExp, 'job_exp_next'],
				[ReplayOpCodes.JobExp, 'job_exp'],
				[ReplayOpCodes.Virtue, 'virtue'],
				[ReplayOpCodes.MonsterInfoEnabled, 'monsterInfoEnabled'],
				[ReplayOpCodes.ClientTimeOffset, 'clientTimeOffset'],
				[ReplayOpCodes.CharacterFlags, 'characterFlags'],
				[ReplayOpCodes.Head, 'head'],
				[ReplayOpCodes.Shield, 'shield'],
				[ReplayOpCodes.BodyStyle, 'bodyStyle'],
				[ReplayOpCodes.HeadPalette, 'headpalette'],
				[ReplayOpCodes.Accessory, 'accessory'],
				[ReplayOpCodes.Accessory2, 'accessory2'],
				[ReplayOpCodes.Accessory3, 'accessory3'],
				[ReplayOpCodes.BodyState, 'bodyState'],
				[ReplayOpCodes.HealthState, 'healthState'],
				[ReplayOpCodes.RobePalette, 'robe'],
				[ReplayOpCodes.VendingSlotCount, 'vendingSlotCount'],
				[ReplayOpCodes.BuyingStoreSlotCount, 'buyingStoreSlotCount'],
				[ReplayOpCodes.ChatTarget, 'chatTarget'],
				[ReplayOpCodes.ReplayValue, 'replayValue1093'],
				[ReplayOpCodes.PartyExpShare, 'partyExpShare'],
				[ReplayOpCodes.PartyItemCollect, 'partyItemCollect'],
				[ReplayOpCodes.PartyItemDistribute, 'partyItemDistribute'],
				[ReplayOpCodes.BodyCostume, 'bodyCostume'],
				[ReplayOpCodes.ExtraInventorySlots, 'extraInventorySlots']
			];

			for (const [code, key] of intFieldMap) {
				const val = readI32At(tags.get(code));
				if (val !== null) {
					buf[key] = val;
				}
			}

			if (buf.aspd !== undefined) {
				buf.attack_speed = buf.aspd;
			}
			// BodyStyle (1063) or BodyCostume (1100)
			if (buf.bodyStyle !== undefined) {
				buf.bodypalette = buf.bodyStyle;
			}

			const equipArrowIndex = readU16At(tags.get(ReplayOpCodes.EquipArrowIndex));
			if (equipArrowIndex !== null) {
				buf.equipArrowIndex = equipArrowIndex;
			}

			const weaponData = tags.get(ReplayOpCodes.Weapon);
			const weapon = readI64At(weaponData) ?? readI32At(weaponData);
			if (weapon !== null) {
				buf.weapon = weapon;
			}

			const jobFlags = readU32At(tags.get(ReplayOpCodes.JobFlags));
			if (jobFlags !== null) {
				buf.effectState = jobFlags;
				buf.option = jobFlags;
			}

			const equipViewLook = [];
			for (let i = 0; i < 9; i++) {
				const lookVal = readI32At(tags.get(ReplayOpCodes.EquipViewLook0 + i));
				if (lookVal !== null) {
					equipViewLook[i] = lookVal;
				}
			}
			if (equipViewLook.length > 0) {
				buf.equipViewLook = equipViewLook;
			}

			const equipViewName = decodeEucKr(tags.get(ReplayOpCodes.EquipViewName));
			if (equipViewName) {
				buf.equipViewName = equipViewName;
			}

			const playerTeam = readU8At(tags.get(ReplayOpCodes.PlayerTeam));
			if (playerTeam !== null) {
				buf.playerTeam = playerTeam;
			}

			const score1 = readI32At(tags.get(ReplayOpCodes.Score1));
			if (score1 !== null) {
				buf.score1 = score1;
			}
			const score2 = readI32At(tags.get(ReplayOpCodes.Score2));
			if (score2 !== null) {
				buf.score2 = score2;
			}

			const chatFont = readU8At(tags.get(ReplayOpCodes.ChatFont));
			if (chatFont !== null) {
				buf.chatFont = chatFont;
			}

			const storeTitle = decodeEucKr(tags.get(ReplayOpCodes.StoreTitle));
			if (storeTitle) {
				buf.storeTitle = storeTitle;
			}

			const showEmblem = readU8At(tags.get(ReplayOpCodes.ShowEmblem));
			if (showEmblem !== null) {
				buf.showEmblem = showEmblem !== 0;
			}

			const adoptionSkill = readU8At(tags.get(ReplayOpCodes.AdoptionSkillAvailable));
			if (adoptionSkill !== null) {
				buf.adoptionSkillAvailable = adoptionSkill !== 0;
			}

			const cartCurCount = readU16At(tags.get(ReplayOpCodes.CartCurCount));
			if (cartCurCount !== null) {
				buf.cartCurCount = cartCurCount;
			}
			const cartMaxCount = readU16At(tags.get(ReplayOpCodes.CartMaxCount));
			if (cartMaxCount !== null) {
				buf.cartMaxCount = cartMaxCount;
			}
			const cartCurWeight = readI32At(tags.get(ReplayOpCodes.CartCurWeight));
			if (cartCurWeight !== null) {
				buf.cartCurWeight = cartCurWeight;
			}
			const cartMaxWeight = readI32At(tags.get(ReplayOpCodes.CartMaxWeight));
			if (cartMaxWeight !== null) {
				buf.cartMaxWeight = cartMaxWeight;
			}

			// Cart capacity, not its content, tells whether the character owns a cart
			buf.hasCart = (buf.cartMaxCount || 0) > 0 || (buf.cartMaxWeight || 0) > 0;
		}

		return buf;
	}

	buildStatusBuffer() {
		const buf = {};
		const statusContainer = this.containers.find(c => c.type === ContainerType.Status);
		if (!statusContainer) {
			return buf;
		}

		const tags = buildTagMap(statusContainer.data);
		const intFields = [
			[ReplayOpCodes.BonusStr, 'str_bonus'],
			[ReplayOpCodes.BonusAgi, 'agi_bonus'],
			[ReplayOpCodes.BonusVit, 'vit_bonus'],
			[ReplayOpCodes.BonusInt, 'int_bonus'],
			[ReplayOpCodes.BonusDex, 'dex_bonus'],
			[ReplayOpCodes.BonusLuk, 'luk_bonus'],
			[ReplayOpCodes.StoreItemLimit, 'attackRange'],
			[ReplayOpCodes.CurWeight, 'weight'],
			[ReplayOpCodes.MaxWeight, 'max_weight'],
			[ReplayOpCodes.Hp, 'hp'],
			[ReplayOpCodes.MaxHp, 'maxHp'],
			[ReplayOpCodes.Sp, 'sp'],
			[ReplayOpCodes.MaxSp, 'maxSp'],
			[ReplayOpCodes.ProhibitionTarget, 'prohibitionTarget'],
			[ReplayOpCodes.QuitBlocked, 'quitBlocked'],
			[ReplayOpCodes.BattleChat, 'battleChat'],
			[ReplayOpCodes.QuitAllowed, 'quitAllowed'],
			[ReplayOpCodes.SessionFlag, 'sessionFlag'],
			[ReplayOpCodes.MadogearType, 'madogearType']
		];

		for (const [code, key] of intFields) {
			const val = readI32At(tags.get(code));
			if (val !== null) {
				buf[key] = val;
			}
		}

		const worldName = decodeEucKr(tags.get(ReplayOpCodes.WorldName));
		if (worldName) {
			buf.worldName = worldName;
		}

		return buf;
	}

	buildCompanionsBuffer() {
		const compContainer = this.containers.find(c => c.type === ContainerType.Companions);
		if (!compContainer) {
			return { pet: null, homunculus: null, mercenary: null, elemental: null };
		}

		const tags = buildTagMap(compContainer.data);

		// 1. Pet (5301..5310)
		let pet = null;
		const petAid = readU32At(tags.get(ReplayOpCodes.PetGid));
		if (petAid) {
			const name = decodeEucKr(tags.get(ReplayOpCodes.PetName));
			const viewRaw = readU32At(tags.get(ReplayOpCodes.PetJob)) ?? 0;
			const level = readI32At(tags.get(ReplayOpCodes.PetLevel)) ?? 1;
			const hunger = readI32At(tags.get(ReplayOpCodes.PetFullness)) ?? 0;
			const intimacy = readI32At(tags.get(ReplayOpCodes.PetRelation)) ?? 0;
			const accessory = readI32At(tags.get(ReplayOpCodes.PetAccessory)) ?? 0;
			const isNameModified =
				readI32At(tags.get(ReplayOpCodes.PetIsNameModified)) ??
				readU8At(tags.get(ReplayOpCodes.PetIsNameModified)) ??
				0;
			const eggIndex = readI32At(tags.get(ReplayOpCodes.PetEggIndex)) ?? 0;
			const oldFullness = readI32At(tags.get(ReplayOpCodes.PetOldFullness)) ?? 0;

			pet = {
				aid: petAid,
				name,
				szName: name,
				view: viewRaw === 0xffffffff ? -1 : viewRaw,
				job: viewRaw === 0xffffffff ? -1 : viewRaw,
				level,
				nLevel: level,
				hunger,
				nFullness: hunger,
				intimacy,
				nRelationship: intimacy,
				accessory,
				ITID: accessory,
				bModified: isNameModified,
				eggIndex,
				oldFullness
			};
		}

		// 2. Homunculus (5101..5134)
		let homunculus = null;
		const homunGid = readU32At(tags.get(ReplayOpCodes.HomunAid));
		if (homunGid) {
			const szName = decodeEucKr(tags.get(ReplayOpCodes.HomunName));
			const level = readI32At(tags.get(ReplayOpCodes.HomunLevel)) ?? 1;
			const fullness = readI32At(tags.get(ReplayOpCodes.HomunHunger)) ?? 0;
			const relation = readI32At(tags.get(ReplayOpCodes.HomunFriendly)) ?? 0;
			const expData = tags.get(ReplayOpCodes.HomunExp);
			const nextExpData = tags.get(ReplayOpCodes.HomunMaxExp);

			homunculus = {
				gid: homunGid,
				szName,
				name: szName,
				job: readI32At(tags.get(ReplayOpCodes.HomunJob)) ?? 0,
				nLevel: level,
				level,
				nFullness: fullness,
				hunger: fullness,
				maxHunger: readI32At(tags.get(ReplayOpCodes.HomunMaxHunger)) ?? 100,
				nRelationship: relation,
				intimacy: relation,
				hp: readI32At(tags.get(ReplayOpCodes.HomunHp)) ?? 0,
				maxHP: readI32At(tags.get(ReplayOpCodes.HomunMaxHp)) ?? 0,
				sp: readI32At(tags.get(ReplayOpCodes.HomunSp)) ?? 0,
				maxSP: readI32At(tags.get(ReplayOpCodes.HomunMaxSp)) ?? 0,
				atk: readI32At(tags.get(ReplayOpCodes.HomunStat0)) ?? 0,
				Matk: readI32At(tags.get(ReplayOpCodes.HomunStat1)) ?? 0,
				hit: readI32At(tags.get(ReplayOpCodes.HomunStat2)) ?? 0,
				critical: readI32At(tags.get(ReplayOpCodes.HomunStat3)) ?? 0,
				def: readI32At(tags.get(ReplayOpCodes.HomunStat4)) ?? 0,
				Mdef: readI32At(tags.get(ReplayOpCodes.HomunStat5)) ?? 0,
				flee: readI32At(tags.get(ReplayOpCodes.HomunStat6)) ?? 0,
				aspd: readI32At(tags.get(ReplayOpCodes.HomunStat7)) ?? 0,
				accessory: readI32At(tags.get(ReplayOpCodes.HomunAccessory)) ?? 0,
				exp: readI64At(expData) ?? readU32At(expData) ?? 0,
				maxEXP: readI64At(nextExpData) ?? readU32At(nextExpData) ?? 0,
				bModified: readI32At(tags.get(ReplayOpCodes.HomunNameModified)) ?? 0,
				enemyGid: readI32At(tags.get(ReplayOpCodes.HomunEnemyGid)) ?? 0,
				enemyX: readI32At(tags.get(ReplayOpCodes.HomunEnemyX)) ?? 0,
				enemyY: readI32At(tags.get(ReplayOpCodes.HomunEnemyY)) ?? 0,
				alive: readI32At(tags.get(ReplayOpCodes.HomunAlive)) ?? 0,
				traceAi: readI32At(tags.get(ReplayOpCodes.HomunTraceAi)) ?? 0,
				state: readI32At(tags.get(ReplayOpCodes.HomunActionState)) ?? 0,
				atkRange: readI32At(tags.get(ReplayOpCodes.HomunAttackRange)) ?? 0
			};
		}

		// 3. Mercenary (5201..5229)
		let mercenary = null;
		const mercGid = readU32At(tags.get(ReplayOpCodes.MercenaryAid));
		if (mercGid) {
			const name = decodeEucKr(tags.get(ReplayOpCodes.MercenaryName));
			const level = readI32At(tags.get(ReplayOpCodes.MercenaryLevel)) ?? 1;
			const expire = readU32At(tags.get(ReplayOpCodes.MercenaryExpiration)) ?? 0;
			const kills = readI32At(tags.get(ReplayOpCodes.MercenaryKills)) ?? 0;
			const loyalty = readI32At(tags.get(ReplayOpCodes.MercenaryLoyalty)) ?? 0;

			mercenary = {
				gid: mercGid,
				name,
				job: readI32At(tags.get(ReplayOpCodes.MercenaryClass)) ?? 0,
				class_: readI32At(tags.get(ReplayOpCodes.MercenaryClass)) ?? 0,
				level,
				hp: readI32At(tags.get(ReplayOpCodes.MercenaryHp)) ?? 0,
				maxHP: readI32At(tags.get(ReplayOpCodes.MercenaryMaxHp)) ?? 0,
				sp: readI32At(tags.get(ReplayOpCodes.MercenarySp)) ?? 0,
				maxSP: readI32At(tags.get(ReplayOpCodes.MercenaryMaxSp)) ?? 0,
				atk: readI32At(tags.get(ReplayOpCodes.MercenaryStat0)) ?? 0,
				Matk: readI32At(tags.get(ReplayOpCodes.MercenaryStat1)) ?? 0,
				hit: readI32At(tags.get(ReplayOpCodes.MercenaryStat2)) ?? 0,
				critical: readI32At(tags.get(ReplayOpCodes.MercenaryStat3)) ?? 0,
				def: readI32At(tags.get(ReplayOpCodes.MercenaryStat4)) ?? 0,
				Mdef: readI32At(tags.get(ReplayOpCodes.MercenaryStat5)) ?? 0,
				flee: readI32At(tags.get(ReplayOpCodes.MercenaryStat6)) ?? 0,
				aspd: readI32At(tags.get(ReplayOpCodes.MercenaryStat7)) ?? 0,
				ExpireDate: expire,
				remainTime: expire,
				faith: loyalty,
				loyalty,
				calls: readI32At(tags.get(ReplayOpCodes.MercenarySummons)) ?? 0,
				approval_monster_kill_counter: kills,
				killCount: kills,
				atkRange: readI32At(tags.get(ReplayOpCodes.MercenaryAttackRange)) ?? 0,
				alive: readI32At(tags.get(ReplayOpCodes.MercenaryAlive)) ?? 0,
				state: readI32At(tags.get(ReplayOpCodes.MercenaryActionState)) ?? 0
			};
		}

		// 4. Elemental (5401..5405)
		let elemental = null;
		const elemGid = readU32At(tags.get(ReplayOpCodes.ElementalGid));
		if (elemGid) {
			elemental = {
				gid: elemGid,
				hp: readI32At(tags.get(ReplayOpCodes.ElementalHp)) ?? 0,
				sp: readI32At(tags.get(ReplayOpCodes.ElementalSp)) ?? 0,
				maxHP: readI32At(tags.get(ReplayOpCodes.ElementalMaxHp)) ?? 0,
				maxSP: readI32At(tags.get(ReplayOpCodes.ElementalMaxSp)) ?? 0
			};
		}

		return { pet, homunculus, mercenary, elemental };
	}

	buildPetBuffer() {
		return this.buildCompanionsBuffer().pet;
	}

	buildHotkeysBuffer() {
		const hotkeysContainer = this.containers.find(c => c.type === ContainerType.Hotkeys);
		if (!hotkeysContainer) {
			return { slots: [], quickSlots: [], allSlots: [] };
		}

		const parseSlots = data => {
			if (!data || data.byteLength < 7) {
				return [];
			}
			const view = viewOf(data);
			const count = Math.floor(data.byteLength / 7);
			const list = [];
			for (let i = 0; i < count; i++) {
				const offset = i * 7;
				list.push({
					isSkill: view.getUint8(offset) === 1,
					ID: view.getUint32(offset + 1, true),
					count: view.getInt16(offset + 5, true)
				});
			}
			return list;
		};

		const tags = buildTagMap(hotkeysContainer.data);
		const slots = parseSlots(tags.get(ReplayOpCodes.HotkeyBar1));
		const quickSlots = parseSlots(tags.get(ReplayOpCodes.HotkeyQuickSlot));

		// Pad main bar to 36 entries when quickSlots exist so index 36/37 match QuickSlot.setList
		const allSlots = slots.slice();
		if (quickSlots.length > 0) {
			while (allSlots.length < 36) {
				allSlots.push({ isSkill: false, ID: 0, count: 0 });
			}
			allSlots.push(...quickSlots);
		}

		return { slots, quickSlots, allSlots };
	}

	buildQuestsBuffer() {
		const questsContainer = this.containers.find(c => c.type === ContainerType.Quests);
		const questFlagContainer = this.containers.find(c => c.type === ContainerType.QuestFlag);

		let isOnQuest = false;
		if (questFlagContainer) {
			const flagChunk = questFlagContainer.data.find(c => c.id === ReplayOpCodes.IsOnQuest);
			if (flagChunk && flagChunk.data.byteLength > 0) {
				isOnQuest = flagChunk.data[0] !== 0;
			}
		}

		let parameter = 0x18;
		const quests = [];
		if (questsContainer) {
			const tags = buildTagMap(questsContainer.data);
			const paramVal = readI32At(tags.get(ReplayOpCodes.QuestsParameter));
			if (paramVal !== null) {
				parameter = paramVal;
			}

			const ongoingData = tags.get(ReplayOpCodes.QuestsOngoing);
			if (ongoingData && ongoingData.byteLength >= 4) {
				const view = viewOf(ongoingData);
				const count = view.getUint32(0, true);
				const huntRecordSize = parameter === 0x33 ? 71 : 44;
				const huntNameLen = parameter === 0x33 ? 0x33 : 0x18;
				let offset = 4;

				for (let i = 0; i < count && offset + 24 <= ongoingData.byteLength; i++) {
					const questId = view.getUint32(offset, true);
					const active = ongoingData[offset + 4] !== 0;
					const huntCount = view.getInt16(offset + 6, true);
					const year = view.getInt16(offset + 8, true);
					const month = view.getInt16(offset + 10, true);
					const day = view.getInt16(offset + 12, true);
					const hour = view.getInt16(offset + 14, true);
					const minute = view.getUint16(offset + 16, true);
					offset += 24;

					const hunt = [];
					for (let h = 0; h < huntCount && offset + huntRecordSize <= ongoingData.byteLength; h++) {
						const huntId = view.getInt32(offset, true);
						const monsterCondition = view.getInt32(offset + 4, true);
						const monsterId = view.getInt32(offset + 8, true);
						const minLevel = view.getInt16(offset + 12, true);
						const maxLevel = view.getInt16(offset + 14, true);
						const killCount = view.getInt16(offset + 16, true);
						const killGoal = view.getInt16(offset + 18, true);
						const mobName = decodeEucKr(ongoingData.subarray(offset + 20, offset + 20 + huntNameLen));
						offset += huntRecordSize;

						hunt.push({
							huntID: huntId,
							huntIDCount: huntCount,
							mobType: monsterCondition,
							mobGID: monsterId,
							lvlMin: minLevel,
							lvlMax: maxLevel,
							huntCount: killCount,
							maxCount: killGoal,
							mobName
						});
					}

					quests.push({
						questID: questId,
						active,
						year,
						month,
						day,
						hour,
						minute,
						hunt
					});
				}
			}
		}

		return { isOnQuest, parameter, quests };
	}

	buildGroupAndFriendsBuffer() {
		const groupContainer = this.containers.find(c => c.type === ContainerType.GroupAndFriends);
		if (!groupContainer) {
			return {
				refusePartyInvite: false,
				partyBlocked: false,
				partyLeader: false,
				partyRequestName: '',
				groupName: '',
				groupInfo: [],
				friendInfo: []
			};
		}

		const tags = buildTagMap(groupContainer.data);
		const refusePartyInvite = (readU8At(tags.get(ReplayOpCodes.MessengerSessionFlag)) ?? 0) !== 0;
		const partyBlocked = (readU8At(tags.get(ReplayOpCodes.MessengerPartyBlocked)) ?? 0) !== 0;
		const partyLeader = (readU8At(tags.get(ReplayOpCodes.MessengerPartyLeader)) ?? 0) !== 0;
		const partyRequestName = decodeEucKr(tags.get(ReplayOpCodes.MessengerPartyRequestName));
		const groupName = decodeEucKr(tags.get(ReplayOpCodes.GroupName));

		const parseMessengerList = data => {
			if (!data || data.byteLength === 0) {
				return [];
			}
			const members = [];
			let current = null;
			for (const tag of parseTlvStream(data)) {
				switch (tag.id) {
					case MessengerMemberTag.BEGIN:
						current = {
							valid: 1,
							accountId: 0,
							characterId: 0,
							name: '',
							map: '',
							leader: 0,
							offline: 0,
							color: 0
						};
						break;
					case MessengerMemberTag.END:
						if (current) {
							members.push(current);
							current = null;
						}
						break;
					case MessengerMemberTag.VALID:
						if (current) {
							current.valid = readI32At(tag.data) ?? 1;
						}
						break;
					case MessengerMemberTag.ACCOUNT_ID:
						if (current) {
							current.accountId = readU32At(tag.data) ?? 0;
						}
						break;
					case MessengerMemberTag.CHARACTER_ID:
						if (current) {
							current.characterId = readU32At(tag.data) ?? 0;
						}
						break;
					case MessengerMemberTag.NAME:
						if (current) {
							current.name = decodeEucKr(tag.data);
						}
						break;
					case MessengerMemberTag.MAP:
						if (current) {
							current.map = decodeEucKr(tag.data);
						}
						break;
					case MessengerMemberTag.LEADER:
						if (current) {
							current.leader = readI32At(tag.data) ?? 0;
						}
						break;
					case MessengerMemberTag.OFFLINE:
						if (current) {
							current.offline = readI32At(tag.data) ?? 0;
						}
						break;
					case MessengerMemberTag.COLOR:
						if (current) {
							current.color = readI32At(tag.data) ?? 0;
						}
						break;
				}
			}
			return members;
		};

		const groupInfo = parseMessengerList(tags.get(ReplayOpCodes.GroupInfo)).map(m => ({
			AID: m.accountId,
			GID: m.characterId,
			characterName: m.name,
			mapName: m.map,
			role: m.leader ? 0 : 1,
			state: m.offline ? 1 : 0,
			color: m.color,
			valid: m.valid
		}));

		const friendInfo = parseMessengerList(tags.get(ReplayOpCodes.FriendInfo)).map(m => ({
			AID: m.accountId,
			GID: m.characterId,
			Name: m.name,
			State: m.offline ? 1 : 0
		}));

		return {
			refusePartyInvite,
			partyBlocked,
			partyLeader,
			partyRequestName,
			groupName,
			groupInfo,
			friendInfo
		};
	}

	buildMemorialDungeonBuffer() {
		const mdContainer = this.containers.find(c => c.type === ContainerType.MemorialDungeon);
		if (!mdContainer) {
			return null;
		}

		const tags = buildTagMap(mdContainer.data);
		return {
			isOpen: (readI32At(tags.get(ReplayOpCodes.MemorialDungeonIsOpen)) ?? 0) !== 0,
			wndX: readI32At(tags.get(ReplayOpCodes.MemorialDungeonWndX)) ?? 0,
			wndY: readI32At(tags.get(ReplayOpCodes.MemorialDungeonWndY)) ?? 0,
			state: readI32At(tags.get(ReplayOpCodes.MemorialDungeonState)) ?? 0,
			value: readI32At(tags.get(ReplayOpCodes.MemorialDungeonValue)) ?? 0,
			name: decodeEucKr(tags.get(ReplayOpCodes.MemorialDungeonName)),
			queuePosition: readI32At(tags.get(ReplayOpCodes.MemorialDungeonQueuePosition)) ?? 0,
			creationTime: readU32At(tags.get(ReplayOpCodes.MemorialDungeonCreationTime)) ?? 0,
			expirationTime: readU32At(tags.get(ReplayOpCodes.MemorialDungeonExpirationTime)) ?? 0
		};
	}

	buildEntryQueueBuffer() {
		const eqContainer = this.containers.find(c => c.type === ContainerType.EntryQueue);
		if (!eqContainer) {
			return null;
		}

		const tags = buildTagMap(eqContainer.data);
		return {
			id: readI32At(tags.get(ReplayOpCodes.EntryQueueId)) ?? 0,
			ready: (readU8At(tags.get(ReplayOpCodes.EntryQueueReady)) ?? 0) !== 0,
			queueName: decodeEucKr(tags.get(ReplayOpCodes.EntryQueueName)),
			characterName: decodeEucKr(tags.get(ReplayOpCodes.EntryQueueCharacterName)),
			selected: readI32At(tags.get(ReplayOpCodes.EntryQueueSelection)) ?? 0,
			standByName: decodeEucKr(tags.get(ReplayOpCodes.EntryQueueStandByName)),
			waiting: readI32At(tags.get(ReplayOpCodes.EntryQueueWaiting)) ?? 0,
			ranking: readI32At(tags.get(ReplayOpCodes.EntryQueueRanking)) ?? 0
		};
	}

	buildShopsBuffer() {
		const shopsContainer = this.containers.find(c => c.type === ContainerType.Shops);
		if (!shopsContainer) {
			return { names: [], items: [], flags: [] };
		}

		const names = [];
		const items = [];
		const flags = [];

		for (const chunk of shopsContainer.data) {
			if (!chunk.data || chunk.data.byteLength === 0) {
				continue;
			}
			const view = viewOf(chunk.data);
			switch (chunk.id) {
				case ReplayOpCodes.ShopName:
					if (chunk.data.byteLength >= 22) {
						names.push({
							name: decodeEucKr(chunk.data.subarray(2, 18)),
							shopId: view.getInt32(18, true)
						});
					}
					break;
				case ReplayOpCodes.ShopItem:
					if (chunk.data.byteLength >= 20) {
						items.push({
							shopId: view.getInt32(0, true),
							index: view.getUint32(4, true),
							itemId: view.getInt32(8, true),
							first: view.getInt32(12, true),
							second: view.getInt32(16, true)
						});
					}
					break;
				case ReplayOpCodes.ShopFlag:
					if (chunk.data.byteLength >= 5) {
						flags.push({
							shopId: view.getInt32(0, true),
							flag: chunk.data[4]
						});
					}
					break;
			}
		}

		return { names, items, flags };
	}

	buildNavigationBuffer() {
		const navContainer = this.containers.find(c => c.type === ContainerType.Navigation);
		if (!navContainer) {
			return null;
		}

		const tags = buildTagMap(navContainer.data);
		const endpointsData = tags.get(ReplayOpCodes.NaviRouteEndpoints);
		let routeEndpoints = null;
		if (endpointsData && endpointsData.byteLength >= 16) {
			const view = viewOf(endpointsData);
			routeEndpoints = {
				start: { x: view.getInt32(0, true), y: view.getInt32(4, true) },
				end: { x: view.getInt32(8, true), y: view.getInt32(12, true) }
			};
		}

		const parseTarget = data => {
			if (!data || data.byteLength < 4) {
				return null;
			}
			const view = viewOf(data);
			const type = view.getInt32(0, true);
			if (type === 0 || type === 1) {
				return { type, mapName: decodeEucKr(data.subarray(4)) };
			}
			if (data.byteLength >= 22) {
				const objType = view.getInt32(4, true);
				const cellX = view.getInt32(12, true);
				const cellY = view.getInt32(16, true);
				const nameLen = view.getInt16(20, true);
				let offset = 22;
				const name =
					offset + nameLen <= data.byteLength ? decodeEucKr(data.subarray(offset, offset + nameLen)) : '';
				offset += nameLen;
				let title = '';
				if (offset + 2 <= data.byteLength) {
					const titleLen = view.getInt16(offset, true);
					offset += 2;
					if (offset + titleLen <= data.byteLength) {
						title = decodeEucKr(data.subarray(offset, offset + titleLen));
						offset += titleLen;
					}
				}
				let mapName = '';
				if (offset + 2 <= data.byteLength) {
					const mapLen = view.getInt16(offset, true);
					offset += 2;
					if (offset + mapLen <= data.byteLength) {
						mapName = decodeEucKr(data.subarray(offset, offset + mapLen));
					}
				}
				return { type, objType, cellX, cellY, name, title, mapName };
			}
			return { type };
		};

		const viewMode = readI32At(tags.get(ReplayOpCodes.NaviViewMode)) ?? 0;
		const savedCellX = readI32At(tags.get(ReplayOpCodes.NaviSavedCellX)) ?? 0;
		const savedCellY = readI32At(tags.get(ReplayOpCodes.NaviSavedCellY)) ?? 0;
		const endX = routeEndpoints?.end?.x ?? savedCellX;
		const endY = routeEndpoints?.end?.y ?? savedCellY;

		return {
			allowGates: (readU8At(tags.get(ReplayOpCodes.NaviAllowGates)) ?? 0) !== 0,
			includeObjects: (readU8At(tags.get(ReplayOpCodes.NaviIncludeObjects)) ?? 0) !== 0,
			allowWarps: (readU8At(tags.get(ReplayOpCodes.NaviAllowWarps)) ?? 0) !== 0,
			routeSide: readI32At(tags.get(ReplayOpCodes.NaviRouteSide)) ?? 0,
			currentTarget: parseTarget(tags.get(ReplayOpCodes.NaviCurrentTarget)),
			savedTarget: parseTarget(tags.get(ReplayOpCodes.NaviSavedTarget)),
			savedCellX,
			savedCellY,
			expandedMap: (readU8At(tags.get(ReplayOpCodes.NaviExpandedMap)) ?? 0) !== 0,
			viewMode,
			displayMode: readI32At(tags.get(ReplayOpCodes.NaviDisplayMode)) ?? 0,
			searchType: readI32At(tags.get(ReplayOpCodes.NaviSearchType)) ?? 0,
			searchText: decodeEucKr(tags.get(ReplayOpCodes.NaviSearchText)),
			previewType: readI32At(tags.get(ReplayOpCodes.NaviPreviewType)) ?? 0,
			drawRoute: (readU8At(tags.get(ReplayOpCodes.NaviDrawRoute)) ?? 0) !== 0,
			routeResult: readI32At(tags.get(ReplayOpCodes.NaviRouteResult)) ?? 0,
			routeFlag: (readU8At(tags.get(ReplayOpCodes.NaviRouteFlag)) ?? 0) !== 0,
			selectedNode: readI32At(tags.get(ReplayOpCodes.NaviSelectedNode)) ?? 0,
			routeEndpoints,
			hideWindow: (readU8At(tags.get(ReplayOpCodes.NaviHideWindow)) ?? 0) !== 0,
			startX: routeEndpoints?.start?.x ?? 0,
			startY: routeEndpoints?.start?.y ?? 0,
			endX,
			endY,
			x: endX,
			y: endY,
			isPathActive: viewMode === 2 && (routeEndpoints !== null || (endX > 0 && endY > 0))
		};
	}

	buildNameCardBuffer() {
		const container = this.containers.find(c => c.type === ContainerType.NameCard);
		if (!container) {
			return { cards: [], actorNames: [], guildEmblems: [], playerGuildId: 0, playerEmblemVersion: 0 };
		}

		const cards = [];
		const guildEmblems = [];
		let playerGuildId = 0;
		let playerEmblemVersion = 0;

		for (const chunk of container.data) {
			if (!chunk.data || chunk.data.byteLength === 0) {
				continue;
			}
			const data = chunk.data;
			const view = viewOf(data);

			switch (chunk.id) {
				case ReplayOpCodes.NameCardData: {
					// CActorNameCardHolder::Save: [uint32 count, { uint32 id, len+name, len+party, len+guild, len+clan }...]
					if (data.byteLength < 4) {
						break;
					}
					const count = view.getUint32(0, true);
					let offset = 4;
					for (let i = 0; i < count && offset + 8 <= data.byteLength; i++) {
						const id = view.getUint32(offset, true);
						const nameLen = view.getInt32(offset + 4, true);
						offset += 8;
						const name =
							nameLen > 0 && offset + nameLen <= data.byteLength
								? decodeEucKr(data.subarray(offset, offset + nameLen))
								: '';
						offset += Math.max(0, nameLen);

						let partyName = '';
						if (offset + 4 <= data.byteLength) {
							const len = view.getInt32(offset, true);
							offset += 4;
							if (len > 0 && offset + len <= data.byteLength) {
								partyName = decodeEucKr(data.subarray(offset, offset + len));
							}
							offset += Math.max(0, len);
						}

						let guildName = '';
						if (offset + 4 <= data.byteLength) {
							const len = view.getInt32(offset, true);
							offset += 4;
							if (len > 0 && offset + len <= data.byteLength) {
								guildName = decodeEucKr(data.subarray(offset, offset + len));
							}
							offset += Math.max(0, len);
						}

						let clanName = '';
						if (offset + 4 <= data.byteLength) {
							const len = view.getInt32(offset, true);
							offset += 4;
							if (len > 0 && offset + len <= data.byteLength) {
								clanName = decodeEucKr(data.subarray(offset, offset + len));
							}
							offset += Math.max(0, len);
						}

						cards.push({ gid: id, id, name, partyName, guildName, clanName });
					}
					break;
				}
				case ReplayOpCodes.NameCardGuildEmblem: {
					// [uint32 nameLength, char name[nameLength], raw .ebm file bytes]
					if (data.byteLength < 4) {
						break;
					}
					const nameLen = view.getUint32(0, true);
					if (4 + nameLen <= data.byteLength) {
						const filename = decodeEucKr(data.subarray(4, 4 + nameLen));
						const bytes = data.subarray(4 + nameLen);
						guildEmblems.push({ filename, data: bytes });
					}
					break;
				}
				case ReplayOpCodes.NameCardGuildId:
					playerGuildId = readU32At(data) ?? 0;
					break;
				case ReplayOpCodes.NameCardEmblemVersion:
					playerEmblemVersion = readI32At(data) ?? 0;
					break;
			}
		}

		return { cards, actorNames: cards, actors: cards, guildEmblems, playerGuildId, playerEmblemVersion };
	}

	buildActorNamesBuffer() {
		return this.buildNameCardBuffer();
	}

	buildInitialActors() {
		const container = this.containers.find(c => c.type === ContainerType.InitialEntities);
		if (!container) {
			return { packets: [], standingPcs: [], actorStatusChanges: [] };
		}

		const packets = [];
		const standingPcs = [];
		const actorStatusChanges = [];

		for (const chunk of container.data) {
			if (!chunk.data || chunk.data.byteLength === 0) {
				continue;
			}
			const data = chunk.data;
			const view = viewOf(data);

			if (chunk.id === ReplayOpCodes.ACTORS_STANDING_PC) {
				// GameModeStoredRecord00DA (63 bytes)
				if (data.byteLength >= 63) {
					standingPcs.push({
						aid: view.getInt32(2, true),
						job: view.getInt32(6, true),
						x: view.getUint16(10, true),
						y: view.getUint16(12, true),
						sex: data[14],
						head: view.getUint16(15, true),
						weapon: Number(view.getBigInt64(17, true)),
						accessory: view.getUint16(25, true),
						accessory2: view.getUint16(27, true),
						accessory3: view.getUint16(29, true),
						headpalette: view.getUint16(31, true),
						bodypalette: view.getUint16(33, true),
						robe: view.getUint16(35, true),
						name: decodeEucKr(data.subarray(37, 61)),
						bodyCostume: view.getUint16(61, true)
					});
				}
			} else if (chunk.id === ReplayOpCodes.ACTORS_STATUS_CHANGE) {
				// GameModeStoredRecord0191 (28 bytes)
				if (data.byteLength >= 28) {
					actorStatusChanges.push({
						aid: view.getUint32(2, true),
						statusType: view.getUint16(6, true),
						duration: view.getInt32(8, true),
						remainingTime: view.getInt32(12, true),
						value1: view.getInt32(16, true),
						value2: view.getInt32(20, true),
						value3: view.getInt32(24, true)
					});
				}
			} else if (data.byteLength >= 2 && (data[0] | (data[1] << 8)) !== 0) {
				packets.push(data);
			}
		}

		return { packets, standingPcs, actorStatusChanges };
	}

	buildOpenWindowsBuffer() {
		const winContainer = this.containers.find(c => c.type === ContainerType.OpenWindows);
		if (!winContainer) {
			return [];
		}

		const openWindows = [];
		for (const chunk of winContainer.data) {
			if (chunk.id >= ReplayOpCodes.OpenWindow_Base && chunk.id < 20500) {
				const windowId = chunk.id - ReplayOpCodes.OpenWindow_Base;
				openWindows.push({
					windowId,
					payload: chunk.data || new Uint8Array(0)
				});
			}
		}
		return openWindows;
	}

	buildWindowDragAllBuffer() {
		const dragContainer = this.containers.find(c => c.type === ContainerType.Settings);
		if (!dragContainer) {
			return false;
		}
		const ch = dragContainer.data.find(c => c.id === ReplayOpCodes.IsDragAll);
		return ch && ch.data?.byteLength > 0 ? ch.data[0] !== 0 : false;
	}

	buildEfstListBuffer() {
		const efstContainer = this.containers.find(c => c.type === ContainerType.EfstList);
		if (!efstContainer) {
			return [];
		}

		const result = [];
		for (const chunk of efstContainer.data) {
			if (!chunk.data || chunk.data.byteLength < 4) {
				continue;
			}
			const view = viewOf(chunk.data);
			const id = view.getInt32(0, true);
			if (id < 0 || id > 3000) {
				continue;
			}
			if (chunk.data.byteLength >= 28) {
				result.push({
					id,
					expiration: view.getUint32(4, true),
					value1: view.getUint32(8, true),
					value2: view.getUint32(12, true),
					value3: view.getUint32(16, true),
					totalDuration: view.getUint32(20, true),
					remainingDuration: view.getUint32(24, true)
				});
			} else {
				result.push({
					id,
					expiration: 999999,
					value1: 0,
					value2: 0,
					value3: 0,
					totalDuration: 0,
					remainingDuration: 0
				});
			}
		}

		return result;
	}

	buildItemsBuffer() {
		const itemsContainer = this.containers.find(c => c.type === ContainerType.Items);
		const empty = {
			inventory: [],
			shop: [],
			purchase: [],
			sell: [],
			storage: [],
			cart: [],
			merchantShop: [],
			merchantMirror: [],
			merchantMyShop: [],
			merchantPurchase: [],
			merchantHopeToSell: [],
			merchantPurchaseSaved: [],
			filteredInventory: [],
			equipped: [],
			alternateEquipped: [],
			equippedCostume: [],
			alternateCostume: [],
			exchange: [],
			slots: [],
			exchangeMoney: 0,
			otherExchangeMoney: 0
		};
		if (!itemsContainer) {
			return empty;
		}

		const inferItemType = (itemId, equipped, refine, grade, chunkId) => {
			if (
				chunkId === ItemChunkKind.EQUIPPED_COSTUME ||
				chunkId === ItemChunkKind.ALTERNATE_COSTUME ||
				equipped &
					(EquipmentLocation.COSTUME_HEAD_TOP |
						EquipmentLocation.COSTUME_HEAD_MID |
						EquipmentLocation.COSTUME_HEAD_BOTTOM |
						EquipmentLocation.COSTUME_ROBE |
						EquipmentLocation.COSTUME_FLOOR |
						EquipmentLocation.SHADOW_ARMOR |
						EquipmentLocation.SHADOW_WEAPON |
						EquipmentLocation.SHADOW_SHIELD |
						EquipmentLocation.SHADOW_SHOES |
						EquipmentLocation.SHADOW_R_ACCESSORY_SHADOW |
						EquipmentLocation.SHADOW_L_ACCESSORY_SHADOW)
			) {
				return ItemType.SHADOWGEAR;
			}
			if (equipped & EquipmentLocation.WEAPON) {
				return ItemType.WEAPON;
			}
			if (equipped & EquipmentLocation.AMMO) {
				return ItemType.AMMO;
			}
			if (equipped > 0 || refine > 0 || grade > 0) {
				return ItemType.ARMOR;
			}
			if (itemId >= 501 && itemId <= 600) {
				return ItemType.HEALING;
			}
			if (itemId >= 601 && itemId <= 700) {
				return ItemType.USABLE;
			}
			if (itemId >= 4001 && itemId <= 4700) {
				return ItemType.CARD;
			}
			if (itemId >= 1101 && itemId <= 2100) {
				return ItemType.WEAPON;
			}
			if (itemId >= 2101 && itemId <= 2999) {
				return ItemType.ARMOR;
			}
			return ItemType.ETC;
		};

		const parseItemStream = (chunk, targetArray) => {
			if (!chunk.data || chunk.data.byteLength === 0) {
				return;
			}
			const parsed = [];
			let current = null;
			const createEmptyItem = () => ({
				itemType: null,
				itemIndex: null,
				location: 0,
				wearState: 0,
				qty: 1,
				price: 0,
				realPrice: 0,
				cards: [0, 0, 0, 0],
				itemId: 0,
				displayName: '',
				identified: true,
				damaged: false,
				refine: 0,
				bindOnEquip: 0,
				expireTime: 0,
				sprite: 0,
				grade: 0,
				optionCount: 0,
				options: []
			});

			for (const tag of parseTlvStream(chunk.data)) {
				switch (tag.id) {
					case ItemRecordTag.START_CHAIN:
						current = createEmptyItem();
						break;
					case ItemRecordTag.END_CHAIN:
						if (current && current.itemId > 0) {
							const itemType =
								current.itemType !== null && current.itemType !== undefined
									? current.itemType
									: inferItemType(
											current.itemId,
											current.wearState,
											current.refine,
											current.grade,
											chunk.id
										);
							const rawSlot = current.itemIndex;
							const pktIndex = rawSlot !== null ? rawSlot + 2 : null;
							parsed.push({
								index: pktIndex,
								ITID: current.itemId,
								count: current.qty > 0 ? current.qty : 1,
								type: itemType,
								IsIdentified: current.identified,
								IsDamaged: current.damaged,
								PlaceETCTab: false,
								WearState: current.wearState,
								location: current.location || current.wearState,
								RefiningLevel: current.refine,
								enchantgrade: current.grade,
								slot: {
									card1: current.cards[0] || 0,
									card2: current.cards[1] || 0,
									card3: current.cards[2] || 0,
									card4: current.cards[3] || 0
								},
								cards: current.cards,
								Options: current.options.map(opt => ({
									index: opt.id,
									value: opt.value,
									param: opt.param
								})),
								HireExpireDate: current.expireTime,
								bindOnEquipType: current.bindOnEquip,
								wItemSpriteNumber: current.sprite,
								displayName: current.displayName,
								price: current.price,
								realPrice: current.realPrice,
								// Aliases for compatibility
								itemId: current.itemId,
								qty: current.qty > 0 ? current.qty : 1,
								slotIndex: rawSlot,
								refine: current.refine,
								grade: current.grade,
								options: current.options
							});
						}
						current = null;
						break;
					case ItemRecordTag.ITEM_TYPE:
						if (current) {
							current.itemType = readU32At(tag.data) ?? readU8At(tag.data);
						}
						break;
					case ItemRecordTag.LOCATION:
						if (current) {
							current.location = readU32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.POS:
						if (current) {
							current.itemIndex = readU32At(tag.data) ?? readU16At(tag.data);
						}
						break;
					case ItemRecordTag.WEAR_STATE:
						if (current) {
							current.wearState = readU32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.QTY:
						if (current) {
							current.qty = readI32At(tag.data) ?? readI16At(tag.data) ?? 1;
						}
						break;
					case ItemRecordTag.PRICE:
						if (current) {
							current.price = readI32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.REAL_PRICE:
						if (current) {
							current.realPrice = readI32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.CARDS:
						if (current && tag.data.byteLength >= 16) {
							const v = viewOf(tag.data);
							current.cards = [
								v.getInt32(0, true),
								v.getInt32(4, true),
								v.getInt32(8, true),
								v.getInt32(12, true)
							];
						}
						break;
					case ItemRecordTag.NAMEID:
						if (current) {
							current.itemId = readI32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.DISPLAY_NAME:
						if (current) {
							current.displayName = decodeEucKr(tag.data);
						}
						break;
					case ItemRecordTag.IDENTIFIED:
						if (current) {
							current.identified = (readU8At(tag.data) ?? 1) !== 0;
						}
						break;
					case ItemRecordTag.DAMAGED:
						if (current) {
							current.damaged = (readU8At(tag.data) ?? 0) !== 0;
						}
						break;
					case ItemRecordTag.REFINE:
						if (current) {
							current.refine = readI32At(tag.data) ?? readU8At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.BIND_ON_EQUIP:
						if (current) {
							current.bindOnEquip = readU16At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.EXPIRE_TIME:
						if (current) {
							current.expireTime = readU32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.SPRITE:
						if (current) {
							current.sprite = readI32At(tag.data) ?? readU16At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.GRADE:
						if (current) {
							current.grade = readI16At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.OPTIONS_COUNT:
						if (current) {
							current.optionCount = readI32At(tag.data) ?? 0;
						}
						break;
					case ItemRecordTag.OPTIONS:
						if (current && tag.data.byteLength >= 5) {
							const v = viewOf(tag.data);
							const optCount = Math.min(5, Math.floor(tag.data.byteLength / 5));
							for (let o = 0; o < optCount; o++) {
								const off = o * 5;
								const optId = v.getInt16(off, true);
								if (optId > 0) {
									current.options.push({
										id: optId,
										value: v.getInt16(off + 2, true),
										param: tag.data[off + 4]
									});
								}
							}
						}
						break;
				}
			}

			// Assign non-colliding packet indices only when POS was omitted (distinct from explicit POS === 0 -> index 2)
			const usedIndices = new Set(targetArray.map(it => it.index));
			for (const item of parsed) {
				if (item.index !== null) {
					usedIndices.add(item.index);
				}
			}
			let nextFallback = 2;
			for (const item of parsed) {
				if (item.index === null) {
					while (usedIndices.has(nextFallback)) {
						nextFallback++;
					}
					item.index = nextFallback;
					if (item.slotIndex === null) {
						item.slotIndex = nextFallback - 2;
					}
					usedIndices.add(nextFallback);
				}
				targetArray.push(item);
			}
		};

		const listTargets = {
			[ItemChunkKind.INVENTORY]: empty.inventory,
			[ItemChunkKind.SHOP]: empty.shop,
			[ItemChunkKind.PURCHASE]: empty.purchase,
			[ItemChunkKind.SELL]: empty.sell,
			[ItemChunkKind.STORAGE]: empty.storage,
			[ItemChunkKind.CART]: empty.cart,
			[ItemChunkKind.MERCHANT_SHOP]: empty.merchantShop,
			[ItemChunkKind.MERCHANT_MIRROR]: empty.merchantMirror,
			[ItemChunkKind.MERCHANT_MY_SHOP]: empty.merchantMyShop,
			[ItemChunkKind.MERCHANT_PURCHASE]: empty.merchantPurchase,
			[ItemChunkKind.MERCHANT_HOPE_TO_SELL]: empty.merchantHopeToSell,
			[ItemChunkKind.MERCHANT_PURCHASE_SAVED]: empty.merchantPurchaseSaved,
			[ItemChunkKind.FILTERED_INVENTORY]: empty.filteredInventory,
			[ItemChunkKind.EQUIPPED]: empty.equipped,
			[ItemChunkKind.ALTERNATE_EQUIPPED]: empty.alternateEquipped,
			[ItemChunkKind.EQUIPPED_COSTUME]: empty.equippedCostume,
			[ItemChunkKind.ALTERNATE_COSTUME]: empty.alternateCostume,
			[ItemChunkKind.EXCHANGE]: empty.exchange,
			[ItemChunkKind.SLOTS]: empty.slots
		};

		for (const chunk of itemsContainer.data) {
			if (chunk.id === ItemChunkKind.EXCHANGE_MONEY) {
				empty.exchangeMoney = readI32At(chunk.data) ?? 0;
			} else if (chunk.id === ItemChunkKind.OTHER_EXCHANGE_MONEY) {
				empty.otherExchangeMoney = readI32At(chunk.data) ?? 0;
			} else if (listTargets[chunk.id]) {
				parseItemStream(chunk, listTargets[chunk.id]);
			}
		}

		return empty;
	}

	toNetworkPacket(chunk) {
		return chunk.data;
	}

	readString(uint8array) {
		return decodeEucKr(uint8array);
	}

	dumpContainers() {
		console.log('=== REPLAY CONTAINERS DUMP ===');
		for (let i = 0; i < this.containers.length; i++) {
			const container = this.containers[i];
			const containerName = ContainerTypeNames[container.type] || `Unknown(${container.type})`;

			console.log(
				`\n--- Container [${i}] Type: ${container.type} (${containerName}) | DeclaredLen: ${container.declaredLength} | Offset: ${container.offset} | RealLen: ${container.realLength} | Chunks: ${container.data.length} ---`
			);

			container.data.forEach((chunk, index) => {
				const data = chunk.data;
				const size = data ? data.byteLength : 0;
				const opName = chunk.id !== undefined ? ReplayOpCodeName[chunk.id] || '' : '';
				const packetInfo =
					chunk.packetId !== undefined
						? ` | PacketID: 0x${chunk.packetId.toString(16).padStart(4, '0')} (${chunk.packetId})`
						: '';
				const chunkHeader = `Chunk [${index}] ID: ${chunk.id ?? 'N/A'}${opName ? ` (${opName})` : ''}${packetInfo}${chunk.time !== undefined ? ` | Time: ${chunk.time}` : ''} | Data Size: ${size}`;

				console.log(chunkHeader);

				if (!data || size === 0) {
					console.log('  [Empty Content]');
					return;
				}

				if (size === 1) {
					console.log(`  Char: ${data[0]} (0x${data[0].toString(16).padStart(2, '0')})`);
				} else if (size === 2) {
					const val = readU16At(data);
					console.log(`  uint16: ${val} (0x${val.toString(16).padStart(4, '0')})`);
				} else if (size === 4) {
					const val = readU32At(data);
					console.log(`  uint32: ${val} (0x${val.toString(16).padStart(8, '0')})`);
				} else if (size === 8) {
					const val = viewOf(data).getBigUint64(0, true);
					console.log(`  uint64: ${val} (0x${val.toString(16).padStart(16, '0')})`);
				}

				this.dumpHex(data);
			});
		}
		console.log('=== END OF REPLAY CONTAINERS DUMP ===');
	}

	dumpHex(uint8Array) {
		const lines = [];
		for (let offset = 0; offset < uint8Array.length; offset += 16) {
			const chunk = uint8Array.subarray(offset, offset + 16);

			const hexParts = [];
			const asciiParts = [];

			for (let i = 0; i < 16; i++) {
				if (i < chunk.length) {
					const byte = chunk[i];
					hexParts.push(byte.toString(16).padStart(2, '0'));
					asciiParts.push(byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.');
				} else {
					hexParts.push('  ');
					asciiParts.push(' ');
				}
			}

			const hexStr = hexParts.slice(0, 8).join(' ') + '  ' + hexParts.slice(8, 16).join(' ');
			const asciiStr = asciiParts.join('');
			const offsetStr = offset.toString(16).padStart(4, '0');

			lines.push(`  ${offsetStr}: ${hexStr}  |${asciiStr}|`);
		}
		console.log(lines.join('\n'));
	}
}
