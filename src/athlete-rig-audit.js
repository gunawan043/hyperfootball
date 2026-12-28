// VISUAL-02. Procedural model validation inspired by img2threejs's
// geometry-first acceptance gates (not a port of its code or assets).
// This tests technical structural integrity, NOT human likeness or image match.
const NODES = [
  'athlete-rig', 'athlete-hips', 'athlete-torso',
  'left-hip', 'left-knee', 'left-ankle', 'left-sole', 'left-toe',
  'right-hip', 'right-knee', 'right-ankle', 'right-sole', 'right-toe',
];
const FINITE = value => typeof value === 'number' && Number.isFinite(value);
const EPS = 1e-4;

export function auditAthleteRig(group, { vertexLimit = 500000 } = {}) {
  if (!group || typeof group.getObjectByName !== 'function')
    throw new TypeError('Expected a Three.js athlete group');
  if (!Number.isSafeInteger(vertexLimit) || vertexLimit < 1)
    throw new RangeError('Invalid mesh vertex safety limit');

  const issues = [];
  const nodes = new Map();
  for (const name of NODES) {
    const node = group.getObjectByName(name);
    if (!node) issues.push('missing-node:' + name);
    else nodes.set(name, node);
  }
  const checkParent = (child, parent) => {
    const node = nodes.get(child);
    if (node && node.parent !== nodes.get(parent)) issues.push('wrong-parent:' + child);
  };
  checkParent('athlete-hips', 'athlete-rig');
  checkParent('athlete-torso', 'athlete-hips');
  for (const side of ['left', 'right']) {
    checkParent(side + '-hip', 'athlete-hips');
    checkParent(side + '-knee', side + '-hip');
    checkParent(side + '-ankle', side + '-knee');
    checkParent(side + '-sole', side + '-ankle');
    checkParent(side + '-toe', side + '-ankle');
    const sole = nodes.get(side + '-sole'), toe = nodes.get(side + '-toe');
    if (toe && sole && !(toe.position.z > sole.position.z + EPS))
      issues.push('toe-behind-sole:' + side);
  }
  const leftHip = nodes.get('left-hip'), rightHip = nodes.get('right-hip');
  if (leftHip && rightHip && !(leftHip.position.x < -EPS && rightHip.position.x > EPS &&
    Math.abs(leftHip.position.x + rightHip.position.x) < EPS &&
    Math.abs(leftHip.position.y - rightHip.position.y) < EPS &&
    Math.abs(leftHip.position.z - rightHip.position.z) < EPS))
    issues.push('asymmetric-hip-pivots');

  const height = group.userData?.heightMetres;
  if (!FINITE(height) || height < 1.3 || height > 2.3)
    issues.push('invalid-height-metadata');

  let meshCount = 0, vertexCount = 0;
  group.traverse(node => {
    for (const n of [node.position.x, node.position.y, node.position.z,
      node.rotation.x, node.rotation.y, node.rotation.z,
      node.scale.x, node.scale.y, node.scale.z]) {
      if (!FINITE(n)) { issues.push('nonfinite-transform:' + (node.name || node.type)); break; }
    }
    if (!node.isMesh) return;
    meshCount++;
    const positions = node.geometry?.getAttribute?.('position');
    if (!positions || positions.count < 3) {
      issues.push('missing-mesh-positions:' + (node.name || 'mesh'));
      return;
    }
    vertexCount += positions.count;
    if (vertexCount > vertexLimit) {
      if (!issues.includes('vertex-budget-exceeded')) issues.push('vertex-budget-exceeded');
      return;
    }
    for (let i = 0; i < positions.array.length; i++) {
      if (!FINITE(positions.array[i])) {
        issues.push('nonfinite-geometry:' + (node.name || 'mesh'));
        break;
      }
    }
  });
  if (meshCount === 0) issues.push('empty-athlete-mesh');
  return Object.freeze({
    ok: issues.length === 0,
    issues: Object.freeze(issues),
    meshCount,
    vertexCount,
    checkedLandmarks: nodes.size,
    // Explicitly not a visual resemblance gate.
    referenceLikenessMeasured: false,
  });
}
