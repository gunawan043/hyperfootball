/**
 * A bounded, browser-independent replay of recorded simulation snapshots.
 * Playback never steps the live simulation or shares its mutable state.
 */

const EPSILON = 1e-8;
const TAU = Math.PI * 2;
const SPEEDS = [0.25, 0.5, 1];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const clone = value => structuredClone(value);
const validState = state => state && typeof state === 'object' && Array.isArray(state.players) && state.ball && typeof state.ball === 'object';
const finiteOr = (value, fallback) => Number.isFinite(value) ? value : fallback;
const scalar = (a, b, alpha) => a + (b - a) * alpha;
const angle = (a, b, alpha) => {
  const delta = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const value = a + delta * alpha;
  return ((value + Math.PI) % TAU + TAU) % TAU - Math.PI;
};

function interpolateFields(result, before, after, fields, alpha) {
  for (const field of fields) {
    if (Number.isFinite(before[field]) && Number.isFinite(after[field])) {
      result[field] = scalar(before[field], after[field], alpha);
    }
  }
}

function resetBetween(before, after) {
  return (Number.isFinite(before.stats?.attempts) && Number.isFinite(after.stats?.attempts) && before.stats.attempts !== after.stats.attempts)
    || before.scenario !== after.scenario
    || before.mode !== after.mode
    || before.setupRevision !== after.setupRevision
    || (Number.isFinite(before.attemptTime) && Number.isFinite(after.attemptTime) && after.attemptTime + EPSILON < before.attemptTime)
    || (Number.isFinite(before.elapsed) && Number.isFinite(after.elapsed) && after.elapsed + EPSILON < before.elapsed);
}

function interpolateMotion(player, previous, next, alpha) {
  const beforeMotion = previous.motion, afterMotion = next.motion;
  if (beforeMotion && afterMotion && beforeMotion.epoch === afterMotion.epoch) {
    interpolateFields(player.motion, beforeMotion, afterMotion,
      ['leanForward', 'leanSide', 'turnRate', 'brake', 'drive', 'speed', 'recovery'], alpha);
    for (const side of ['left', 'right']) {
      const beforeFoot = beforeMotion.feet?.[side], afterFoot = afterMotion.feet?.[side];
      if (!beforeFoot || !afterFoot) continue;
      // Foot positions move continuously across ordinary landing transitions.
      // Their support identity and internal anchor/history stay at the recorded
      // frame; a reset epoch never interpolates an old planted foot to a new one.
      interpolateFields(player.motion.feet[side], beforeFoot, afterFoot, ['x', 'y', 'z', 'plant'], alpha);
      if (Number.isFinite(beforeFoot.heading) && Number.isFinite(afterFoot.heading)) {
        player.motion.feet[side].heading = angle(beforeFoot.heading, afterFoot.heading, alpha);
      }
    }
  }
  const beforeContact = previous.contact, afterContact = next.contact;
  if (!beforeContact || !afterContact || beforeContact.id == null || beforeMotion?.epoch !== afterMotion?.epoch
    || beforeContact.id !== afterContact.id || beforeContact.kind !== afterContact.kind
    || beforeContact.foot !== afterContact.foot) return;
  interpolateFields(player.contact, beforeContact, afterContact, ['age', 'duration', 'x', 'y', 'z', 'power'], alpha);
  if (Number.isFinite(beforeContact.heading) && Number.isFinite(afterContact.heading)) {
    player.contact.heading = angle(beforeContact.heading, afterContact.heading, alpha);
  }
}

function interpolateState(before, after, alpha) {
  if (alpha <= EPSILON) return clone(before);
  if (alpha >= 1 - EPSILON) return clone(after);
  if (resetBetween(before, after)) return clone(before);
  // Events, ownership, statistics, IDs, and action names change only at their
  // recorded frame. Looking ahead to a future goal must not change the score.
  const result = clone(before);
  // Both humans' shot meters interpolate smoothly in replay; absent awayCharge
  // in Single Player is skipped by interpolateFields for compatibility.
  interpolateFields(result, before, after, ['elapsed', 'attemptTime', 'charge', 'awayCharge'], alpha);
  if (before.match && after.match) {
    interpolateFields(result.match, before.match, after.match, ['remaining'], alpha);
  }
  interpolateFields(result.ball, before.ball, after.ball, ['x', 'y', 'z', 'vx', 'vy', 'vz'], alpha);
  const nextPlayers = new Map(after.players.map(player => [player.id, player]));
  for (const player of result.players) {
    const previous = before.players.find(item => item.id === player.id);
    const next = nextPlayers.get(player.id);
    if (!previous || !next) continue;
    if (previous.motion && next.motion && previous.motion.epoch !== next.motion.epoch) continue;
    interpolateFields(player, previous, next, ['x', 'y', 'z', 'vx', 'vy', 'vz', 'stamina', 'animationPhase', 'animationSpeed'], alpha);
    if (Number.isFinite(previous.heading) && Number.isFinite(next.heading)) {
      player.heading = angle(previous.heading, next.heading, alpha);
    }
    interpolateMotion(player, previous, next, alpha);
    // Different actions have different timer meanings. A receive timer may not
    // be blended into a kick timer, even if the numeric values look similar.
    const sameContact = (!previous.contact && !next.contact)
      || (previous.contact && next.contact && previous.contact.id === next.contact.id
        && previous.contact.kind === next.contact.kind && previous.contact.foot === next.contact.foot);
    if (previous.action === next.action && sameContact) {
      interpolateFields(player, previous, next, ['actionTimer'], alpha);
      if (Number.isFinite(previous.kickHeading) && Number.isFinite(next.kickHeading)) {
        player.kickHeading = angle(previous.kickHeading, next.kickHeading, alpha);
      }
    }
  }
  return result;
}

