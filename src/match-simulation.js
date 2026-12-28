import { resetPlayerMotion, setMotionIntent, advancePlayerMotion, registerBallContact, applyBalanceImpulse, motionRecoveryScale, isBallInStrikeReach } from './player-motion.js';
import { attribute } from './player-ratings.js';
import { attachPlayerProfile, createPlayerProfile } from './player-profiles.js';
import { chooseAiPass } from './ai-pass-selection.js';
import { chooseSupportPosition } from './ai-support-position.js';
import { planTeamTactics } from './tactical-ai.js';
import { isFormation, resolveFormation, formationTarget } from './formation-presets.js';
import { normalizeInstructions, applyPlayerInstruction } from './player-instructions.js';

/**
 * Deterministic, continuous five-a-side football. Metres and seconds are used
 * throughout. Locomotion, timed touches and team decisions are deliberately a
 * playable simulation approximation; there are no fouls, offside or penalties.
 */
export const MATCH_FIELD = Object.freeze({
  width: 48, length: 72, goalZ: -36, goalWidth: 7.32, goalHeight: 2.44,
  ballRadius: 0.11, penaltyDepth: 12, penaltyWidth: 28,
  goalAreaDepth: 4.5, goalAreaWidth: 12, centreCircleRadius: 6,
});

const STEP = 1 / 120;
const GRAVITY = 9.81;
const TAU = Math.PI * 2;
const HALF_LENGTH = MATCH_FIELD.length / 2;
const HALF_WIDTH = MATCH_FIELD.width / 2;
const HALF_GOAL = MATCH_FIELD.goalWidth / 2;
const POST_RADIUS = 0.06;
const LEVELS = Object.freeze({
  relaxed: { speed: 4.05, press: 3.65, keeper: 3.05, reaction: 0.33, reach: 0.9, tackleDelay: 0.36 },
  balanced: { speed: 4.55, press: 4.35, keeper: 3.65, reaction: 0.25, reach: 1.04, tackleDelay: 0.28 },
  intense: { speed: 5.1, press: 5.05, keeper: 4.25, reaction: 0.17, reach: 1.14, tackleDelay: 0.2 },
});
const TEAM_NAMES = { home: 'NUSA FC', away: 'SAMUDRA' };
const LINEUP_POSITIONS = Object.freeze(['GK', 'CB', 'LM', 'RM', 'ST']);
const DEFAULT_TEAMS = Object.freeze({
  home: Object.freeze({ id: 'prototype:home', name: TEAM_NAMES.home, shortName: 'NUSA FC', source: null }),
  away: Object.freeze({ id: 'prototype:away', name: TEAM_NAMES.away, shortName: 'SAMUDRA', source: null }),
});
const ROSTER = [
  ['hg', 'keeper', 'home', 1, 'BAGAS', 'GK'],
  ['h1', 'defender', 'home', 4, 'WIRA', 'CB'],
  ['h2', 'midfielder', 'home', 7, 'RAKA', 'LM'],
  ['h3', 'midfielder', 'home', 8, 'NABIL', 'RM'],
  ['h4', 'attacker', 'home', 10, 'ARDI', 'ST'],
  ['vg', 'keeper', 'away', 1, 'REZA', 'GK'],
  ['v1', 'defender', 'away', 5, 'FAJAR', 'CB'],
  ['v2', 'midfielder', 'away', 11, 'MIKA', 'LM'],
  ['v3', 'midfielder', 'away', 6, 'DIMAS', 'RM'],
  ['v4', 'attacker', 'away', 9, 'BIMA', 'ST'],
];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const lerp = (a, b, t) => a + (b - a) * t;
const length = (x, z) => Math.hypot(x, z);
const distance = (a, b) => length(a.x - b.x, a.z - b.z);
const direction = team => team === 'home' ? -1 : 1;
const otherTeam = team => team === 'home' ? 'away' : 'home';
const angleDifference = (a, b) => ((a - b + Math.PI * 3) % TAU + TAU) % TAU - Math.PI;
// Abilities affect their own mechanics; OVR remains a presentation summary.
const ratingScale = (player, key, sensitivity) => clamp(1 + (attribute(player, key) - 75) * sensitivity, 0.65, 1.35);
const techniqueError = (player, key, sequence, spread) =>
  Math.sin((player.number + 1) * 1.19 + (sequence + 1) * 2.399963) * ((99 - attribute(player, key)) / 99) ** 2 * spread;
const teamStats = () => ({ shots: 0, passes: 0, completedPasses: 0, saves: 0, tackles: 0, possession: 0 });
const newStats = () => ({
  attempts: 0, goals: 0, shots: 0, passes: 0, completedPasses: 0, saves: 0,
  streak: 0, bestStreak: 0, teams: { home: teamStats(), away: teamStats() },
});
const freezeTree = value => {
  for (const nested of Object.values(value)) if (nested && typeof nested === 'object') freezeTree(nested);
  return Object.freeze(value);
};
const setupText = (value, label, max = 120) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new TypeError(`Susunan pertandingan tidak valid: ${label}.`);
  }
  return value.trim();
};
const sourceText = (value, label) => value == null ? null : setupText(value, label, 240);

/** Keep only the selected participants and compact provenance in match state. */
function snapshotMatchSetup(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || input.schemaVersion !== 1 || !input.teams || !input.lineups) {
    throw new TypeError('Susunan pertandingan harus memakai format versi 1.');
  }
  const setup = {
    schemaVersion: 1,
    revision: setupText(input.revision, 'revisi susunan', 240),
    catalogRevision: Number.isInteger(input.catalogRevision) && input.catalogRevision >= 0 ? input.catalogRevision : null,
    teams: {}, lineups: {},
  };
  const identities = new Set();
  for (const side of ['home', 'away']) {
    const team = input.teams[side];
    if (!team || typeof team !== 'object') throw new TypeError('Identitas kedua tim diperlukan.');
    setup.teams[side] = {
      id: setupText(team.id, 'ID klub'),
      name: setupText(team.name, 'nama klub', 80),
      shortName: setupText(team.shortName ?? team.name, 'nama pendek klub', 80),
      source: team.source && typeof team.source === 'object' ? {
        provider: sourceText(team.source.provider, 'penyedia data'),
        label: sourceText(team.source.label, 'sumber data'),
        retrievedAt: sourceText(team.source.retrievedAt, 'waktu pengambilan data'),
        sourceUpdatedAt: sourceText(team.source.sourceUpdatedAt, 'waktu pembaruan sumber'),
      } : null,
    };
    const lineup = input.lineups[side];
    if (!Array.isArray(lineup) || lineup.length !== LINEUP_POSITIONS.length) {
      throw new TypeError('Setiap tim memerlukan tepat lima pemain inti.');
    }
    const seenSlots = new Set();
    const entries = lineup.map(entry => {
      if (!entry || !LINEUP_POSITIONS.includes(entry.slot) || seenSlots.has(entry.slot)) {
        throw new TypeError('Susunan harus berisi GK, CB, LM, RM, dan ST tepat sekali.');
      }
      seenSlots.add(entry.slot);
      const playerId = setupText(entry.playerId, 'ID pemain');
      if (identities.has(playerId)) throw new TypeError('Pemain yang sama tidak boleh mengisi dua posisi atau kedua tim.');
      identities.add(playerId);
      if (!entry.profile || typeof entry.profile !== 'object' || entry.profile.playerId !== playerId) {
        throw new TypeError('Profil harus cocok dengan identitas pemain inti.');
      }
      if (entry.number != null && (!Number.isInteger(entry.number) || entry.number < 0 || entry.number > 99)) {
        throw new TypeError('Nomor punggung harus 0–99 atau belum tersedia.');
      }
      const original = entry.profile;
      const profile = createPlayerProfile({
        ...original, playerId,
        revision: original.ratings?.revision,
        assessedAt: original.ratings?.assessedAt,
        provenance: original.ratings?.provenance,
        attributeConfidence: original.ratings?.attributeConfidence,
      });
      if ((profile.primaryPosition === 'GK' && entry.slot !== 'GK')
        || (entry.slot === 'GK' && profile.primaryPosition && profile.primaryPosition !== 'GK')) {
        throw new TypeError('Penjaga gawang harus ditempatkan pada posisi GK.');
      }
      return { slot: entry.slot, playerId, name: setupText(entry.name, 'nama pemain', 80), number: entry.number ?? null, profile };
    });
    setup.lineups[side] = LINEUP_POSITIONS.map(slot => entries.find(entry => entry.slot === slot));
    // The match records tactical posture and captain using stable player IDs.
    // Historical setups without these optional choices remain valid.
    if (team.style != null) {
      if (!['balanced', 'defensive', 'attacking'].includes(team.style))
        throw new TypeError('Pendekatan taktik pertandingan tidak valid.');
      if (team.style !== 'balanced') setup.teams[side].style = team.style;
    }
    if (team.formation != null) {
      if (!isFormation(team.formation))
        throw new TypeError('Formasi pertandingan 5v5 tidak valid.');
      if (team.formation !== 'diamond') setup.teams[side].formation = team.formation;
    }
    const instructions = normalizeInstructions(team.instructions);
    if (Object.keys(instructions).length) setup.teams[side].instructions = instructions;
    const outfieldIds = setup.lineups[side].filter(entry => entry.slot !== 'GK').map(entry => entry.playerId);
    for (const field of ['cornerTakerId', 'kickinTakerId']) {
      if (team[field] == null) continue;
      const takerId = setupText(team[field], 'ID eksekutor bola mati');
      if (!outfieldIds.includes(takerId))
        throw new TypeError('Eksekutor bola mati harus pemain lapangan inti yang sah.');
      setup.teams[side][field] = takerId;
    }
    if (team.captainPlayerId != null) {
      const captainId = setupText(team.captainPlayerId, 'ID kapten');
      if (!setup.lineups[side].some(entry => entry.playerId === captainId))
        throw new TypeError('Kapten harus berada dalam susunan pemain inti.');
      setup.teams[side].captainPlayerId = captainId;
    }
  }
  if (setup.teams.home.id === setup.teams.away.id) throw new TypeError('Pilih dua klub yang berbeda.');
  return freezeTree(setup);
}

