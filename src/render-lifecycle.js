// Pure rendering gate: keep the simulation and WebGL lifecycle separate.
// When the GPU context is lost, the existing explicit page reload restores it.
export function shouldRenderScene({ hidden = false, contextLost = false, modal = null } = {}) {
  return !hidden && !contextLost && modal !== 'squad';
}
