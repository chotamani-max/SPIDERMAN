'use strict';

// Polyfill minimal window/document stubs only for parsing webgl.js/audio.js/main.js syntax
// while running full headless simulation on math, world, player, and npc.
const ROOT = '/home/chotamani/spiderman-3d';

function readFileText(path) {
  const Gio = imports.gi.Gio;
  const file = Gio.File.new_for_path(path);
  const [ok, bytes] = file.load_contents(null);
  if (!ok) throw new Error('Failed to read ' + path);
  return new TextDecoder().decode(bytes);
}

function loadScript(relPath) {
  const code = readFileText(`${ROOT}/${relPath}`);
  (0, eval)(code);
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
}

function assertFiniteVec(v, label) {
  assert(
    Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z),
    `${label} has non-finite components: ${JSON.stringify(v)}`
  );
}

// 1. Parse-check ALL JS files (including webgl.js, audio.js, main.js)
const filesToParse = [
  'src/math.js',
  'src/webgl.js',
  'src/world.js',
  'src/player.js',
  'src/audio.js',
  'src/npc.js',
  'src/main.js',
];

for (const f of filesToParse) {
  new Function(readFileText(`${ROOT}/${f}`));
  print(`[PASS] Syntax OK: ${f}`);
}

// Load core simulation modules
loadScript('src/math.js');
loadScript('src/world.js');
loadScript('src/player.js');
loadScript('src/npc.js');

const M = globalThis.SpiderMath;