function makePlayer([id, role, team, number, name, position], entry = null) {
  number = entry?.number ?? number;
  name = entry?.name ?? name;
  const player = {
    id, role, team, number, name, position, x: 0, z: 0, vx: 0, vz: 0,
    heading: team === 'home' ? Math.PI : 0, stamina: 1,
    action: 'idle', actionTimer: 0, diveDirection: 0,
    closeControl: false, sprinting: false,
    animationPhase: number * 0.25, animationSpeed: 0,
    tackleCooldown: 0, pressureTime: 0,
  };
  if (!entry) return attachPlayerProfile(player);
  // Provider identity is independent of the reusable simulation slot. An
  // imported player never inherits Ardi's or another demo player's abilities.
  player.rosterNumber = entry.number;
  player.profile = entry.profile;
  return player;
}
function segmentDistance(point, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const divisor = dx * dx + dz * dz;
  const t = divisor > 1e-9 ? clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / divisor, 0, 1) : 0;
  return { distance: length(point.x - a.x - dx * t, point.z - a.z - dz * t), t };
}

export class MatchSimulation {
  constructor({ difficulty = 'balanced', duration = 180, matchSetup = null, localMultiplayer = false } = {}) {
    this._setup = snapshotMatchSetup(matchSetup);
    this.localMultiplayer = Boolean(localMultiplayer);
    this._duration = Number.isFinite(duration) && duration > 0 ? duration : 180;
    this._started = false;
    this._eventSeq = 0;
    this._accumulator = 0;
    this.state = {
      mode: 'match', field: MATCH_FIELD, phase: 'ready', elapsed: 0, attemptTime: 0,
      teams: structuredClone(this._setup?.teams ?? DEFAULT_TEAMS), setupRevision: this._setup?.revision ?? null,
      players: [], ball: {}, controlledId: 'h4', charge: 0,
      ...(this.localMultiplayer ? { playerMode: 'local', awayControlledId: 'v4', awayCharge: 0, awayPassTargetId: null } : {}),
      difficulty: LEVELS[difficulty] ? difficulty : 'balanced', scenario: 'match',
      stats: newStats(), score: { home: 0, away: 0 },
      match: { duration: this._duration, remaining: this._duration, kickoffTeam: 'home', finished: false },
      possessionTeam: 'home', passTargetId: null, lastTouch: null, result: null,
      restart: null, lastEvent: { id: 0, type: 'ready', text: '' },
    };
    this.reset();
  }

  get controlled() { return this.state.players.find(player => player.id === this.state.controlledId); }

  start() {
    if (this.state.phase === 'paused') { this.togglePause(); return; }
    if (this.state.phase !== 'ready') return;
    this._started = true;
    this.state.phase = 'playing';
    this.state.stats.attempts = 1;
    this._event('start', `Kickoff! ${this._teamName('home')} menyerang ke gawang ${this._teamName('away')}.`);
  }

  togglePause() {
    if (this.state.phase === 'paused') {
      this.state.phase = this._resumePhase || 'playing';
      this._resumePhase = null;
    } else if (this.state.phase === 'playing' || this.state.phase === 'result') {
      this._resumePhase = this.state.phase;
      this.state.phase = 'paused';
      this.state.charge = 0;
      if (this.localMultiplayer) this.state.awayCharge = 0;
      this._pendingEdges = {};
      this._pendingAwayEdges = {};
    }
  }

  setDifficulty(value) {
    if (!LEVELS[value]) return false;
    this.state.difficulty = value;
    return true;
  }

  // A match reset always starts a new score and clock. The option is accepted
  // for compatibility with the shared training/match session controller.
  reset({ clearStats = true } = {}) {
    void clearStats;
    const state = this.state;
    state.teams = structuredClone(this._setup?.teams ?? DEFAULT_TEAMS);
    state.setupRevision = this._setup?.revision ?? null;
    const previousPlayers = new Map(state.players.map(player => [player.id, player]));
    state.players = ROSTER.map(row => {
      const entry = this._setup?.lineups[row[2]].find(item => item.slot === row[5]) ?? null;
      const player = makePlayer(row, entry), previous = previousPlayers.get(player.id);
      // The simulation uses fixed tactical slot IDs; visual identity comes
      // from the selected validated roster club, never from those slot IDs.
      if (entry) {
        player.clubId = this._setup.teams[row[2]].id;
        player.apiPlayerId = entry.playerId;
      }
      player.contactSerial = previous?.contactSerial || 0;
      if (previous?.motion) player.motion = {
        epoch: previous.motion.epoch,
        feet: { left: { plantId: previous.motion.feet.left.plantId }, right: { plantId: previous.motion.feet.right.plantId } },
      };
      return player;
    });
    state.stats = newStats();
    state.score = { home: 0, away: 0 };
    state.elapsed = 0;
    state.attemptTime = 0;
    state.match = { duration: this._duration, remaining: this._duration, kickoffTeam: 'home', finished: false };
    state.phase = this._started ? 'playing' : 'ready';
    state.lastTouch = null;
    if (this.localMultiplayer) state.awayControlledId = 'v4';
    this._accumulator = 0;
    this._resumePhase = null;
    this._beginRestart({ kind: 'kickoff', team: 'home', x: 0, z: 0 }, this._started);
    state.phase = this._started ? 'playing' : 'ready';
    this._event(this._started ? 'reset' : 'ready', this._started ? 'Pertandingan baru. Skor kembali 0–0.' : `${this._teamName('home')} vs ${this._teamName('away')}. Siap untuk kickoff.`);
  }

  /** Resume a goal/out presentation, including one paused by instant replay. */
  continueAfterResult() {
    const state = this.state;
    if (!(state.phase === 'result' || (state.phase === 'paused' && this._resumePhase === 'result'))) return false;
    if (state.match.remaining <= 1e-8) { this._finishMatch(); return true; }
    const restart = state.restart;
    if (!restart) return false;
    this._resumePhase = null;
    this._beginRestart(restart, true);
    state.phase = 'playing';
    this._event('restart', `${this._teamName(restart.team)}: ${this._restartLabel(restart.kind)}.`);
    return true;
  }

  step(dt, input = {}) {
    if (!Number.isFinite(dt) || dt <= 0 || ['paused', 'ready', 'finished'].includes(this.state.phase)) return;
    const normalizeControls = source => ({
      moveX: clamp(finite(source?.moveX), -1, 1), moveZ: clamp(finite(source?.moveZ), -1, 1),
      sprint: Boolean(source?.sprint), closeControl: Boolean(source?.closeControl), shootHeld: Boolean(source?.shootHeld),
      aimX: Number.isFinite(source?.aimX) ? clamp(source.aimX, -1, 1) : undefined,
    });
    const normalized = normalizeControls(input);
    const away = this.localMultiplayer ? normalizeControls(input.away) : null;
    for (const key of ['passPressed', 'switchPressed', 'shootReleased', 'tacklePressed']) {
      this._pendingEdges[key] ||= Boolean(input[key]);
      if (away) this._pendingAwayEdges[key] ||= Boolean(input.away?.[key]);
    }
    this._accumulator += Math.min(dt, 0.1);
    while (this._accumulator + 1e-10 >= STEP) {
      this._accumulator -= STEP;
      this._substep(STEP, {
        ...normalized, ...this._pendingEdges,
        ...(away ? { away: { ...away, ...this._pendingAwayEdges } } : {}),
      });
      this._pendingEdges = {};
      this._pendingAwayEdges = {};
      if (this.state.phase === 'finished') { this._accumulator = 0; break; }
    }
    this._accumulator = Math.max(0, this._accumulator);
  }

  _event(type, text) { this.state.lastEvent = { id: ++this._eventSeq, type, text }; }
  _teamName(team) { return this.state.teams?.[team]?.name ?? TEAM_NAMES[team]; }
  _player(id) { return this.state.players.find(player => player.id === id); }
  _outfield(team) { return this.state.players.filter(player => player.team === team && player.role !== 'keeper'); }
  _stat(team, key, amount = 1) {
    this.state.stats.teams[team][key] += amount;
    if (team === 'home' && ['shots', 'passes', 'completedPasses', 'saves'].includes(key)) this.state.stats[key] += amount;
  }
  _restartLabel(kind) { return ({ kickoff: 'kickoff', kickin: 'tendangan ke dalam', corner: 'sepak pojok', goalkick: 'tendangan gawang' })[kind] || kind; }

  _clearTransient() {
    this._pendingEdges = {};
    this._pendingAwayEdges = {};
    this._kickLock = 0;
    this._touchClock = 0;
    this._kickInfo = null;
    this._shotAge = 0;
    this._ownerAge = 0;
    this._previousOwner = null;
    this._keeperHold = 0;
    this._resultCountdown = 0;
    this._restartProtection = 0.5;
    this.state.charge = 0;
    if (this.localMultiplayer) {
      this.state.awayCharge = 0;
      this.state.awayPassTargetId = null;
    }
    this.state.result = null;
    this.state.passTargetId = null;
  }

