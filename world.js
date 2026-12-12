(function (global) {
  'use strict';

  const {
    v3, v3Add, v3Sub, v3Scale, v3AddScaled, v3Dot, v3Len, v3Dist, v3Norm,
    clamp, lerp, raycastAABB, closestPointOnAABB
  } = global.SpiderMath;

  function makeRng(seed = 1337) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function createWorld(seed = 42069) {
    const rng = makeRng(seed);

    const BLOCK_STRIDE = 88;
    const BLOCK_SIZE = 68; // 20m road width between blocks
    const GRID_MIN = -4;
    const GRID_MAX = 4;
    const MAP_HALF = 408; // Playable island half-extent

    const colliders = [];
    const buildings = []; // High-level building descriptors for minimap & AI
    const tokens = [];    // Collectible Spider Tokens
    const trees = [];
    const lamps = [];
    const roadLanes = [];
    const sidewalkBlocks = [];
    const parkZones = [];
    const skybridges = [];

    // Spatial hash for fast AABB queries
    const CELL_SIZE = 44;
    const grid = new Map();

    function cellKey(cx, cz) {
      return (cx + 100) * 1000 + (cz + 100);
    }

    function addCollider(c) {
      const id = colliders.length;
      c.id = id;
      colliders.push(c);

      const minCx = Math.floor(c.min.x / CELL_SIZE);
      const maxCx = Math.floor(c.max.x / CELL_SIZE);
      const minCz = Math.floor(c.min.z / CELL_SIZE);
      const maxCz = Math.floor(c.max.z / CELL_SIZE);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const k = cellKey(cx, cz);
          let arr = grid.get(k);
          if (!arr) {
            arr = [];
            grid.set(k, arr);
          }
          arr.push(c);
        }
      }
      return c;
    }

    function queryNear(x, z, radius) {
      const minCx = Math.floor((x - radius) / CELL_SIZE);
      const maxCx = Math.floor((x + radius) / CELL_SIZE);
      const minCz = Math.floor((z - radius) / CELL_SIZE);
      const maxCz = Math.floor((z + radius) / CELL_SIZE);
      const seen = new Set();
      const out = [];
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const arr = grid.get(cellKey(cx, cz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const c = arr[i];
            if (!seen.has(c.id)) {
              seen.add(c.id);
              out.push(c);
            }
          }
        }
      }
      return out;
    }

    function addBoxCollider(cx, cy, cz, sx, sy, sz, opts = {}) {
      return addCollider({
        min: { x: cx - sx * 0.5, y: cy - sy * 0.5, z: cz - sz * 0.5 },
        max: { x: cx + sx * 0.5, y: cy + sy * 0.5, z: cz + sz * 0.5 },
        cx, cy, cz, sx, sy, sz,
        climbable: opts.climbable !== undefined ? opts.climbable : false,
        anchorable: opts.anchorable !== undefined ? opts.anchorable : false,
        kind: opts.kind || 'prop',
        style: opts.style || 'concrete',
        color: opts.color || [0.85, 0.85, 0.88],
        roofColor: opts.roofColor || [0.35, 0.37, 0.42],
        uvTile: opts.uvTile || 12,
        noShadow: !!opts.noShadow,
      });
    }

    // 1. Base Island Ground & Harbor Water
    // Playable street asphalt plane y = 0
    // Harbor water around island y = -1.6
    // Sidewalk blocks at each grid cell (y = 0 .. 0.22)
    function isParkBlock(gx, gz) {
      return gx === 0 && (gz === 0 || gz === -1);
    }

    function isHeroTowerBlock(gx, gz) {
      return gx === 1 && gz === 0;
    }

    function isCraneBlock(gx, gz) {
      return gx === -1 && gz === 1;
    }

    function addToken(x, y, z, label = 'Spider Token') {
      tokens.push({
        id: tokens.length,
        pos: { x, y, z },
        collected: false,
        label,
        phase: rng() * Math.PI * 2,
      });
    }

    // Generate road lane centerlines between blocks
    for (let g = GRID_MIN; g <= GRID_MAX + 1; g++) {
      const roadCoord = (g - 0.5) * BLOCK_STRIDE;
      // N-S avenue lanes (x = roadCoord +/- 4.2)
      roadLanes.push({ axis: 'z', coord: roadCoord - 4.2, dir: -1, min: -MAP_HALF + 8, max: MAP_HALF - 8 });
      roadLanes.push({ axis: 'z', coord: roadCoord + 4.2, dir: 1, min: -MAP_HALF + 8, max: MAP_HALF - 8 });
      // E-W street lanes (z = roadCoord +/- 4.2)
      roadLanes.push({ axis: 'x', coord: roadCoord - 4.2, dir: 1, min: -MAP_HALF + 8, max: MAP_HALF - 8 });
      roadLanes.push({ axis: 'x', coord: roadCoord + 4.2, dir: -1, min: -MAP_HALF + 8, max: MAP_HALF - 8 });
    }

    const GLASS_TINTS = [
      [0.65, 0.82, 0.96],
      [0.52, 0.72, 0.88],
      [0.72, 0.84, 0.92],
      [0.58, 0.78, 0.82],
    ];
    const BRICK_TINTS = [
      [0.88, 0.58, 0.48],
      [0.84, 0.66, 0.54],
      [0.78, 0.52, 0.46],
      [0.92, 0.78, 0.64],
    ];
    const CONCRETE_TINTS = [
      [0.82, 0.82, 0.80],
      [0.74, 0.76, 0.80],
      [0.88, 0.84, 0.76],
    ];
    const TECH_TINTS = [
      [0.65, 0.76, 0.92],
      [0.74, 0.68, 0.94],
      [0.62, 0.86, 0.90],
    ];

    // Generate each city block
    for (let gx = GRID_MIN; gx <= GRID_MAX; gx++) {
      for (let gz = GRID_MIN; gz <= GRID_MAX; gz++) {
        const bx = gx * BLOCK_STRIDE;
        const bz = gz * BLOCK_STRIDE;
        const isPark = isParkBlock(gx, gz);

        // Sidewalk pad (slightly raised 0.22m)
        addBoxCollider(bx, -0.39, bz, BLOCK_SIZE, 1.22, BLOCK_SIZE, {
          climbable: false,
          anchorable: false,
          kind: 'sidewalk',
          style: isPark ? 'grass' : 'sidewalk',
          color: isPark ? [0.85, 0.96, 0.82] : [0.95, 0.95, 0.96],
          roofColor: isPark ? [0.85, 0.96, 0.82] : [0.95, 0.95, 0.96],
          uvTile: 8,
          noShadow: true,
        });

        sidewalkBlocks.push({
          gx, gz,
          cx: bx, cz: bz,
          half: BLOCK_SIZE * 0.5,
          isPark,
        });

        // Streetlamps on block corners
        const lampOff = BLOCK_SIZE * 0.5 - 2.2;
        const corners = [
          [bx - lampOff, bz - lampOff],
          [bx + lampOff, bz - lampOff],
          [bx - lampOff, bz + lampOff],
          [bx + lampOff, bz + lampOff],
        ];
        for (let c = 0; c < corners.length; c++) {
          if ((c + Math.abs(gx + gz)) % 2 === 0) {
            lamps.push({ x: corners[c][0], y: 0.22, z: corners[c][1] });
          }
        }

        if (isPark) {
          parkZones.push({ cx: bx, cz: bz, half: BLOCK_SIZE * 0.5 });
          // Add park trees around edges
          for (let t = 0; t < 14; t++) {
            const tx = bx + (rng() - 0.5) * (BLOCK_SIZE - 12);
            const tz = bz + (rng() - 0.5) * (BLOCK_SIZE - 12);
            if (Math.hypot(tx - bx, tz - bz) < 13) continue; // Keep center fountain/lawn clear
            const h = 5.5 + rng() * 4.0;
            trees.push({ x: tx, y: 0.22, z: tz, height: h, radius: 2.3 + rng() * 1.1 });
            addBoxCollider(tx, 0.22 + h * 0.35, tz, 1.2, h * 0.7, 1.2, {
              climbable: false, anchorable: true, kind: 'tree', noShadow: true,
            });
          }

          if (gz === 0) {
            // Central Fountain & Gazebo plaza
            addBoxCollider(bx, 0.22 + 0.5, bz, 12, 1.0, 12, {
              climbable: false, anchorable: false, kind: 'prop', style: 'plain', color: [0.78, 0.78, 0.80], roofColor: [0.35, 0.68, 0.86],
            });
            addBoxCollider(bx, 0.22 + 2.1, bz, 2.8, 3.2, 2.8, {
              climbable: true, anchorable: true, kind: 'prop', style: 'plain', color: [0.85, 0.85, 0.88], roofColor: [0.88, 0.88, 0.90],
            });
            addToken(bx, 5.2, bz, 'Central Park Fountain');
          } else {
            // Gazebo pavilion
            addBoxCollider(bx, 0.22 + 0.4, bz, 11, 0.8, 11, {
              climbable: false, anchorable: false, kind: 'prop', style: 'plain', color: [0.76, 0.68, 0.58], roofColor: [0.76, 0.68, 0.58],
            });
            const posts = [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]];
            for (const p of posts) {
              addBoxCollider(bx + p[0], 0.22 + 2.7, bz + p[1], 0.6, 4.6, 0.6, {
                climbable: true, anchorable: true, kind: 'prop', style: 'plain', color: [0.92, 0.90, 0.86], roofColor: [0.92, 0.90, 0.86],
              });
            }
            addBoxCollider(bx, 0.22 + 5.5, bz, 11.4, 1.1, 11.4, {
              climbable: true, anchorable: true, kind: 'prop', style: 'plain', color: [0.45, 0.25, 0.20], roofColor: [0.42, 0.24, 0.20],
            });
            addToken(bx, 7.8, bz, 'Park Gazebo Roof');
          }
          continue;
        }

        if (isHeroTowerBlock(gx, gz)) {
          // Iconic Supertall Stepped Spire (~162m tall!)
          const baseY = 0.22;
          const h1 = 46, h2 = 52, h3 = 42, spireH = 24;
          const col = [0.68, 0.85, 0.98];
          const trim = [0.22, 0.28, 0.36];
          // Tier 1
          addBoxCollider(bx, baseY + h1 * 0.5, bz, 50, h1, 50, {
            climbable: true, anchorable: true, kind: 'building', style: 'glass', color: col, roofColor: trim, uvTile: 16,
          });
          // Tier 2
          addBoxCollider(bx, baseY + h1 + h2 * 0.5, bz, 36, h2, 36, {
            climbable: true, anchorable: true, kind: 'building', style: 'tech', color: [0.72, 0.88, 1.0], roofColor: trim, uvTile: 14,
          });
          // Tier 3
          addBoxCollider(bx, baseY + h1 + h2 + h3 * 0.5, bz, 22, h3, 22, {
            climbable: true, anchorable: true, kind: 'building', style: 'glass', color: [0.78, 0.92, 1.0], roofColor: [0.16, 0.72, 0.92], uvTile: 12,
          });
          // Crown helipad & Spire
          const crownTop = baseY + h1 + h2 + h3;
          addBoxCollider(bx, crownTop + spireH * 0.5, bz, 3.2, spireH, 3.2, {
            climbable: true, anchorable: true, kind: 'building', style: 'plain', color: [0.85, 0.90, 0.96], roofColor: [1.0, 0.3, 0.3], uvTile: 6,
          });
          buildings.push({
            x: bx, z: bz, w: 50, d: 50, height: crownTop + spireH, isLandmark: true,
          });
          addToken(bx, crownTop + 2.0, bz + 8.5, 'Hero Tower Crown');
          addToken(bx, crownTop + spireH + 2.2, bz, 'Hero Tower Spire Tip');
          addToken(bx + 21, baseY + h1 + 2.0, bz, 'Hero Tower Setback');
          continue;
        }

        if (isCraneBlock(gx, gz)) {
          // Construction Site + Climbable Tower Crane!
          const baseY = 0.22;
          // Under-construction concrete skeleton building
          addBoxCollider(bx - 10, baseY + 18, bz - 8, 32, 36, 32, {
            climbable: true, anchorable: true, kind: 'building', style: 'concrete', color: [0.78, 0.76, 0.72], roofColor: [0.58, 0.58, 0.56], uvTile: 12,
          });
          // Crane vertical mast
          const craneX = bx + 16, craneZ = bz + 12;
          const mastH = 68;
          addBoxCollider(craneX, baseY + mastH * 0.5, craneZ, 3.4, mastH, 3.4, {
            climbable: true, anchorable: true, kind: 'crane', style: 'plain', color: [0.96, 0.72, 0.14], roofColor: [0.96, 0.72, 0.14], uvTile: 4,
          });
          // Crane horizontal jib arm extending across road!
          const jibY = baseY + mastH - 2.0;
          addBoxCollider(craneX - 18, jibY, craneZ, 52, 2.6, 2.8, {
            climbable: true, anchorable: true, kind: 'crane', style: 'plain', color: [0.96, 0.74, 0.16], roofColor: [0.98, 0.78, 0.22], uvTile: 4,
          });
          // Counterweight block
          addBoxCollider(craneX + 12, jibY - 0.8, craneZ, 7, 4.2, 4.2, {
            climbable: true, anchorable: true, kind: 'crane', style: 'plain', color: [0.42, 0.44, 0.48], roofColor: [0.42, 0.44, 0.48],
          });
          buildings.push({ x: bx - 10, z: bz - 8, w: 32, d: 32, height: 36 });
          addToken(craneX - 40, jibY + 2.8, craneZ, 'Construction Crane Tip');
          addToken(bx - 10, baseY + 38, bz - 8, 'Construction Rooftop');
          continue;
        }

        // Standard City Block: either 1 large stepped tower or 2-4 varied buildings on the block!
        const distFromCenter = Math.hypot(gx, gz);
        const downtownFactor = clamp(1.15 - distFromCenter * 0.16, 0.2, 1.0);
        const layoutRoll = rng();

        if (layoutRoll < 0.44) {
          // Single impressive block-wide tower (often stepped!)
          const w = 38 + rng() * 14;
          const d = 38 + rng() * 14;
          const h1 = Math.round((28 + rng() * 68) * (0.55 + 0.65 * downtownFactor));
          const stylePool = downtownFactor > 0.65 ? ['glass', 'tech', 'concrete'] : ['brick', 'concrete', 'glass'];
          const style = stylePool[Math.floor(rng() * stylePool.length)];
          const tintArr = style === 'glass' ? GLASS_TINTS : style === 'brick' ? BRICK_TINTS : style === 'tech' ? TECH_TINTS : CONCRETE_TINTS;
          const col = tintArr[Math.floor(rng() * tintArr.length)];
          const roofCol = [0.34, 0.36, 0.40];

          addBoxCollider(bx, 0.22 + h1 * 0.5, bz, w, h1, d, {
            climbable: true, anchorable: true, kind: 'building', style, color: col, roofColor: roofCol, uvTile: 14,
          });

          let topH = 0.22 + h1;
          let topW = w, topD = d;

          // Optional upper tier setback
          if (h1 > 44 && rng() < 0.72) {
            const h2 = Math.round(16 + rng() * 34);
            topW = w * (0.58 + rng() * 0.14);
            topD = d * (0.58 + rng() * 0.14);
            addBoxCollider(bx, topH + h2 * 0.5, bz, topW, h2, topD, {
              climbable: true, anchorable: true, kind: 'building', style, color: col, roofColor: roofCol, uvTile: 12,
            });
            topH += h2;
          }

          // Rooftop mechanical room or water tower
          if (rng() < 0.75) {
            const rw = Math.min(topW * 0.35, 7 + rng() * 5);
            const rd = Math.min(topD * 0.35, 7 + rng() * 5);
            const rh = 3.2 + rng() * 3.0;
            const ox = (rng() - 0.5) * (topW - rw - 4) * 0.5;
            const oz = (rng() - 0.5) * (topD - rd - 4) * 0.5;
            addBoxCollider(bx + ox, topH + rh * 0.5, bz + oz, rw, rh, rd, {
              climbable: true, anchorable: true, kind: 'rooftopProp', style: 'plain', color: [0.58, 0.60, 0.64], roofColor: [0.46, 0.48, 0.52],
            });
          }

          buildings.push({ x: bx, z: bz, w, d, height: topH, gx, gz, style });

          if ((Math.abs(gx) + Math.abs(gz)) % 3 === 0 && tokens.length < 34) {
            addToken(bx, topH + 2.0, bz, `Rooftop (${gx}, ${gz})`);
          }
        } else {
          // 4 smaller buildings (2x2 quadrant buildings with an alley between them!)
          const subOff = 14.5;
          const quads = [
            [-subOff, -subOff],
            [subOff, -subOff],
            [-subOff, subOff],
            [subOff, subOff],
          ];
          for (let q = 0; q < quads.length; q++) {
            const qx = bx + quads[q][0];
            const qz = bz + quads[q][1];
            const w = 21 + rng() * 5;
            const d = 21 + rng() * 5;
            const h = Math.round((18 + rng() * 44) * (0.6 + 0.55 * downtownFactor));
            const style = rng() < 0.45 ? 'brick' : rng() < 0.75 ? 'concrete' : 'glass';
            const tintArr = style === 'glass' ? GLASS_TINTS : style === 'brick' ? BRICK_TINTS : CONCRETE_TINTS;
            const col = tintArr[Math.floor(rng() * tintArr.length)];

            addBoxCollider(qx, 0.22 + h * 0.5, qz, w, h, d, {
              climbable: true, anchorable: true, kind: 'building', style, color: col, roofColor: [0.36, 0.35, 0.36], uvTile: 10,
            });
            const topH = 0.22 + h;

            // Water tower or AC unit on brick buildings
            if (style === 'brick' && rng() < 0.55) {
              addBoxCollider(qx + 3, topH + 2.2, qz - 3, 3.4, 4.4, 3.4, {
                climbable: true, anchorable: true, kind: 'rooftopProp', style: 'plain', color: [0.54, 0.38, 0.26], roofColor: [0.42, 0.30, 0.22],
              });
            }
            buildings.push({ x: qx, z: qz, w, d, height: topH, gx, gz, style });
          }
        }

        // Occasional block-side trees
        if (rng() < 0.65) {
          const side = rng() < 0.5 ? -1 : 1;
          const tx = bx + side * (BLOCK_SIZE * 0.5 - 2.6);
          const tz = bz + (rng() - 0.5) * 32;
          trees.push({ x: tx, y: 0.22, z: tz, height: 5.5 + rng() * 2.5, radius: 2.2 });
        }
      }
    }

    // Add 4 elevated Skybridges connecting downtown buildings across avenues!
    const bridgeDefs = [
      { x1: 1 * BLOCK_STRIDE, z1: 1 * BLOCK_STRIDE, x2: 2 * BLOCK_STRIDE, z2: 1 * BLOCK_STRIDE, y: 32 },
      { x1: -1 * BLOCK_STRIDE, z1: -1 * BLOCK_STRIDE, x2: -2 * BLOCK_STRIDE, z2: -1 * BLOCK_STRIDE, y: 28 },
      { x1: 1 * BLOCK_STRIDE, z1: -1 * BLOCK_STRIDE, x2: 1 * BLOCK_STRIDE, z2: -2 * BLOCK_STRIDE, y: 36 },
      { x1: -2 * BLOCK_STRIDE, z1: 0, x2: -2 * BLOCK_STRIDE, z2: 1 * BLOCK_STRIDE, y: 26 },
    ];
    for (let i = 0; i < bridgeDefs.length; i++) {
      const bd = bridgeDefs[i];
      const cx = (bd.x1 + bd.x2) * 0.5;
      const cz = (bd.z1 + bd.z2) * 0.5;
      const dx = Math.abs(bd.x2 - bd.x1);
      const dz = Math.abs(bd.z2 - bd.z1);
      const sx = dx > 1 ? dx - 28 : 7.5;
      const sz = dz > 1 ? dz - 28 : 7.5;
      addBoxCollider(cx, bd.y, cz, sx, 4.6, sz, {
        climbable: true, anchorable: true, kind: 'skybridge', style: 'glass', color: [0.76, 0.90, 0.98], roofColor: [0.30, 0.34, 0.40], uvTile: 8,
      });
      skybridges.push({ cx, y: bd.y, cz, sx, sz });
      addToken(cx, bd.y + 4.0, cz, `Skybridge #${i + 1}`);
    }

    // =========================================================================
    // Raycast & Spatial Query Helpers
    // =========================================================================
    function raycast(origin, dir, maxDist = 100, filterFn = null) {
      let best = null;
      let bestT = maxDist;

      // Coarse sample cells along ray
      const step = 30;
      const steps = Math.ceil(maxDist / step);
      const visited = new Set();

      for (let s = 0; s <= steps; s++) {
        const d = Math.min(maxDist, s * step);
        const px = origin.x + dir.x * d;
        const py = origin.y + dir.y * d;
        const pz = origin.z + dir.z * d;
        const candidates = queryNear(px, pz, 46);
        for (let i = 0; i < candidates.length; i++) {
          const c = candidates[i];
          if (visited.has(c.id)) continue;
          visited.add(c.id);
          if (filterFn && !filterFn(c)) continue;
          const hit = raycastAABB(origin, dir, c.min, c.max, bestT);
          if (hit && hit.t < bestT) {
            bestT = hit.t;
            best = { ...hit, collider: c };
          }
        }
      }
      return best;
    }

    // Find best anchor point for web-swinging!
    function findSwingAnchor(playerPos, camForward, playerVel) {
      const searchDir = v3Norm({
        x: camForward.x * 0.8 + (playerVel ? playerVel.x * 0.015 : 0),
        y: 0.25,
        z: camForward.z * 0.8 + (playerVel ? playerVel.z * 0.015 : 0),
      });

      const candidates = queryNear(playerPos.x + searchDir.x * 24, playerPos.z + searchDir.z * 24, 72);
      let bestAnchor = null;
      let bestScore = -Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        if (!c.anchorable) continue;
        if (c.max.y < playerPos.y + 5.5) continue; // Needs to be noticeably above Spider-Man

        // Pick closest horizontal point on building perimeter, raised towards upper third or comfortable swing height
        const clX = clamp(playerPos.x + searchDir.x * 16, c.min.x, c.max.x);
        const clZ = clamp(playerPos.z + searchDir.z * 16, c.min.z, c.max.z);
        // Push point onto outer wall face so web doesn't clip through interior
        const dxMin = Math.abs(clX - c.min.x);
        const dxMax = Math.abs(c.max.x - clX);
        const dzMin = Math.abs(clZ - c.min.z);
        const dzMax = Math.abs(c.max.z - clZ);
        const m = Math.min(dxMin, dxMax, dzMin, dzMax);
        let ax = clX, az = clZ;
        if (m === dxMin) ax = c.min.x;
        else if (m === dxMax) ax = c.max.x;
        else if (m === dzMin) az = c.min.z;
        else az = c.max.z;

        const targetHeight = clamp(playerPos.y + 24, c.min.y + 8, c.max.y - 0.5);
        const anchor = { x: ax, y: targetHeight, z: az };
        const toAnchor = v3Sub(anchor, playerPos);
        const dist = v3Len(toAnchor);
        if (dist < 10 || dist > 78) continue;

        const dirToA = v3Scale(toAnchor, 1 / dist);
        const forwardAlign = dirToA.x * searchDir.x + dirToA.z * searchDir.z;
        if (forwardAlign < -0.15) continue; // Prefer anchors ahead of player

        const heightDiff = anchor.y - playerPos.y;
        if (heightDiff < 5.0) continue;

        const idealDistScore = 1 - Math.abs(dist - 32) / 48;
        const score = forwardAlign * 3.0 + idealDistScore * 1.5 + clamp(heightDiff / 28, 0, 1.4);
        if (score > bestScore) {
          bestScore = score;
          bestAnchor = { point: anchor, collider: c, dist };
        }
      }

      // Fallback to lampposts if in wide Central Park or open street
      if (!bestAnchor) {
        for (let i = 0; i < lamps.length; i++) {
          const l = lamps[i];
          const anchor = { x: l.x, y: l.y + 7.2, z: l.z };
          const toA = v3Sub(anchor, playerPos);
          const dist = v3Len(toA);
          if (dist < 6 || dist > 48 || anchor.y < playerPos.y + 2) continue;
          const align = (toA.x * searchDir.x + toA.z * searchDir.z) / dist;
          const score = align * 2.5 - dist * 0.03;
          if (score > bestScore) {
            bestScore = score;
            bestAnchor = { point: anchor, collider: null, dist };
          }
        }
      }

      return bestAnchor;
    }

    // Find best Web-Zip target (wall or rooftop ledge along camera view ray)
    function findZipTarget(camPos, camDir, playerPos) {
      const hit = raycast(camPos, camDir, 95, (c) => c.climbable || c.kind === 'skybridge' || c.kind === 'crane');
      if (!hit) return null;
      const distFromPlayer = v3Dist(hit.point, playerPos);
      if (distFromPlayer < 5 || distFromPlayer > 88) return null;

      const c = hit.collider;
      // If hit is near the top edge of the building (within 3.8m of roof) or hit the top face directly -> perch onto roof!
      if (hit.normal.y > 0.5 || (c.max.y - hit.point.y <= 3.8 && hit.point.y >= c.min.y + 2)) {
        // Snap onto rooftop edge slightly inward from edge
        const inwardX = clamp(hit.point.x - hit.normal.x * 1.3, c.min.x + 1.1, c.max.x - 1.1);
        const inwardZ = clamp(hit.point.z - hit.normal.z * 1.3, c.min.z + 1.1, c.max.z - 1.1);
        return {
          mode: 'rooftop',
          point: { x: inwardX, y: c.max.y, z: inwardZ },
          webPoint: { x: hit.point.x, y: c.max.y, z: hit.point.z },
          normal: { x: 0, y: 1, z: 0 },
          collider: c,
        };
      }

      // Otherwise zip straight onto the vertical wall to attach & climb!
      return {
        mode: 'wall',
        point: v3AddScaled(hit.point, hit.normal, 0.52),
        webPoint: hit.point,
        normal: hit.normal,
        collider: c,
      };
    }

    // Build static WebGL mesh batches (grouped by texture/material for 6-8 draw calls total)
    function buildRenderBatches(renderer) {
      const { createMeshBuilder } = global.SpiderGL;
      const builders = {
        glass: createMeshBuilder(),
        brick: createMeshBuilder(),
        tech: createMeshBuilder(),
        concrete: createMeshBuilder(),
        road: createMeshBuilder(),
        sidewalk: createMeshBuilder(),
        grass: createMeshBuilder(),
        plain: createMeshBuilder(),
      };

      // Ocean surrounding island
      builders.plain.addBox(0, -2.5, 0, 1800, 1.0, 1800, [0.10, 0.28, 0.44], 60, [0.12, 0.34, 0.54]);

      // Road asphalt bed covering playable island
      builders.road.addBox(0, -0.5, 0, MAP_HALF * 2, 1.0, MAP_HALF * 2, [0.92, 0.94, 0.98], 22, [0.92, 0.94, 0.98]);

      // Crosswalk zebra stripes at major intersections
      for (let gx = GRID_MIN; gx <= GRID_MAX + 1; gx++) {
        for (let gz = GRID_MIN; gz <= GRID_MAX + 1; gz++) {
          const ix = (gx - 0.5) * BLOCK_STRIDE;
          const iz = (gz - 0.5) * BLOCK_STRIDE;
          for (let s = -6; s <= 6; s += 3) {
            builders.plain.addBox(ix + s, 0.015, iz - 10, 1.2, 0.02, 3.2, [0.90, 0.90, 0.88]);
            builders.plain.addBox(ix + s, 0.015, iz + 10, 1.2, 0.02, 3.2, [0.90, 0.90, 0.88]);
            builders.plain.addBox(ix - 10, 0.015, iz + s, 3.2, 0.02, 1.2, [0.90, 0.90, 0.88]);
            builders.plain.addBox(ix + 10, 0.015, iz + s, 3.2, 0.02, 1.2, [0.90, 0.90, 0.88]);
          }
        }
      }

      // All static box colliders (sidewalks, buildings, skybridges, crane, props)
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.kind === 'tree') continue; // Trees drawn smoothly with trunks + leafy crowns below
        const b = builders[c.style] || builders.plain;
        b.addBox(c.cx, c.cy, c.cz, c.sx, c.sy, c.sz, c.color, c.uvTile, c.roofColor);

        // Add subtle rooftop ledge trim on buildings so edges pop visually
        if (c.kind === 'building') {
          builders.plain.addBox(c.cx, c.max.y + 0.25, c.cz, c.sx + 0.6, 0.5, c.sz + 0.6, [0.30, 0.33, 0.38], 10);
        }
      }

      // Central Park water pond inside fountain
      builders.plain.addBox(0, 0.78, 0, 9.6, 0.12, 9.6, [0.18, 0.62, 0.86], 4, [0.22, 0.72, 0.95]);

      // Trees (trunks + lush multi-tier canopies)
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i];
        builders.plain.addCylinder(t.x, t.y + t.height * 0.28, t.z, 0.35, 0.25, t.height * 0.56, 7, [0.42, 0.28, 0.18]);
        builders.grass.addSphere(t.x, t.y + t.height * 0.72, t.z, t.radius, t.radius * 1.1, t.radius, 6, 8, [0.95, 1.05, 0.88]);
      }

      // Streetlamps
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        builders.plain.addCylinder(l.x, l.y + 3.6, l.z, 0.16, 0.11, 7.2, 6, [0.22, 0.25, 0.28]);
        builders.plain.addBox(l.x, l.y + 7.25, l.z, 0.75, 0.32, 0.75, [1.0, 0.95, 0.76]);
      }

      // Distant perimeter skyline silhouettes beyond water for open-world depth
      const ringRng = makeRng(999);
      for (let i = 0; i < 42; i++) {
        const ang = (i / 42) * Math.PI * 2;
        const rad = 580 + ringRng() * 140;
        const sx = Math.cos(ang) * rad;
        const sz = Math.sin(ang) * rad;
        const h = 45 + ringRng() * 130;
        const w = 28 + ringRng() * 36;
        builders.glass.addBox(sx, h * 0.5 - 2, sz, w, h, w, [0.45, 0.54, 0.68], 18, [0.3, 0.35, 0.42]);
      }

      const batches = [];
      const specs = {
        glass: { specStrength: 0.75, emissiveScale: 0.85, noShadow: false },
        tech: { specStrength: 0.65, emissiveScale: 1.05, noShadow: false },
        brick: { specStrength: 0.12, emissiveScale: 0.75, noShadow: false },
        concrete: { specStrength: 0.18, emissiveScale: 0.75, noShadow: false },
        plain: { specStrength: 0.20, emissiveScale: 0.0, noShadow: false },
        road: { specStrength: 0.15, emissiveScale: 0.0, noShadow: true },
        sidewalk: { specStrength: 0.10, emissiveScale: 0.0, noShadow: true },
        grass: { specStrength: 0.08, emissiveScale: 0.0, noShadow: false },
      };

      for (const [key, builder] of Object.entries(builders)) {
        const built = builder.build();
        if (built.indexCount === 0) continue;
        const s = specs[key];
        batches.push({
          texture: key,
          mesh: renderer.uploadMesh(built),
          specStrength: s.specStrength,
          emissiveScale: s.emissiveScale,
          noShadow: s.noShadow,
        });
      }

      return batches;
    }

    return {
      MAP_HALF,
      BLOCK_STRIDE,
      BLOCK_SIZE,
      colliders,
      buildings,
      tokens,
      trees,
      lamps,
      roadLanes,
      sidewalkBlocks,
      parkZones,
      skybridges,
      queryNear,
      raycast,
      findSwingAnchor,
      findZipTarget,
      buildRenderBatches,
    };
  }

  global.SpiderWorld = {
    createWorld,
  };
})(typeof window !== 'undefined' ? window : globalThis);