function sampleFrames(frames, time) {
  if (!frames.length) return null;
  if (time <= frames[0].time) return clone(frames[0].state);
  const end = frames.at(-1);
  if (time >= end.time) return clone(end.state);
  let low = 0;
  let high = frames.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (frames[middle].time <= time) low = middle;
    else high = middle;
  }
  const from = frames[low], to = frames[high];
  const duration = to.time - from.time;
  return interpolateState(from.state, to.state, duration > EPSILON ? (time - from.time) / duration : 0);
}

function clipMetadata(frames) {
  const finalState = frames.at(-1).state;
  const goalFrame = frames.find(frame => frame.state.result?.kind === 'goal');
  const goalResult = goalFrame?.state.result;
  const scorerId = goalResult?.scorerId ?? goalFrame?.state.ball.lastTouched ?? null;
  const scorerPlayer = goalFrame?.state.players.find(player => player.id === scorerId);
  const scorer = scorerPlayer?.name || null;
  const identityState = goalFrame?.state ?? finalState;
  const teams = identityState.teams ? clone(identityState.teams) : null;
  let shotContact = null, passContact = null;
  const seenContacts = new Set();
  let maximumShotSpeed = 0;
  for (const { state, time } of frames) {
    const contact = state.players.find(player => player.id === scorerId)?.contact;
    if (goalFrame && time <= goalFrame.time + EPSILON && contact && contact.id != null
      && ['shot', 'pass'].includes(contact.kind) && Number.isFinite(contact.age) && contact.age >= 0) {
      const eventKey = `${contact.id}:${contact.kind}:${contact.foot}`;
      const occurredAt = time - contact.age;
      // A contact already in progress when this clip starts is not evidence of
      // an in-clip impact. Keep the shortcut unavailable rather than inventing
      // the missing moment. Small floating-point boundary error is clamped.
      if (!seenContacts.has(eventKey)) {
        seenContacts.add(eventKey);
        if (occurredAt >= frames[0].time - EPSILON && occurredAt <= goalFrame.time + EPSILON) {
          // Seek to evidence already present in a recorded frame. Seeking to
          // the estimated subframe onset could return the preceding discrete
          // event because replay must never anticipate a future contact.
          const candidate = { time, occurredAt, playerId: scorerId, kind: contact.kind };
          if (contact.kind === 'shot' && (!shotContact || candidate.occurredAt > shotContact.occurredAt)) shotContact = candidate;
          if (contact.kind === 'pass' && (!passContact || candidate.occurredAt > passContact.occurredAt)) passContact = candidate;
        }
      }
    }
    if (state.lastEvent?.type !== 'shot' || state.ball.owner) continue;
    const speed = Math.hypot(state.ball.vx || 0, state.ball.vy || 0, state.ball.vz || 0);
    if (Number.isFinite(speed)) maximumShotSpeed = Math.max(maximumShotSpeed, speed);
  }
  const contact = shotContact || passContact;
  return {
    goal: Boolean(goalFrame),
    scorer,
    scorerId,
    scorerPlayerId: scorerPlayer?.profile?.playerId ?? null,
    teams,
    setupRevision: identityState.setupRevision ?? null,
    // The scoring team can differ from the scorer's team for an own goal.
    scoringTeam: goalResult?.team ?? null,
    scoringTeamName: teams?.[goalResult?.team]?.name ?? null,
    goalZ: Number.isFinite(goalResult?.goalZ) ? goalResult.goalZ : null,
    goalTime: goalFrame?.time ?? null,
    contactTime: contact?.time ?? null,
    contactPlayerId: contact?.playerId ?? null,
    contactKind: contact?.kind ?? null,
    shotSpeedKmh: maximumShotSpeed ? Math.round(maximumShotSpeed * 36) / 10 : null,
    scenario: finalState.scenario || null,
  };
}