  _placeFormation(kickoffTeam) {
    for (const player of this.state.players) {
      const dir = direction(player.team);
      const lateral = player.team === 'home' ? 1 : -1;
      const shape = resolveFormation(this._setup?.teams?.[player.team]?.formation);
      const [lane, q] = shape.kickoff[player.position];
      player.x = lane * lateral; player.z = q * dir;
      player.vx = 0; player.vz = 0;
      player.heading = dir < 0 ? Math.PI : 0;
      player.action = 'idle'; player.actionTimer = 0;
      player.pressureTime = 0; player.tackleCooldown = 0;
      player.closeControl = false; player.sprinting = false;
      if (player.position === 'ST' && player.team === kickoffTeam) player.z = -dir * 0.7;
    }
  }

  _beginRestart(restart, count) {
    const state = this.state;
    const next = { ...restart };
    this._clearTransient();
    if (next.kind === 'kickoff') {
      this._placeFormation(next.team);
      state.match.kickoffTeam = next.team;
    }
    const dir = direction(next.team);
    let taker;
    if (next.kind === 'kickoff') taker = this._outfield(next.team).find(player => player.position === 'ST');
    else if (next.kind === 'goalkick') taker = state.players.find(player => player.team === next.team && player.role === 'keeper');
    else {
      const role = next.kind === 'corner' ? 'cornerTakerId'
        : next.kind === 'kickin' ? 'kickinTakerId' : null;
      const assignedId = role ? this._setup?.teams?.[next.team]?.[role] : null;
      const assignedSlot = assignedId ? this._setup?.lineups?.[next.team]?.find(entry => entry.playerId === assignedId)?.slot : null;
      taker = assignedSlot ? this._outfield(next.team).find(player => player.position === assignedSlot) : null;
      if (!taker) taker = this._outfield(next.team).sort((a, b) => distance(a, next) - distance(b, next))[0];
    }
    taker.x = next.x;
    taker.z = clamp(next.z - dir * 0.65, -HALF_LENGTH + 0.4, HALF_LENGTH - 0.4);
    taker.vx = 0; taker.vz = 0;
    taker.heading = dir < 0 ? Math.PI : 0;
    for (const player of state.players) {
      player.pressureTime = 0;
      player.actionTimer = 0;
      player.action = 'idle';
      if (player.team === next.team || distance(player, next) >= 3.2) continue;
      const dx = player.x - next.x, dz = player.z - next.z;
      const d = Math.max(0.001, length(dx, dz));
      player.x = clamp(next.x + (d > 0.001 ? dx / d : 1) * 3.3, -23.5, 23.5);
      player.z = clamp(next.z + (d > 0.001 ? dz / d : -dir) * 3.3, -35.5, 35.5);
      player.vx = 0; player.vz = 0;
    }
    state.ball = { x: next.x, y: MATCH_FIELD.ballRadius, z: next.z, vx: 0, vy: 0, vz: 0, radius: MATCH_FIELD.ballRadius, owner: taker.id, lastTouched: taker.id };
    state.possessionTeam = next.team;
    if (next.team === 'home' && taker.role !== 'keeper') state.controlledId = taker.id;
    else if (!this.controlled || this.controlled.role === 'keeper') state.controlledId = 'h4';
    if (this.localMultiplayer && next.team === 'away' && taker.role !== 'keeper')
      state.awayControlledId = taker.id;
    state.attemptTime = 0;
    if (count) state.stats.attempts += 1;
    state.restart = { ...next, takerId: taker.id };
    this._previousOwner = taker.id;
    if (taker.role === 'keeper') this._keeperHold = 0.9;
    state.passTargetId = next.team === 'home' && taker.role !== 'keeper' ? this._choosePass(taker)?.id || null : null;
    if (this.localMultiplayer) state.awayPassTargetId =
      next.team === 'away' && taker.role !== 'keeper' ? this._choosePass(taker)?.id || null : null;
    for (const player of state.players) resetPlayerMotion(player);
  }

  _presentResult(result, restart) {
    if (this.state.phase !== 'playing') return;
    this.state.phase = 'result';
    this.state.result = result;
    this.state.restart = restart;
    this.state.charge = 0;
    this.state.passTargetId = null;
    if (this.localMultiplayer) {
      this.state.awayCharge = 0;
      this.state.awayPassTargetId = null;
    }
    this.state.ball.owner = null;
    this.state.possessionTeam = null;
    this._resultCountdown = result.kind === 'goal' ? 2.8 : 1.2;
    this._event(result.kind, result.title);
  }

  _finishMatch() {
    const state = this.state;
    state.phase = 'finished';
    state.elapsed = this._duration;
    state.match.remaining = 0;
    state.match.finished = true;
    state.charge = 0;
    state.passTargetId = null;
    if (this.localMultiplayer) {
      state.awayCharge = 0;
      state.awayPassTargetId = null;
    }
    state.restart = null;
    state.result = { kind: 'fulltime', title: 'PERTANDINGAN SELESAI', subtitle: `${this._teamName('home')} ${state.score.home} – ${state.score.away} ${this._teamName('away')}`, team: state.score.home === state.score.away ? null : state.score.home > state.score.away ? 'home' : 'away' };
    this._resumePhase = null;
    this._pendingEdges = {};
    this._pendingAwayEdges = {};
    this._event('fulltime', state.result.subtitle);
  }

  _substep(dt, input) {
    const state = this.state;
    if (state.phase !== 'playing' && state.phase !== 'result') return;
    for (const player of state.players) {
      player.closeControl = false;
      player.sprinting = false;
      setMotionIntent(player, 0, 0);
      player.actionTimer = Math.max(0, player.actionTimer - dt);
      player.tackleCooldown = Math.max(0, player.tackleCooldown - dt);
      if (player.actionTimer === 0) { player.action = length(player.vx, player.vz) > 0.25 ? 'run' : 'idle'; player.diveDirection = 0; }
    }
    if (state.phase === 'result') {
      for (const player of state.players) {
        player.vx *= Math.exp(-8 * dt); player.vz *= Math.exp(-8 * dt);
        player.x += player.vx * dt; player.z += player.vz * dt;
      }
      this._integrateBall(dt, false);
      this._advanceAnimation(dt);
      this._resultCountdown -= dt;
      if (this._resultCountdown <= 1e-8) this.continueAfterResult();
      return;
    }

    state.elapsed = Math.min(this._duration, state.elapsed + dt);
    state.match.remaining = Math.max(0, this._duration - state.elapsed);
    state.attemptTime += dt;
    this._kickLock = Math.max(0, this._kickLock - dt);
    this._touchClock = Math.max(0, this._touchClock - dt);
    this._restartProtection = Math.max(0, this._restartProtection - dt);
    if (this._kickInfo?.type === 'shot') this._shotAge += dt;
    if (this._previousOwner === state.ball.owner) this._ownerAge += dt;
    else { this._ownerAge = 0; this._previousOwner = state.ball.owner; }
    if (input.switchPressed) this._switchPlayer('home');
    if (this.localMultiplayer && input.away?.switchPressed) this._switchPlayer('away');
    const home = this.controlled;
    const away = this.localMultiplayer ? this._player(state.awayControlledId) : null;
    this._moveHuman(home, input, dt);
    if (away) this._moveHuman(away, input.away, dt);
    this._updateTeams(dt, input);
    this._updateKeepers(dt);
    this._resolvePlayerContacts();

    this._actHuman(home, input, dt);
    if (away) this._actHuman(away, input.away, dt);
    this._touchBall();
    this._integrateBall(dt, true);
    if (state.phase === 'playing') this._claimBall();
    state.possessionTeam = this._player(state.ball.owner)?.team || null;
    if (state.possessionTeam) this._stat(state.possessionTeam, 'possession', dt);
    this._advanceAnimation(dt);
    if (state.match.remaining <= 1e-8 && (state.phase === 'playing' || state.result?.kind !== 'goal')) this._finishMatch();
  }

  // Two humans can only control outfield players belonging to their team.
  _switchPlayer(team = 'home') {
    if (team === 'away' && !this.localMultiplayer) return;
    const state = this.state;
    const key = team === 'home' ? 'controlledId' : 'awayControlledId';
    const chargeKey = team === 'home' ? 'charge' : 'awayCharge';
    const owner = this._player(state.ball.owner);
    const candidates = this._outfield(team).filter(player => player.id !== state[key]);
    if (!candidates.length) return;
    const predicted = { x: state.ball.x + state.ball.vx * 0.18, z: state.ball.z + state.ball.vz * 0.18 };
    candidates.sort((a, b) => {
      const score = player => distance(player, predicted) - (owner?.id === player.id ? 7 : 0) - (this._kickInfo?.to === player.id ? 8 : 0);
      return score(a) - score(b);
    });
    state[key] = candidates[0].id;
    state[chargeKey] = 0;
    this._event('switch', `${candidates[0].name} kini dikendalikan ${team === 'home' ? 'Pemain 1' : 'Pemain 2'}.`);
  }

