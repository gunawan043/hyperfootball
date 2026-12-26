import { FootballSimulation } from './simulation.js';
import { MatchSimulation } from './match-simulation.js';
import { ReplayBuffer, ReplayPlayback } from './replay.js';

const RUNNING_PHASES = new Set(['playing', 'result']);
const GOAL_TAIL_SECONDS = 0.75;
const EPSILON = 1e-8;

/**
 * Owns the live/replay boundary. Recorded playback never advances the live
 * simulation, and every drill or match restart starts a separate recording.
 * No browser, renderer, clock, or persistence is required by this controller.
 */
export class TrainingSession {
  constructor({ mode = 'training', difficulty = 'balanced', scenario = 'combination', matchDuration = 180, autoReplay = true, matchSetup = null, localMultiplayer = false } = {}) {
    this.mode = mode === 'match' ? 'match' : 'training';
    this.simulation = this.mode === 'match'
      ? new MatchSimulation({ difficulty, duration: matchDuration, matchSetup, localMultiplayer })
      : new FootballSimulation({ difficulty, scenario });
    this.buffer = new ReplayBuffer({ seconds: 7, sampleRate: 30 });
    this.playback = null;
    this.lastClip = null;
    this.autoReplay = Boolean(autoReplay);
    this._replayAutomatic = false;
    this._resumeLiveAfterReplay = false;
    this._resumeLiveCharge = null;
    this.clearRecording();
  }

  get pendingReplay() { return this._goalTailRemaining !== null; }

  /** The caller advances playback separately using real frame time. */
  step(dt, input = {}) {
    let state = this.simulation.state;
    if (this.playback || !RUNNING_PHASES.has(state.phase) || !Number.isFinite(dt) || dt <= 0) return state;

    // Detect resets performed through the public simulation API as well as
    // the automatic next attempt. Never interpolate across a reset jump.
    this._checkAttemptBoundary();
    const stepTime = Math.min(dt, 0.1); // Matches the live simulations' time cap.
    this.simulation.step(stepTime, input);
    state = this.simulation.state;
    this._checkAttemptBoundary();
    this.buffer.capture(state, stepTime);

    const newGoal = state.stats.goals > this._observedGoals && state.result?.kind === 'goal';
    if (newGoal) this._goalTailRemaining = GOAL_TAIL_SECONDS;
    else if (this._goalTailRemaining !== null) this._goalTailRemaining = Math.max(0, this._goalTailRemaining - stepTime);

    this._rememberState();
    if (this._goalTailRemaining !== null && this._goalTailRemaining <= EPSILON) {
      this._goalTailRemaining = null;
      const clip = this.buffer.createClip({ seconds: 6.5 });
      if (clip?.metadata.goal && clip.duration > 0) {
        this.lastClip = clip;
        if (this.autoReplay) this.openReplay({ automatic: true });
      }
    }
    return state;
  }

  openReplay({ automatic = false } = {}) {
    if (this.playback || !Array.isArray(this.lastClip?.frames) || this.lastClip.frames.length < 2) return false;
    let playback;
    try {
      playback = new ReplayPlayback(this.lastClip, { speed: 0.5 });
      if (!(playback.duration > EPSILON) || !playback.sample()) return false;
    } catch {
      // An invalid externally supplied clip must not strand live play paused.
      return false;
    }
    this._resumeLiveAfterReplay = RUNNING_PHASES.has(this.simulation.state.phase);
    this._resumeLiveCharge = this.simulation.state.charge;
    this._replayAutomatic = Boolean(automatic);
    if (this._resumeLiveAfterReplay) this.simulation.togglePause();
    this.playback = playback;
    return true;
  }

  exitReplay() {
    if (!this.playback) return false;
    const automatic = this._replayAutomatic;
    const resumeLive = this._resumeLiveAfterReplay;
    const resumeCharge = this._resumeLiveCharge;
    this._discardPlayback();
    if (automatic) {
      if (this.mode === 'match') this.simulation.continueAfterResult();
      else this.simulation.reset();
      this.clearRecording();
    } else if (resumeLive && this.simulation.state.phase === 'paused') {
      this.simulation.togglePause();
      // The pause API clears charge for a normal pause. A manual replay is a
      // temporary view of recorded data, so preserve the live shot preparation.
      this.simulation.state.charge = resumeCharge;
    }
    return true;
  }

  resetAttempt(options = {}) {
    this._discardPlayback();
    this.simulation.reset(this.mode === 'match' ? { ...options, clearStats: true } : options);
    this.clearRecording();
    return this.simulation.state;
  }

  /** Keep the previous completed clip available for a manual replay. */
  clearRecording() {
    this.buffer.clear();
    this._goalTailRemaining = null;
    this._rememberState();
  }

  setAutoReplay(value) { this.autoReplay = Boolean(value); }

  _discardPlayback() {
    this.playback = null;
    this._replayAutomatic = false;
    this._resumeLiveAfterReplay = false;
    this._resumeLiveCharge = null;
  }

  _rememberState() {
    const state = this.simulation.state;
    this._observedAttempts = state.stats.attempts;
    this._observedGoals = state.stats.goals;
    this._observedScenario = state.scenario;
    this._observedAttemptTime = state.attemptTime;
    this._observedElapsed = state.elapsed;
  }

  _checkAttemptBoundary() {
    const state = this.simulation.state;
    if (state.stats.attempts !== this._observedAttempts
      || state.scenario !== this._observedScenario
      || state.attemptTime + EPSILON < this._observedAttemptTime
      || state.elapsed + EPSILON < this._observedElapsed) this.clearRecording();
  }
}

// Keep the established name available to training callers while both modes
// can also use a name that describes the shared controller.
export { TrainingSession as GameSession };