export class ReplayBuffer {
  constructor({ seconds = 7, sampleRate = 30 } = {}) {
    this.seconds = clamp(finiteOr(seconds, 7), 0.25, 30);
    this.sampleRate = clamp(finiteOr(sampleRate, 30), 1, 120);
    this._interval = 1 / this.sampleRate;
    this._maximumFrames = Math.ceil(this.seconds * this.sampleRate) + 2;
    this.clear();
  }

  get frameCount() { return this._frames.length; }
  get duration() { return this._latest && this._frames.length ? Math.min(this.seconds, this._latest.time - this._frames[0].time) : 0; }

  clear() {
    this._frames = [];
    this._latest = null;
    this._time = 0;
    this._nextSampleTime = 0;
  }

  /** Capture once after each live simulation step, including the goal tail. */
  capture(state, dt) {
    if (!validState(state) || !Number.isFinite(dt) || dt <= 0) return false;
    const nextTime = this._time + dt;
    if (!Number.isFinite(nextTime)) return false;
    this._time = nextTime;
    const snapshot = { time: this._time, state: clone(state) };
    // Keep one fresh tail frame even between scheduled samples, so ending the
    // clip does not silently drop the latest goal or ball position.
    this._latest = snapshot;
    if (this._time + EPSILON >= this._nextSampleTime) {
      this._frames.push(snapshot);
      this._nextSampleTime = this._time + this._interval;
    }
    const cutoff = this._time - this.seconds;
    // Retain a single frame before the window for precise boundary sampling.
    while (this._frames.length > 1 && this._frames[1].time <= cutoff) this._frames.shift();
    if (this._frames.length > this._maximumFrames) this._frames.splice(0, this._frames.length - this._maximumFrames);
    return true;
  }

  /** Return detached clip data. A later clear/capture cannot change this clip. */
  createClip({ seconds = 6.5 } = {}) {
    if (!this._latest || !this._frames.length) return null;
    const frames = this._frames.slice();
    if (this._latest.time - frames.at(-1).time > EPSILON) frames.push(this._latest);
    if (frames.length < 2) return null;
    const length = clamp(finiteOr(seconds, 6.5), 0.05, this.seconds);
    const endTime = frames.at(-1).time;
    const startTime = Math.max(frames[0].time, endTime - length);
    const duration = endTime - startTime;
    if (duration <= EPSILON) return null;
    const selected = [{ time: 0, state: sampleFrames(frames, startTime) }];
    for (const frame of frames) {
      if (frame.time <= startTime + EPSILON) continue;
      selected.push({ time: frame.time - startTime, state: clone(frame.state) });
    }
    // Float rounding must not leave an endpoint slightly outside the timeline.
    selected.at(-1).time = duration;
    return { frames: selected, duration, metadata: clipMetadata(selected) };
  }
}

export class ReplayPlayback {
  constructor(clip, { speed = 0.5 } = {}) {
    const usable = Array.isArray(clip?.frames)
      ? clip.frames.filter(frame => Number.isFinite(frame?.time) && validState(frame.state)).sort((a, b) => a.time - b.time)
      : [];
    this._frames = [];
    const start = usable[0]?.time || 0;
    for (const frame of usable) {
      const next = { time: Math.max(0, frame.time - start), state: clone(frame.state) };
      if (this._frames.length && next.time - this._frames.at(-1).time <= EPSILON) this._frames[this._frames.length - 1] = next;
      else this._frames.push(next);
    }
    this.duration = this._frames.at(-1)?.time || 0;
    this.time = 0;
    this.speed = SPEEDS.includes(speed) ? speed : 0.5;
    this.paused = false;
    this.ended = this.duration <= EPSILON;
  }

  setSpeed(value) {
    if (!SPEEDS.includes(value)) return false;
    this.speed = value;
    return true;
  }

  pause() { this.paused = true; }

  resume() {
    if (this.ended && this.duration > EPSILON) {
      this.time = 0;
      this.ended = false;
    }
    this.paused = false;
  }

  seek(seconds) {
    if (!Number.isFinite(seconds)) return this.sample();
    this.time = clamp(seconds, 0, this.duration);
    this.ended = this.time >= this.duration - EPSILON;
    return this.sample();
  }

  advance(dt) {
    this.time = clamp(finiteOr(this.time, 0), 0, this.duration);
    if (!this.paused && !this.ended && Number.isFinite(dt) && dt > 0) {
      this.time = Math.min(this.duration, this.time + dt * this.speed);
      if (this.time >= this.duration - EPSILON) {
        this.time = this.duration;
        this.ended = true;
        this.paused = true;
      }
    }
    return this.sample();
  }

  sample() {
    const state = sampleFrames(this._frames, clamp(finiteOr(this.time, 0), 0, this.duration));
    if (state) state.phase = 'replay';
    return state;
  }
}