  _moveHuman(player, input, dt) {
    if (!player) return;
    const moveLength = length(input.moveX, input.moveZ);
    const scale = moveLength > 1 ? 1 / moveLength : 1;
    const charging = input.shootHeld && this.state.ball.owner === player.id;
    const sprinting = input.sprint && player.stamina > 0.08 && !charging && !input.closeControl;
    player.closeControl = input.closeControl;
    player.sprinting = sprinting && moveLength > 0.1;
    const maxSpeed = (input.closeControl ? 2.35 : sprinting ? 7.35 : 4.95) * (charging ? 0.68 : 1);
    this._movePlayer(player, input.moveX * scale * maxSpeed, input.moveZ * scale * maxSpeed, dt, input.closeControl ? 7.4 : sprinting ? 4.7 : 6.6);
    player.stamina = clamp(player.stamina + (player.sprinting
      ? -0.095 / ratingScale(player, 'stamina', 0.006)
      : 0.065 * ratingScale(player, 'stamina', 0.004)) * dt, 0, 1);
    if (input.tacklePressed) this._tackle(player);
  }

  _actHuman(player, input, dt) {
    if (!player) return;
    const state = this.state;
    const home = player.team === 'home';
    const chargeKey = home ? 'charge' : 'awayCharge';
    const passKey = home ? 'passTargetId' : 'awayPassTargetId';
    const charging = input.shootHeld && state.ball.owner === player.id;
    if (charging) state[chargeKey] = clamp(state[chargeKey] + dt / 0.9, 0, 1);
    else if (state.ball.owner !== player.id) state[chargeKey] = 0;
    if (state.ball.owner === player.id) state[passKey] = this._choosePass(player, input)?.id || null;
    else state[passKey] = this._kickInfo?.type === 'pass' && this._player(this._kickInfo.from)?.team === player.team
      ? this._kickInfo.to : null;
    if (input.passPressed) {
      const target = this._player(state[passKey]);
      if (target && state.ball.owner === player.id) this._pass(player, target);
    }
    if (input.shootReleased) { this._shoot(player, state[chargeKey], input.aimX); state[chargeKey] = 0; }
    else if (!input.shootHeld && state[chargeKey] > 0) state[chargeKey] = 0;
  }

  _movePlayer(player, desiredX, desiredZ, dt, responsiveness = 5.7) {
    const pace = ratingScale(player, 'sprintSpeed', 0.0025);
    desiredX *= pace; desiredZ *= pace;
    setMotionIntent(player, desiredX, desiredZ);
    const recovery = motionRecoveryScale(player);
    desiredX *= recovery; desiredZ *= recovery;
    const speed = length(player.vx, player.vz);
    const desiredSpeed = length(desiredX, desiredZ);
    const reverse = player.vx * desiredX + player.vz * desiredZ < -0.5;
    const agility = ratingScale(player, 'agility', 0.004);
    const acceleration = ratingScale(player, 'acceleration', 0.0055);
    const factor = 1 - Math.exp(-(desiredSpeed < 0.05 ? 7.8 * agility : responsiveness * acceleration * (reverse ? 0.72 * agility : 1)) * dt);
    player.vx = lerp(player.vx, desiredX, factor); player.vz = lerp(player.vz, desiredZ, factor);
    player.x += player.vx * dt; player.z += player.vz * dt;
    if (desiredSpeed > 0.15) {
      const turnLimit = (5.4 - Math.min(speed, 7.5) * 0.26) * dt * recovery * agility;
      player.heading += clamp(angleDifference(Math.atan2(desiredX, desiredZ), player.heading), -turnLimit, turnLimit);
    }
    if (Math.abs(player.x) > HALF_WIDTH - 0.35) { player.x = clamp(player.x, -HALF_WIDTH + 0.35, HALF_WIDTH - 0.35); player.vx *= 0.2; }
    if (Math.abs(player.z) > HALF_LENGTH - 0.3) { player.z = clamp(player.z, -HALF_LENGTH + 0.3, HALF_LENGTH - 0.3); player.vz *= 0.2; }
  }

  _seek(player, target, speed, dt, response = 5.7) {
    const dx = target.x - player.x, dz = target.z - player.z;
    const d = length(dx, dz);
    const magnitude = Math.min(speed, Math.max(0, d - 0.15) * 2.7);
    this._movePlayer(player, d > 0.001 ? dx / d * magnitude : 0, d > 0.001 ? dz / d * magnitude : 0, dt, response);
  }

  _updateTeams(dt, input) {
    // Preserve the proven flight-time movement and pickup behavior for an
    // already released GAME-01 pass, including home manual-receiver switching.
    const preservingKickoffPass = this.state.restart?.kind === 'kickoff'
      && this.state.elapsed < 2
      && (this._player(this.state.ball.owner)?.team === 'home'
        || this._kickInfo?.team === 'home');
    // Preserve opening scripted kick-off support positioning for the manually
    // selected pass target; tactical support takes over after the opening play.
    if (preservingKickoffPass || (!this.state.ball.owner && this._kickInfo?.type === 'pass')) {
      this._legacyLoosePassMovement(dt, input);
      return;
    }
    const state = this.state, ball = state.ball;
    const owner = this._player(ball.owner);
    // Use the original passing team while the ball travels, no new replay state.
    const attackingTeam = owner?.team ?? this._player(this._kickInfo?.from)?.team ?? state.possessionTeam;
    const orders = planTeamTactics({
      field: MATCH_FIELD, phase: state.phase,
      ball: { x: ball.x, z: ball.z, vx: ball.vx, vz: ball.vz, ownerId: ball.owner },
      attackingTeam, controlledId: state.controlledId, attackDirection: { home: -1, away: 1 },
      players: state.players.map(player => ({
        id: player.id, team: player.team, role: player.role, position: player.position,
        x: player.x, z: player.z, stamina: player.stamina,
        attributes: {
          offBall: (attribute(player, 'attackPositioning') - 1) / 98,
          defense: (attribute(player, 'defensiveAwareness') - 1) / 98,
        },
      })),
    });
    const intentions = new Map(orders.map(order => [order.id, order]));
    for (const team of ['home', 'away']) {
      const level = LEVELS[state.difficulty];
      const baseSpeed = team === 'home' ? 4.55 : level.speed;
      for (const player of this._outfield(team)) {
        if (player.id === state.controlledId || (this.localMultiplayer && player.id === state.awayControlledId)) continue;
        let order = intentions.get(player.id);
        const intendedReceiver = !owner && this._kickInfo?.type === 'pass' && this._kickInfo.to === player.id;
        if (player.id === owner?.id) {
          this._aiPossession(player, dt);
          continue;
        }
        // A slot instruction is evaluated only after the normal tactical
        // planner. Never override the human player, ball carrier, protected
        // pass receiver or a pre-existing pass corridor.
        const reservedReceiver = !owner && this._kickInfo?.type === 'pass'
          && this._player(this._kickInfo.from)?.team === team;
        if (!intendedReceiver && !reservedReceiver && player.id !== owner?.id) {
          order = applyPlayerInstruction(order, this._setup?.teams?.[team]?.instructions?.[player.position], {
            player, ball, possessionTeam: owner?.team ?? state.possessionTeam, direction: direction(team),
          });
        }
        let target = order?.target ?? { x: player.x, z: player.z };
        let speed = baseSpeed;
        // During an outgoing manual pass, reserve the receiving corridor for
        // the designated target. Uninvolved teammates must not cut across it
        // and accidentally collect the ball before the intended receiver.
        if (reservedReceiver && !intendedReceiver) target = { x: player.x, z: player.z };
        if (intendedReceiver) {
          // A released GAME-01 pass always takes precedence over a support run.
          const lead = clamp(distance(player, ball) / 22, 0.02, 0.28);
          target = { x: ball.x + ball.vx * lead, z: ball.z + ball.vz * lead };
          player.closeControl = team === 'home' ? input.closeControl
            : this.localMultiplayer ? Boolean(input.away?.closeControl) : true;
          speed = player.closeControl ? 3.2 : baseSpeed + 0.3;
        } else if (order?.mode === 'press') {
          speed = team === 'home' ? 4.45 : level.press;
        } else if (order?.mode === 'cover-press') speed = baseSpeed * .96;
        else if (order?.type === 'support') speed = baseSpeed * (.75 + .25 * order.urgency);
        // Simple, real tactical presets: nudge non-controlled supporting and
        // covering players upfield (attacking) or deeper (defensive).
        // Never alter a manually assigned pass receiver or pressing target.
        const style = this._setup?.teams?.[team]?.style ?? 'balanced';
        const posture = style === 'attacking' ? 2.1 : style === 'defensive' ? -2.1 : 0;
        if (posture && !intendedReceiver && !reservedReceiver
          && order?.mode !== 'press' && order?.mode !== 'cover-press') {
          target = { x: target.x, z: clamp(target.z + direction(team) * posture,
            -HALF_LENGTH + 2, HALF_LENGTH - 2) };
        }
        if (!intendedReceiver && !reservedReceiver && player.id !== owner?.id
          && order?.mode !== 'press' && order?.mode !== 'cover-press') {
          target = formationTarget(player.position, team, this._setup?.teams?.[team]?.formation,
            target, direction(team));
        }
        this._seek(player, target, speed, dt);
        const pressing = order?.mode === 'press' || order?.mode === 'cover-press';
        player.stamina = clamp(player.stamina + dt * (pressing ? -.009 : .035)
          * ratingScale(player, 'stamina', .004), 0, 1);
        if (owner && owner.team !== team && order?.mode === 'press'
          && distance(player, ball) < 1.3 && this._restartProtection <= 0) {
          player.pressureTime += dt;
          if (player.pressureTime >= (team === 'home' ? .29 : level.tackleDelay)
            / ratingScale(player, 'defensiveAwareness', .004)) this._tackle(player);
        } else player.pressureTime = Math.max(0, player.pressureTime - dt * 2);
      }
    }
  }