// 2. Math tests
{
  const q = M.qFromBasis({ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
  const rotated = M.qRotateVec(q, { x: 0, y: 0, z: 1 });
  assert(Math.abs(rotated.z + 1) < 1e-4, 'qFromBasis should map +Z to forward (-Z)');
  const hit = M.raycastAABB({ x: 0, y: 5, z: 15 }, { x: 0, y: 0, z: -1 }, { x: -2, y: 0, z: -2 }, { x: 2, y: 10, z: 2 }, 50);
  assert(hit && Math.abs(hit.t - 13) < 1e-4 && hit.normal.z === 1, 'raycastAABB normal & distance');
  print('[PASS] Math & collision primitives');
}

// 3. World generation & spatial queries
const world = globalThis.SpiderWorld.createWorld(42069);
assert(world.buildings.length > 80, `Expected >80 buildings, got ${world.buildings.length}`);
assert(world.tokens.length >= 15, `Expected >=15 tokens, got ${world.tokens.length}`);
assert(world.sidewalkBlocks.length === 81, `Expected 9x9=81 sidewalk blocks, got ${world.sidewalkBlocks.length}`);
assert(world.roadLanes.length > 20, 'Expected populated road lanes');
assert(world.skybridges.length === 4, 'Expected 4 skybridges');

// Hero Tower at (88, 0) should be climbable and tall
const heroHits = world.queryNear(88, 0, 5).filter((c) => c.kind === 'building');
assert(heroHits.length >= 3, 'Hero Tower should have multi-tier colliders');
const heroBase = heroHits.find((c) => c.sx === 50);
assert(heroBase && heroBase.climbable, 'Hero Tower base should be climbable');

// Web-Swing anchor & Web-Zip target finder near Hero Tower
const camFwd = M.v3Norm({ x: 1, y: 0.2, z: 0 });
const anchor = world.findSwingAnchor({ x: 50, y: 10, z: 0 }, camFwd, { x: 10, y: 0, z: 0 });
assert(anchor && anchor.point.y > 15, 'findSwingAnchor should locate building anchor above player');

const zipWall = world.findZipTarget({ x: 40, y: 18, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 42, y: 16, z: 0 });
assert(zipWall && zipWall.mode === 'wall', 'findZipTarget should detect wall zip target');

const zipRoof = world.findZipTarget({ x: 40, y: 48, z: 0 }, M.v3Norm({ x: 1, y: -0.1, z: 0 }), { x: 42, y: 40, z: 0 });
assert(zipRoof && zipRoof.mode === 'rooftop', 'findZipTarget near roof edge should lock onto rooftop');
print(`[PASS] Open World generated (${world.buildings.length} buildings, ${world.tokens.length} tokens)`);

// 4. Player Wall-Climbing, Corner Wrapping, Rooftop Mantling, Web-Swinging
function makeInput(overrides = {}) {
  return Object.assign({
    forward: 0,
    right: 0,
    sprint: false,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    swingHeld: false,
    swingPressed: false,
    zipPressed: false,
    interactPressed: false,
    webShotPressed: false,
    diveHeld: false,
    divePressed: false,
    moveWorld: { x: 0, y: 0, z: 0 },
  }, overrides);
}

const camLookingEast = {
  pos: { x: 48, y: 8, z: 0 },
  forward: { x: 1, y: 0, z: 0 },
  right: { x: 0, y: 0, z: 1 },
  up: { x: 0, y: 1, z: 0 },
};

const pCtrl = globalThis.SpiderPlayer.createPlayer(world);
const player = pCtrl.player;

// Move player near west wall of Hero Tower (x = 88 - 25 = 63) and run into it
player.pos = { x: 61.5, y: 2.0, z: 0 };
player.vel = { x: 0, y: 0, z: 0 };
player.grounded = true;
player.state = 'ground';

for (let i = 0; i < 40; i++) {
  pCtrl.update(1 / 60, makeInput({ forward: 1 }), camLookingEast);
  if (player.state === 'climb') break;
}
assert(player.state === 'climb', `Expected player to attach and climb Hero Tower wall, got state=${player.state}`);
assert(player.wallNormal.x < -0.9, `Expected west wall normal (-1,0,0), got ${JSON.stringify(player.wallNormal)}`);

// Climb straight UP the wall for 1.5s
const yBeforeClimb = player.pos.y;
for (let i = 0; i < 90; i++) {
  pCtrl.update(1 / 60, makeInput({ forward: 1, sprint: true }), camLookingEast);
}
assert(player.pos.y > yBeforeClimb + 12, `Expected fast wall climb (+12m+), climbed ${player.pos.y - yBeforeClimb}m`);
assert(player.state === 'climb', 'Should remain in climb state while ascending tall wall');

// Crawl RIGHT (toward +Z edge at z=+25) and verify 90-degree corner wrapping!
player.pos.z = 24.4;
for (let i = 0; i < 45; i++) {
  pCtrl.update(1 / 60, makeInput({ right: 1 }), camLookingEast);
}
assert(player.state === 'climb', 'Should stay attached after wrapping corner!');
assert(player.wallNormal.z > 0.9, `Expected corner wrap onto +Z face (0,0,1), got ${JSON.stringify(player.wallNormal)}`);

// Test Rooftop Mantle when reaching top of Tier 1 (y = 46.22)
const camLookingNorth = {
  pos: { x: 88, y: 44, z: 32 },
  forward: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
};
player.pos.x = 88 + 20; // Setback edge area where Tier 2 doesn't block Tier 1 terrace
player.pos.y = 45.4;
for (let i = 0; i < 40; i++) {
  pCtrl.update(1 / 60, makeInput({ forward: 1 }), camLookingNorth);
  if (player.state === 'ground') break;
}
assert(player.state === 'ground' && player.grounded, `Expected rooftop mantle to ground state, got ${player.state}`);
assert(player.pos.y >= 46.0, `Expected player standing on rooftop (>=46m), got y=${player.pos.y}`);

// Test Web-Swing physics
player.pos = { x: 44, y: 26, z: 0 };
player.vel = { x: 0, y: 0, z: 12 };
player.state = 'air';
player.grounded = false;
const swung = pCtrl.startSwing({ x: 0, y: 0, z: 1 });
assert(swung && player.state === 'swing', 'Expected startSwing to engage swing state');
for (let i = 0; i < 60; i++) {
  pCtrl.update(1 / 60, makeInput({ forward: 1, swingHeld: true }), camLookingNorth);
}
assert(player.state === 'swing', 'Should remain swinging while swingHeld=true');
assertFiniteVec(player.pos, 'player.pos after swing');
pCtrl.releaseSwing(true);
assert(player.state === 'air' && player.vel.y > 5, 'Swing boost release should launch Spider-Man upward');

print('[PASS] Climbing, corner wrapping, rooftop mantling, and web-swinging verified');

// 5. NPCs, Traffic, Quests & Thug Combat simulation
const npcMgr = globalThis.SpiderNPC.createNPCManager(world);
assert(npcMgr.pedestrians.length === 50, 'Expected 50 pedestrians');
assert(npcMgr.vehicles.length === 24, 'Expected 24 vehicles');
assert(npcMgr.questNPCs.length === 3, 'Expected 3 quest NPCs');
assert(npcMgr.thugs.length >= 3, 'Expected active thugs');

// Walk near Maya to trigger mission
player.pos = { x: -16, y: 1.2, z: 24 };
player.state = 'ground';
npcMgr.update(1 / 60, player, makeInput({ interactPressed: true }));
const mission = npcMgr.getActiveMission();
assert(mission && mission.id === 'climb_race', 'Talking to Maya should start climb_race mission');

// Move near a thug and web-strike them
const thug = npcMgr.thugs.find((t) => !t.webbed);
player.pos = { x: thug.pos.x + 2, y: thug.pos.y, z: thug.pos.z };
const scoreBefore = player.heroScore;
npcMgr.update(1 / 60, player, makeInput({ interactPressed: true }));
assert(thug.webbed && player.heroScore > scoreBefore, 'Web-strike should web thug and award score');

// Run 120 simulation frames for pedestrians, traffic, birds
for (let i = 0; i < 120; i++) {
  pCtrl.update(1 / 60, makeInput({}), camLookingNorth);
  npcMgr.update(1 / 60, player, makeInput({}));
}
for (const p of npcMgr.pedestrians) assertFiniteVec(p.pos, 'pedestrian.pos');
for (const v of npcMgr.vehicles) assertFiniteVec(v.pos, 'vehicle.pos');

// 6. Render draw list, mesh builder & static city batches validation
loadScript('src/webgl.js');
const mockRenderer = {
  unitBox: { id: 'box' },
  unitCyl: { id: 'cyl' },
  unitSphere: { id: 'sph' },
  uploadMesh(built) {
    assert(built.vertices.length > 0 && built.indexCount > 0, 'Empty mesh batch');
    return { vao: {}, indexCount: built.indexCount, indexType: 0 };
  },
};
const staticBatches = world.buildRenderBatches(mockRenderer);
assert(staticBatches.length >= 6, `Expected >=6 static city render batches, got ${staticBatches.length}`);

for (const st of ['ground', 'air', 'climb', 'swing', 'zip']) {
  const draws = [];
  player.state = st;
  player.wallNormal = { x: 0, y: 0, z: 1 };
  player.swingAnchor = st === 'swing' ? { x: 0, y: 40, z: 0 } : null;
  player.zipWebPoint = st === 'zip' ? { x: 10, y: 30, z: 10 } : null;
  player.webShots = [{ pos: { x: 1, y: 2, z: 3 }, vel: { x: 0, y: 0, z: 40 }, life: 0.5 }];
  player.orient = M.qFromBasis({ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
  globalThis.SpiderPlayer.drawPlayer(player, mockRenderer, draws, { x: 0, y: 10, z: 10 });
  assert(draws.length >= 16, `Expected >=16 parts for state=${st}, got ${draws.length}`);
  npcMgr.drawAll(mockRenderer, draws, player.pos, 1.5, 'night');
  for (const d of draws) {
    for (let i = 0; i < 16; i++) {
      assert(Number.isFinite(d.matrix[i]), `Draw matrix non-finite in state=${st}`);
    }
  }
}

print('[PASS] Static city batches, articulated Spider-Man poses & NPC draw transforms verified');
print('ALL TESTS PASSED!');