  _legacyLoosePassMovement(dt, input) {
    const state = this.state, ball = state.ball;
    const owner = this._player(ball.owner);
    for (const team of ['home', 'away']) {
      const dir = direction(team);
      const teamPlayers = this._outfield(team);
      const aiPlayers = teamPlayers.filter(player => player.id !== state.controlledId
        && (!this.localMultiplayer || player.id !== state.awayControlledId));
      const pursuers = [...aiPlayers].sort((a, b) => distance(a, ball) - distance(b, ball));
      const presser = pursuers[0];
      const owns = owner?.team === team;
      for (const player of aiPlayers) {
        const level = LEVELS[state.difficulty];
        const baseSpeed = team === 'home' ? 4.55 : level.speed;
        const qBall = ball.z * dir;
        let target, speed = baseSpeed;
        const intendedReceiver = !owner && this._kickInfo?.type === 'pass' && this._kickInfo.to === player.id;
        if (player.id === owner?.id) {
          this._aiPossession(player, dt);
          continue;
        } else if (intendedReceiver) {
          const lead = clamp(distance(player, ball) / 22, 0.02, 0.28);
          target = { x: ball.x + ball.vx * lead, z: ball.z + ball.vz * lead };
          player.closeControl = team === 'home' ? input.closeControl
            : this.localMultiplayer ? Boolean(input.away?.closeControl) : true;
          speed = player.closeControl ? 3.2 : baseSpeed + 0.3;
        } else if (!owns && player.id === presser?.id) {
          const anticipation = owner ? 0.22 : 0.15;
          target = { x: ball.x + (owner?.vx || ball.vx) * anticipation, z: ball.z + (owner?.vz || ball.vz) * anticipation };
          speed = team === 'home' ? 4.45 : level.press;
        } else {
          const side = player.position === 'LM' ? -1 : player.position === 'RM' ? 1 : 0;
          const lateral = team === 'home' ? 1 : -1;
          let q, x;
          if (owns || (!owner && this._player(this._kickInfo?.from)?.team === team)) {
            q = player.position === 'CB' ? clamp(qBall - 14, -25, 8) : player.position === 'ST' ? clamp(qBall + 12, -2, 29) : clamp(qBall + (player.position === 'RM' ? 3 : -2), -20, 26);
            x = side ? side * lateral * 11.5 + ball.x * 0.15 : ball.x * 0.3;
          } else {
            q = player.position === 'CB' ? clamp(qBall - 8, -28, -8) : player.position === 'ST' ? clamp(qBall + 7, -8, 14) : clamp(qBall - 2, -24, 5);
            x = side ? side * lateral * 8.5 + ball.x * 0.2 : ball.x * 0.35;
            // Each non-pressing midfielder shadows an opponent in its lane.
            const threats = this._outfield(otherTeam(team)).filter(opponent => opponent.id !== owner?.id);
            threats.sort((a, b) => (Math.abs(a.x - x) + Math.abs(a.z * dir - q) * 0.3) - (Math.abs(b.x - x) + Math.abs(b.z * dir - q) * 0.3));
            if (threats[0] && side && threats[0].z * dir < 12) { x = lerp(x, threats[0].x, 0.3); q = lerp(q, threats[0].z * dir - 2, 0.3); }
          }
          target = { x: clamp(x, -20, 20), z: q * dir };
          // Search for open lanes during AI possession. Preserve the legacy
          // user-controlled pass lanes so manual pass targeting stays stable.
          if (owns && owner?.id !== state.controlledId
            && (!this.localMultiplayer || owner?.id !== state.awayControlledId) && player.position !== 'CB') {
            target = chooseSupportPosition({
              player, target,
              opponents: this._outfield(otherTeam(team)),
              teammates: teamPlayers,
            }) ?? target;
          }
        }
        this._seek(player, target, speed, dt);
        player.stamina = Math.min(1, player.stamina + dt * 0.035 * ratingScale(player, 'stamina', 0.004));
        if (owner && owner.team !== team && player.id === presser?.id && distance(player, ball) < 1.3 && this._restartProtection <= 0) {
          player.pressureTime += dt;
          if (player.pressureTime >= (team === 'home' ? 0.29 : level.tackleDelay) / ratingScale(player, 'defensiveAwareness', 0.004)) this._tackle(player);
        } else player.pressureTime = Math.max(0, player.pressureTime - dt * 2);
      }
    }
  }

  _aiPossession(player, dt) {
    const state = this.state, ball = state.ball;
    const dir = direction(player.team);
    const opponents = this._outfield(otherTeam(player.team));
    const nearest = [...opponents].sort((a, b) => distance(a, player) - distance(b, player))[0];
    const pressure = nearest ? distance(nearest, player) : 99;
    const distanceToGoal = HALF_LENGTH - player.z * dir;
    const target = this._chooseAiPass(player);
    const advance = target ? (target.z - player.z) * dir : -99;
    const goalPoint = { x: 0, z: HALF_LENGTH * dir };
    const clearShot = opponents.every(opponent => segmentDistance(opponent, ball, goalPoint).distance > 1.1);
    if (this._ownerAge > 0.55 && distanceToGoal < 23 && Math.abs(player.x) < 17 && (clearShot || distanceToGoal < 13 || this._ownerAge > 2.3)) {
      this._shoot(player, clamp(0.25 + distanceToGoal / 65, 0.3, 0.64));
    } else if (target && this._ownerAge > 0.72 && ((pressure < 4.2 && advance > -9) || (this._ownerAge > 2.2 && advance > 1.5) || this._ownerAge > 4.2)) {
      this._pass(player, target);
    }
    let targetX = player.x * 0.65;
    if (nearest && pressure < 6 && (nearest.z - player.z) * dir > -0.5) {
      const evade = Math.abs(player.x - nearest.x) > 0.6 ? Math.sign(player.x - nearest.x) : (player.number % 2 ? -1 : 1);
      targetX = clamp(player.x + evade * 5.2, -17.5, 17.5);
    }
    player.closeControl = pressure < 2.3;
    const speed = (player.team === 'home' ? 4.1 : LEVELS[state.difficulty].speed) * (player.closeControl ? 0.73 : 1);
    this._seek(player, { x: targetX, z: dir * (HALF_LENGTH - 3.3) }, speed, dt, 5.1);
    player.stamina = Math.min(1, player.stamina + dt * 0.015 * ratingScale(player, 'stamina', 0.004));
  }

  // AI outfield selection only: manual aiming and keeper distribution retain
  // their existing selector. No decision state is added to match snapshots.
  _chooseAiPass(from) {
    const state = this.state, level = LEVELS[state.difficulty];
    const candidates = this._outfield(from.team)
      .filter(player => player.id !== from.id)
      .map(player => ({ id: player.id, x: player.x, z: player.z, vx: player.vx, vz: player.vz }));
    const opponents = state.players.filter(player => player.team !== from.team).map(player => {
      let maxSpeed, controlRadius = 0.94;
      if (player.role === 'keeper') {
        const lateralSpeed = level.keeper * ratingScale(player, 'gkPositioning', 0.0025);
        // Bound both lateral dive and longitudinal movement. The selector's
        // 2D reach disk conservatively omits the keeper's area/height limits.
        maxSpeed = Math.hypot(lateralSpeed * 1.3, 2.8);
        controlRadius = Math.max(
          0.68 * ratingScale(player, 'gkPositioning', 0.003),
          level.reach * ratingScale(player, 'gkDiving', 0.003),
        );
      } else {
        // A controlled opponent may sprint during the ball's flight.
        maxSpeed = player.id === state.controlledId || (this.localMultiplayer && player.id === state.awayControlledId) ? 7.35
          : player.team === 'home' ? 4.55 : Math.max(level.speed, level.press);
      }
      return {
        x: player.x, z: player.z, vx: player.vx, vz: player.vz,
        maxSpeed: maxSpeed * ratingScale(player, 'sprintSpeed', 0.0025),
        controlRadius,
      };
    });
    const receiverId = chooseAiPass({
      ball: { x: state.ball.x, z: state.ball.z },
      passer: { id: from.id, x: from.x, z: from.z },
      candidates, opponents, attackDirection: direction(from.team),
    });
    // A rejected set stays null even after the possession timeout; existing
    // _aiPossession movement then continues carrying/evading with the ball.
    return receiverId === null ? null : this._player(receiverId);
  }

  _choosePass(from, input = {}) {
    const dir = direction(from.team);
    const inputLength = length(finite(input.moveX), finite(input.moveZ));
    const candidates = this._outfield(from.team).filter(player => player.id !== from.id && distance(from, player) > 2.2 && distance(from, player) < 35);
    const opponents = this.state.players.filter(player => player.team !== from.team);
    let best = null, bestScore = -Infinity;
    for (const to of candidates) {
      const dx = to.x - from.x, dz = to.z - from.z;
      const d = length(dx, dz);
      const openness = Math.min(8, ...opponents.map(opponent => distance(opponent, to)));
      let laneRisk = 0;
      for (const opponent of opponents) {
        const lane = segmentDistance(opponent, from, to);
        if (lane.t > 0.07 && lane.t < 0.95) laneRisk += Math.max(0, 2.1 - lane.distance) * 3.2;
      }
      const directional = inputLength > 0.12 ? (dx * input.moveX + dz * input.moveZ) / (d * inputLength) * 12 : 0;
      const score = dz * dir * 0.4 + openness * 0.85 - Math.abs(d - 13) * 0.27 - laneRisk + directional;
      if (score > bestScore) { best = to; bestScore = score; }
    }
    return best;
  }

  _pass(from, to) {
    const state = this.state;
    if (state.ball.owner !== from.id || this._kickLock > 0 || !to || to.team !== from.team || from.motion?.recovery > 0.1) return false;
    if (!isBallInStrikeReach(from, state.ball)) {
      if (from.id === state.controlledId || (this.localMultiplayer && from.id === state.awayControlledId)) this._event('reach', 'Bola terlalu jauh. Dekati bola sebelum menendang.');
      return false;
    }
    const lead = clamp(distance(from, to) / 21, 0.12, 0.85) * 0.38;
    const targetX = clamp(to.x + to.vx * lead, -23, 23), targetZ = clamp(to.z + to.vz * lead, -34.5, 34.5);
    const dx = targetX - state.ball.x, dz = targetZ - state.ball.z, d = length(dx, dz);
    if (d < 0.5) return false;
    const speed = clamp(10.4 + d * 0.57, 11, 24);
    if (from.role === 'keeper') state.ball.y = 0.35;
    const passing = from.role === 'keeper' ? 'gkKicking' : d > 20 ? 'longPassing' : 'shortPassing';
    const angle = Math.atan2(dx, dz) + techniqueError(from, passing, state.stats.teams[from.team].passes, 0.045);
    this._kick(Math.sin(angle) * speed, from.role === 'keeper' ? 0.7 : 0.32, Math.cos(angle) * speed, from, 'pass', speed / 24);
    this._kickInfo = { type: 'pass', from: from.id, to: to.id, team: from.team };
    state.passTargetId = from.team === 'home' ? to.id : null;
    if (this.localMultiplayer && from.team === 'away') state.awayPassTargetId = to.id;
    this._stat(from.team, 'passes');
    if (from.team === 'home') state.charge = 0;
    else if (this.localMultiplayer) state.awayCharge = 0;
    this._event('pass', `${from.name} mengumpan ke ${to.name}.`);
    return true;
  }

  _shoot(player, charge = 0.2, aimX) {
    const state = this.state;
    if (state.ball.owner !== player.id || this._kickLock > 0 || state.ball.y > 0.8 || player.role === 'keeper' || player.motion?.recovery > 0.1) return false;
    if (!isBallInStrikeReach(player, state.ball)) {
      if (player.id === state.controlledId || (this.localMultiplayer && player.id === state.awayControlledId)) this._event('reach', 'Bola terlalu jauh. Dekati bola sebelum menendang.');
      return false;
    }
    const dir = direction(player.team), power = Math.max(0.12, charge);
    const keeper = state.players.find(p => p.team !== player.team && p.role === 'keeper');
    let targetX = Math.abs(finite(aimX)) > 0.12 ? aimX * 3.05 : (keeper?.x > 0.15 ? -2.3 : keeper?.x < -0.15 ? 2.3 : player.x <= 0 ? 2.2 : -2.2);
    if (player.id !== state.controlledId && (!this.localMultiplayer || player.id !== state.awayControlledId) && !Number.isFinite(aimX)) {
      // Deterministic variation in placement avoids identical scripted shots
      // after every kickoff while keeping both saving and finishing possible.
      const placement = 0.5 + 0.5 * Math.sin((state.stats.teams[player.team].shots + 1) * 2.399963 + player.number);
      targetX = Math.sign(targetX) * (0.85 + 1.95 * placement);
    }
    const desiredHeading = Math.atan2(targetX - state.ball.x, dir * HALF_LENGTH - state.ball.z);
    targetX += (Math.sin(angleDifference(player.heading, desiredHeading)) * 0.34 + player.vx * 0.04)
      / ratingScale(player, 'finishing', 0.006);
    const dx = targetX - state.ball.x, dz = dir * (HALF_LENGTH + 0.35) - state.ball.z;
    const d = Math.max(1, length(dx, dz)), speed = (23.5 + power * 14) * ratingScale(player, 'shotPower', 0.0025);
    const flightTime = d / speed;
    const targetHeight = 0.3 + power * 0.88;
    const vy = clamp((targetHeight - state.ball.y + 0.5 * GRAVITY * flightTime * flightTime) / flightTime, 0.85, 10.2);
    const angle = Math.atan2(dx, dz) + techniqueError(player, 'finishing', state.stats.teams[player.team].shots, 0.04);
    this._kick(Math.sin(angle) * speed, vy, Math.cos(angle) * speed, player, 'shot', power);
    this._kickInfo = { type: 'shot', from: player.id, team: player.team };
    this._shotAge = 0;
    this._stat(player.team, 'shots');
    this._event('shot', `${player.name} melepaskan tembakan!`);
    return true;
  }

  _kick(vx, vy, vz, player, kind, power) {
    const ball = this.state.ball;
    ball.owner = null; ball.lastTouched = player.id;
    ball.vx = vx; ball.vy = vy; ball.vz = vz;
    player.action = 'kick'; player.actionTimer = 0.38; player.kickHeading = Math.atan2(vx, vz);
    registerBallContact(player, ball, kind, { heading: player.kickHeading, power });
    this._kickLock = 0.2; this._touchClock = 0.18;
    this.state.possessionTeam = null;
  }

  _tackle(player) {
    const state = this.state, ball = state.ball;
    if (player.tackleCooldown > 0 || player.role === 'keeper' || player.motion?.recovery > 0.1) return false;
    // Recovery follows the tackle animation; skill changes contact reach, not
    // whether an otherwise ready input remains silently locked out.
    player.tackleCooldown = 0.85;
    player.action = 'tackle'; player.actionTimer = 0.34;
    player.contact = null;
    player.kickHeading = Math.atan2(ball.x - player.x, ball.z - player.z);
    player.pressureTime = 0;
    const owner = this._player(ball.owner);
    const reach = 1.32 * ratingScale(player, 'tackling', 0.002);
    if (owner?.team === player.team || ball.y > 0.77 || distance(player, ball) > reach || (owner && distance(player, owner) > 1.95) || this._kickLock > 0.1 || this._restartProtection > 0) return false;
    this._stat(player.team, 'tackles');
    this._receiveBall(player, true);
    if (owner && owner.id !== player.id) applyBalanceImpulse(owner, owner.x - player.x, owner.z - player.z, 0.9 / ratingScale(owner, 'strength', 0.004));
    player.action = 'tackle'; player.actionTimer = 0.34;
    this._event('tackle', `${player.name} merebut bola.`);
    return true;
  }

  _touchBall() {
    const ball = this.state.ball, owner = this._player(ball.owner);
    if (!owner) return;
    if (owner.role === 'keeper') {
      ball.x = owner.x + Math.sin(owner.heading) * 0.38;
      ball.z = owner.z + Math.cos(owner.heading) * 0.38;
      ball.y = 0.98; ball.vx = 0; ball.vy = 0; ball.vz = 0;
      return;
    }
    if (distance(owner, ball) > 2.35 || ball.y > 1.15) { ball.owner = null; return; }
    if (this._touchClock > 0 || this._kickLock > 0 || owner.motion?.recovery > 0.1) return;
    // An overhit ball continues freely until a foot can reach it again. This
    // removes corrective impulses from farther away without snapping the ball.
    if (distance(owner, ball) > 1.12) return;
    const speed = length(owner.vx, owner.vz), moving = speed > 0.25;
    const fx = moving ? owner.vx / speed : Math.sin(owner.heading), fz = moving ? owner.vz / speed : Math.cos(owner.heading);
    const touchScale = 1 / ratingScale(owner, 'dribbling', 0.003);
    const lead = (owner.closeControl ? (moving ? 0.43 : 0.47) : moving ? (owner.sprinting ? 1.04 : 0.77) : 0.66) * touchScale;
    const gain = owner.closeControl ? 7.8 : moving ? 5.4 : 6.5;
    const beforeVX = ball.vx, beforeVZ = ball.vz;
    ball.vx = owner.vx + (owner.x + fx * lead - ball.x) * gain;
    ball.vz = owner.vz + (owner.z + fz * lead - ball.z) * gain;
    const speedLimit = owner.closeControl ? 6.2 : 11, ballSpeed = length(ball.vx, ball.vz);
    if (ballSpeed > speedLimit) { ball.vx *= speedLimit / ballSpeed; ball.vz *= speedLimit / ballSpeed; }
    if (moving && ball.y < 0.15) ball.vy = owner.closeControl ? 0.08 : speed > 5.3 ? 0.38 : 0.17;
    ball.lastTouched = owner.id;
    if (length(ball.vx - beforeVX, ball.vz - beforeVZ) > 0.15) registerBallContact(owner, ball, 'dribble', {
      heading: Math.atan2(fx, fz), power: clamp(speed / 9, 0.12, 0.85),
    });
    this._touchClock = (owner.closeControl ? 0.095 : moving ? (owner.sprinting ? 0.24 : 0.17) : 0.1) * touchScale;
  }

  _claimBall() {
    const state = this.state, ball = state.ball;
    if (ball.owner || this._kickLock > 0 || ball.y > 0.8) return;
    const players = state.players.filter(player => player.role !== 'keeper').sort((a, b) => distance(a, ball) - distance(b, ball));
    for (const player of players) {
      if (player.motion?.recovery > 0.12) continue;
      const d = distance(player, ball);
      if (d > 0.94) continue;
      if (this._kickInfo?.type === 'shot' && length(ball.vx, ball.vz) > 17) {
        if (d < 0.46) {
          ball.vx = ball.vx * 0.2 + player.vx * 0.4;
          ball.vz = -ball.vz * 0.16 + direction(player.team) * 2.3;
          ball.vy = 0.8; ball.lastTouched = player.id;
          this._kickInfo = null; this._kickLock = 0.12;
          registerBallContact(player, ball, 'block', { heading: Math.atan2(ball.vx, ball.vz), power: 0.7 });
          this._event('block', `${player.name} memblok tembakan.`);
        }
        return;
      }
      this._receiveBall(player);
      return;
    }
  }

  _receiveBall(player, tackle = false) {
    const state = this.state, ball = state.ball;
    const contact = distance(player, ball), incomingSpeed = length(ball.vx, ball.vz), playerSpeed = length(player.vx, player.vz);
    const relativeX = ball.vx - player.vx, relativeZ = ball.vz - player.vz;
    const relativeSpeed = length(relativeX, relativeZ);
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    const facing = contact > 0.001 ? clamp(((ball.x - player.x) * fx + (ball.z - player.z) * fz) / contact, -1, 1) : 1;
    const difficulty = clamp(clamp((relativeSpeed - 5) / 19, 0, 1) * 0.48 + clamp(playerSpeed / 7.35, 0, 1) * 0.14 + (1 - facing) * 0.09 + (player.sprinting ? 0.26 : 0) - (player.closeControl ? 0.34 : 0) + (80 - attribute(player, 'ballControl')) / 220, 0, 1);
    const retention = player.closeControl ? lerp(0.045, 0.2, difficulty) : lerp(0.095, 0.39, difficulty);
    const push = (playerSpeed > 0.25 ? 0.18 + difficulty * 0.85 : 0.1) * (player.closeControl ? 0.6 : 1);
    const carryX = playerSpeed > 0.25 ? player.vx / playerSpeed : fx, carryZ = playerSpeed > 0.25 ? player.vz / playerSpeed : fz;
    if (!tackle && this._kickInfo?.type === 'pass' && this._kickInfo.team === player.team && this._kickInfo.from !== player.id) this._stat(player.team, 'completedPasses');
    ball.owner = player.id; ball.lastTouched = player.id;
    ball.vx = player.vx * (player.closeControl ? 0.88 : 0.98) + relativeX * retention + carryX * push;
    ball.vz = player.vz * (player.closeControl ? 0.88 : 0.98) + relativeZ * retention + carryZ * push;
    ball.vy = Math.max(0, ball.vy * lerp(0.08, 0.35, difficulty));
    this._touchClock = player.closeControl ? lerp(0.055, 0.13, difficulty) : lerp(0.075, 0.27, difficulty);
    this._kickLock = tackle ? 0.1 : 0.035;
    this._ownerAge = 0;
    this._previousOwner = player.id;
    player.action = 'receive'; player.actionTimer = 0.32;
    player.receiveSide = ((ball.x - player.x) * fz - (ball.z - player.z) * fx) < 0 ? -1 : 1;
    registerBallContact(player, ball, tackle ? 'tackle' : 'receive', {
      heading: length(ball.vx, ball.vz) > 0.1 ? Math.atan2(ball.vx, ball.vz) : player.heading, power: clamp(incomingSpeed / 25, 0.1, 1),
    });
    const quality = difficulty >= 0.5 || (!player.closeControl && playerSpeed > 5.8) ? 'heavy' : 'clean';
    state.lastTouch = { playerId: player.id, quality, incomingSpeed, outgoingSpeed: length(ball.vx, ball.vz), time: state.elapsed, controlMode: player.closeControl ? 'close' : player.sprinting ? 'sprint' : 'normal', foot: player.contact.foot, contactId: player.contact.id };
    if (player.role !== 'keeper') {
      if (player.team === 'home') state.controlledId = player.id;
      else if (this.localMultiplayer) state.awayControlledId = player.id;
    }
    state.possessionTeam = player.team;
    this._kickInfo = null;
    if (!tackle) this._event('receive', `${player.name}: ${quality === 'heavy' ? 'sentuhan memanjang' : 'bola terkontrol'}.`);
  }

  _updateKeepers(dt) {
    const state = this.state, ball = state.ball;
    for (const keeper of state.players.filter(player => player.role === 'keeper')) {
      const dir = direction(keeper.team), ownGoal = -dir * HALF_LENGTH;
      const level = LEVELS[state.difficulty];
      if (ball.owner === keeper.id) {
        keeper.heading = dir < 0 ? Math.PI : 0;
        this._movePlayer(keeper, 0, 0, dt);
        this._keeperHold -= dt;
        if (this._keeperHold <= 0) {
          const target = this._choosePass(keeper) || this._outfield(keeper.team).sort((a, b) => distance(a, keeper) - distance(b, keeper))[0];
          if (!this._pass(keeper, target)) this._keeperHold = 0.1;
        }
        continue;
      }
      const keeperZ = ownGoal + dir * 1.45;
      let targetX = clamp(ball.x * 0.12, -1.5, 1.5), targetZ = keeperZ;
      const incoming = !ball.owner && ball.vz * -dir > 2 && ball.z * -dir < HALF_LENGTH;
      if (incoming) {
        const time = (keeperZ - ball.z) / ball.vz;
        if (this._shotAge >= level.reaction / ratingScale(keeper, 'gkReflexes', 0.009) || this._kickInfo?.type !== 'shot') {
          targetX = clamp(ball.x + ball.vx * clamp(time, 0, 1.1), -3.15, 3.15);
          if (time > 0 && time < 0.34 && Math.abs(targetX - keeper.x) > 0.6 && keeper.action !== 'dive') {
            keeper.action = 'dive'; keeper.actionTimer = 0.85; keeper.diveDirection = Math.sign(targetX - keeper.x) || 1;
          }
        } else targetX = keeper.x;
      }
      const looseNear = !ball.owner && Math.abs(ball.x) < 9 && ball.z * -dir > HALF_LENGTH - 10 && length(ball.vx, ball.vz) < 5;
      if (looseNear) { targetX = ball.x; targetZ = clamp(ball.z, Math.min(ownGoal + dir * 1.1, ownGoal + dir * 8), Math.max(ownGoal + dir * 1.1, ownGoal + dir * 8)); }
      const keeperSpeed = level.keeper * ratingScale(keeper, 'gkPositioning', 0.0025);
      let vx = clamp((targetX - keeper.x) * 5.2, -keeperSpeed, keeperSpeed);
      if (keeper.action === 'dive') vx = keeper.actionTimer > 0.4 ? keeper.diveDirection * keeperSpeed * 1.3 : 0;
      this._movePlayer(keeper, vx, clamp((targetZ - keeper.z) * 4, -2.8, 2.8), dt, 10);
      keeper.x = clamp(keeper.x, -10, 10);
      keeper.heading = Math.atan2(ball.x - keeper.x, ball.z - keeper.z);
    }
  }

  _keeperContact(old) {
    const state = this.state, ball = state.ball;
    if (this._player(ball.owner)?.role === 'keeper') return false;
    for (const keeper of state.players.filter(player => player.role === 'keeper')) {
      const dir = direction(keeper.team);
      // A released distribution starts inside the keeper's catching radius.
      // Let that physical release clear the hands before allowing re-contact.
      if (this._kickInfo?.from === keeper.id && this._kickLock > 0) continue;
      if (ball.z * -dir > HALF_LENGTH || ball.z * -dir < HALF_LENGTH - 11 || Math.abs(ball.x) > 13) continue;
      if (this._player(ball.owner)?.team === keeper.team) continue;
      const segment = segmentDistance(keeper, old, ball);
      const nearestY = lerp(old.y, ball.y, segment.t);
      const diving = keeper.action === 'dive';
      const reach = (diving ? LEVELS[state.difficulty].reach : 0.68) * ratingScale(keeper, diving ? 'gkDiving' : 'gkPositioning', 0.003);
      const height = (diving ? 1.9 : 2.15) * ratingScale(keeper, 'gkDiving', 0.001);
      if (segment.distance > reach || nearestY > height || nearestY < 0) continue;
      if (this._kickInfo?.type === 'shot' && this._kickInfo.team !== keeper.team) this._stat(keeper.team, 'saves');
      const speed = length(ball.vx, ball.vz);
      ball.owner = keeper.id; ball.lastTouched = keeper.id;
      ball.vx = 0; ball.vy = 0; ball.vz = 0;
      this._keeperHold = (diving || speed > 15 ? 1.05 : 0.72) / ratingScale(keeper, 'gkHandling', 0.003);
      this._kickInfo = null; this._kickLock = 0.12;
      this._ownerAge = 0; this._previousOwner = keeper.id;
      state.possessionTeam = keeper.team;
      if (!diving && speed > 12) { keeper.action = 'dive'; keeper.actionTimer = 0.85; keeper.diveDirection = Math.sign(ball.x - keeper.x) || 1; }
      this._event('save', `${keeper.name} mengamankan bola.`);
      this._touchBall();
      return true;
    }
    return false;
  }

  _resolvePlayerContacts() {
    const players = this.state.players;
    for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.x - a.x, dz = b.z - a.z, d = length(dx, dz), min = 0.62;
      if (d >= min) continue;
      const nx = d > 0.0001 ? dx / d : 1, nz = d > 0.0001 ? dz / d : 0;
      a.x -= nx * (min - d) * 0.5; a.z -= nz * (min - d) * 0.5;
      b.x += nx * (min - d) * 0.5; b.z += nz * (min - d) * 0.5;
      const relative = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (relative < 0) { a.vx += relative * nx * 0.3; a.vz += relative * nz * 0.3; b.vx -= relative * nx * 0.3; b.vz -= relative * nz * 0.3; }
      if (relative < -3.2 && a.team !== b.team && a.role !== 'keeper' && b.role !== 'keeper') {
        const slower = length(a.vx, a.vz) <= length(b.vx, b.vz) ? a : b;
        const sign = slower === a ? -1 : 1;
        applyBalanceImpulse(slower, nx * sign, nz * sign, clamp(-relative / 10, 0.25, 0.65) / ratingScale(slower, 'balance', 0.004));
      }
    }
  }

  _advanceAnimation(dt) {
    for (const player of this.state.players) {
      player.animationSpeed += (length(player.vx, player.vz) - player.animationSpeed) * (1 - Math.exp(-12 * dt));
      player.animationPhase += dt * (2.5 + player.animationSpeed * 1.5) * clamp(player.animationSpeed / 0.8, 0, 1);
      advancePlayerMotion(player, dt);
    }
  }

  _integrateBall(dt, inPlay) {
    const state = this.state, ball = state.ball;
    if (this._player(ball.owner)?.role === 'keeper') return;
    const old = { x: ball.x, y: ball.y, z: ball.z };
    ball.vy -= GRAVITY * dt;
    const grounded = ball.y <= MATCH_FIELD.ballRadius + 0.012 && ball.vy <= 0;
    const drag = Math.exp(-(grounded ? 0.43 : 0.055) * dt);
    ball.vx *= drag; ball.vz *= drag;
    if (grounded) {
      const speed = length(ball.vx, ball.vz), next = Math.max(0, speed - 0.46 * dt);
      if (speed > 0) { ball.vx *= next / speed; ball.vz *= next / speed; }
    }
    ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.z += ball.vz * dt;
    if (ball.y < MATCH_FIELD.ballRadius) { ball.y = MATCH_FIELD.ballRadius; ball.vy = Math.abs(ball.vy) > 1 ? -ball.vy * 0.52 : 0; }
    this._collideGoalFrame(old, dt);
    if (inPlay && this._keeperContact(old)) return;
    if (inPlay) this._checkBoundary(old);
    if (state.result?.kind === 'goal') this._containGoalNet(state.result.goalZ);
    else if (!inPlay) { ball.vx *= Math.exp(-2.5 * dt); ball.vz *= Math.exp(-2.5 * dt); }
  }

  _checkBoundary(old) {
    const state = this.state, ball = state.ball, radius = MATCH_FIELD.ballRadius;
    // Determine which whole-ball boundary was crossed first in this substep.
    const crossings = [];
    for (const sign of [-1, 1]) {
      if (ball.z * sign - radius > HALF_LENGTH) {
        const t = (sign * (HALF_LENGTH + radius) - old.z) / (ball.z - old.z || 1e-12);
        crossings.push({ axis: 'z', sign, t: clamp(t, 0, 1) });
      }
      if (ball.x * sign - radius > HALF_WIDTH) {
        const t = (sign * (HALF_WIDTH + radius) - old.x) / (ball.x - old.x || 1e-12);
        crossings.push({ axis: 'x', sign, t: clamp(t, 0, 1) });
      }
    }
    if (!crossings.length) return;
    crossings.sort((a, b) => a.t - b.t);
    const crossing = crossings[0];
    const last = this._player(ball.lastTouched);
    const lastTeam = last?.team || 'home';
    const crossX = lerp(old.x, ball.x, crossing.t), crossY = lerp(old.y, ball.y, crossing.t), crossZ = lerp(old.z, ball.z, crossing.t);
    if (crossing.axis === 'x') {
      const team = otherTeam(lastTeam);
      this._presentResult({ kind: 'kickin', title: 'BOLA KELUAR', subtitle: `${this._teamName(team)} melakukan tendangan ke dalam.`, team }, { kind: 'kickin', team, x: crossing.sign * (HALF_WIDTH - 0.5), z: clamp(crossZ, -34.5, 34.5) });
      return;
    }
    const goalZ = crossing.sign * HALF_LENGTH;
    const scoringTeam = crossing.sign < 0 ? 'home' : 'away', defendingTeam = otherTeam(scoringTeam);
    const crossedNow = old.z * crossing.sign - radius <= HALF_LENGTH;
    if (crossedNow && Math.abs(crossX) + radius < HALF_GOAL && crossY + radius < MATCH_FIELD.goalHeight) {
      state.score[scoringTeam] += 1;
      state.stats.goals += 1;
      if (scoringTeam === 'home') { state.stats.streak += 1; state.stats.bestStreak = Math.max(state.stats.bestStreak, state.stats.streak); }
      else state.stats.streak = 0;
      const ownGoal = last?.team === defendingTeam;
      this._presentResult({ kind: 'goal', title: 'GOL!', subtitle: `${this._teamName(scoringTeam)}${last ? ` · ${last.name}${ownGoal ? ' (gol bunuh diri)' : ''}` : ''}`, team: scoringTeam, goalZ, scorerId: last?.id || null }, { kind: 'kickoff', team: defendingTeam, x: 0, z: 0 });
    } else if (lastTeam === defendingTeam) {
      this._presentResult({ kind: 'corner', title: 'SEPAK POJOK', subtitle: `Bola terakhir mengenai ${this._teamName(defendingTeam)}.`, team: scoringTeam, goalZ }, { kind: 'corner', team: scoringTeam, x: (crossX < 0 ? -1 : 1) * (HALF_WIDTH - 0.6), z: goalZ - crossing.sign * 0.65, goalZ });
    } else {
      this._presentResult({ kind: 'goalkick', title: 'TENDANGAN GAWANG', subtitle: `${this._teamName(defendingTeam)} membangun serangan.`, team: defendingTeam, goalZ }, { kind: 'goalkick', team: defendingTeam, x: crossX < 0 ? -2.5 : 2.5, z: goalZ - crossing.sign * 4.2, goalZ });
    }
  }

  _containGoalNet(goalZ) {
    const ball = this.state.ball, sign = Math.sign(goalZ), radius = MATCH_FIELD.ballRadius;
    if (ball.z * sign < HALF_LENGTH) return;
    const back = HALF_LENGTH + 2.25 - radius;
    if (ball.z * sign > back) { ball.z = sign * back; ball.vz = -sign * Math.abs(ball.vz) * 0.14; ball.vx *= 0.55; }
    if (Math.abs(ball.x) > HALF_GOAL - radius) { ball.x = clamp(ball.x, -HALF_GOAL + radius, HALF_GOAL - radius); ball.vx *= -0.18; }
    if (ball.y > MATCH_FIELD.goalHeight - radius) { ball.y = MATCH_FIELD.goalHeight - radius; ball.vy = -Math.abs(ball.vy) * 0.2; }
  }

  /** Swept sphere/cylinder contacts prevent fast shots tunnelling through posts. */
  _collideGoalFrame(old, dt) {
    const ball = this.state.ball, radius = MATCH_FIELD.ballRadius + POST_RADIUS;
    const dx = ball.x - old.x, dy = ball.y - old.y, dz = ball.z - old.z;
    let hit = null;
    const sweep = (u, v, du, dv, accept, axis) => {
      const a = du * du + dv * dv;
      if (a < 1e-12) return;
      const b = 2 * (u * du + v * dv), c = u * u + v * v - radius * radius;
      const discriminant = b * b - 4 * a * c;
      if (discriminant < 0) return;
      const t = (-b - Math.sqrt(discriminant)) / (2 * a);
      if (t < 0 || t > 1 || (hit && hit.t <= t) || !accept(t)) return;
      const n = (u + du * t) / radius, nz = (v + dv * t) / radius;
      hit = axis === 'post' ? { t, nx: n, ny: 0, nz } : { t, nx: 0, ny: n, nz };
    };
    for (const goalZ of [-HALF_LENGTH, HALF_LENGTH]) {
      for (const postX of [-HALF_GOAL - POST_RADIUS, HALF_GOAL + POST_RADIUS]) {
        sweep(old.x - postX, old.z - goalZ, dx, dz, t => old.y + dy * t <= MATCH_FIELD.goalHeight + POST_RADIUS + radius, 'post');
      }
      sweep(old.y - MATCH_FIELD.goalHeight - POST_RADIUS, old.z - goalZ, dy, dz, t => Math.abs(old.x + dx * t) <= HALF_GOAL + POST_RADIUS, 'bar');
    }
    if (!hit) return;
    const dot = ball.vx * hit.nx + ball.vy * hit.ny + ball.vz * hit.nz;
    if (dot >= 0) return;
    ball.vx -= 1.72 * dot * hit.nx; ball.vy -= 1.72 * dot * hit.ny; ball.vz -= 1.72 * dot * hit.nz;
    const remain = (1 - hit.t) * dt;
    ball.x = old.x + dx * hit.t + hit.nx * 0.003 + ball.vx * remain;
    ball.y = Math.max(MATCH_FIELD.ballRadius, old.y + dy * hit.t + hit.ny * 0.003 + ball.vy * remain);
    ball.z = old.z + dz * hit.t + hit.nz * 0.003 + ball.vz * remain;
    ball.owner = null;
    this._kickLock = Math.max(this._kickLock, 0.1);
    this._event('post', hit.ny ? 'Membentur mistar!' : 'Membentur tiang!');
  }
}
