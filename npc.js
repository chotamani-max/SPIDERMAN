(function (global) {
  'use strict';

  const {
    v3, v3Add, v3Sub, v3Scale, v3Dist, v3Norm,
    qIdentity, qFromAxisAngle, qMul, qRotateVec, qFromBasis,
    m4Compose, clamp, lerp
  } = global.SpiderMath;

  function makeRng(seed = 9001) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  const CITIZEN_QUOTES = [
    'Whoa, it\'s Spider-Man!',
    'Look at him climb that tower!',
    'Go Spidey!!',
    'Can I get a selfie?!',
    'Awesome web swing!',
    'My hero!',
    'How does he stick to glass?!',
  ];

  const THANKS_QUOTES = [
    'You saved the block, Spidey!',
    'Thank you Spider-Man!',
    'Best friendly neighborhood hero!',
  ];

  const JACKET_COLORS = [
    [0.18, 0.42, 0.72],
    [0.78, 0.24, 0.24],
    [0.22, 0.62, 0.42],
    [0.85, 0.65, 0.18],
    [0.54, 0.30, 0.68],
    [0.24, 0.26, 0.30],
    [0.88, 0.45, 0.20],
  ];

  const SKIN_TONES = [
    [0.92, 0.76, 0.64],
    [0.82, 0.62, 0.48],
    [0.56, 0.38, 0.28],
    [0.95, 0.82, 0.72],
  ];

  const CAR_COLORS = [
    [0.95, 0.76, 0.12], // NYC Yellow Taxi
    [0.95, 0.76, 0.12], // NYC Yellow Taxi
    [0.14, 0.22, 0.36], // NYPD Cruiser
    [0.78, 0.16, 0.18],
    [0.22, 0.45, 0.76],
    [0.86, 0.88, 0.90],
    [0.24, 0.26, 0.28],
    [0.20, 0.56, 0.44],
  ];

  function createNPCManager(world) {
    const rng = makeRng(7777);

    const pedestrians = [];
    const vehicles = [];
    const thugs = [];
    const birds = [];
    const questNPCs = [];

    let activeMission = null; // { id, title, step, checkpoints: [...], timer, targetCount }
    const particles = [];
    const events = [];

    function emit(type, data) {
      events.push({ type, data });
    }

    // 1. Spawn 50 Sidewalk & Park Pedestrians
    for (let i = 0; i < 50; i++) {
      const blk = world.sidewalkBlocks[Math.floor(rng() * world.sidewalkBlocks.length)];
      const half = blk.half - 2.8;
      const side = Math.floor(rng() * 4);
      const t = (rng() - 0.5) * 2 * half;
      let x = blk.cx, z = blk.cz;
      let yaw = 0;
      if (side === 0) { x += t; z += half; yaw = Math.PI * 0.5; }
      else if (side === 1) { x += half; z += t; yaw = Math.PI; }
      else if (side === 2) { x += t; z -= half; yaw = -Math.PI * 0.5; }
      else { x -= half; z += t; yaw = 0; }

      pedestrians.push({
        id: i,
        pos: { x, y: 1.07, z },
        yaw,
        block: blk,
        patrolEdge: side,
        dirSign: rng() < 0.5 ? 1 : -1,
        speed: 2.0 + rng() * 1.3,
        phase: rng() * Math.PI * 2,
        jacket: JACKET_COLORS[Math.floor(rng() * JACKET_COLORS.length)],
        skin: SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)],
        pants: [0.16 + rng() * 0.12, 0.18 + rng() * 0.12, 0.24 + rng() * 0.15],
        reactTimer: 0,
        quote: '',
        quoteCooldown: rng() * 6,
      });
    }

    // 2. Spawn 3 Friendly Quest NPCs around Central Park & Midtown
    questNPCs.push({
      id: 'maya',
      name: 'Maya (City Photographer)',
      pos: { x: -16, y: 1.07, z: 24 },
      yaw: 0.3,
      jacket: [0.90, 0.32, 0.42],
      skin: SKIN_TONES[1],
      missionType: 'climb_race',
      prompt: 'Press [E] to talk to Maya — Rooftop Climb Challenge',
      dialog: 'Need awesome shots from the rooftops! Climb the marked Hero Tower & Midtown ledges!',
    });

    questNPCs.push({
      id: 'leo',
      name: 'Leo (Tech Engineer)',
      pos: { x: -64, y: 1.07, z: 62 },
      yaw: -0.6,
      jacket: [0.20, 0.72, 0.85],
      skin: SKIN_TONES[0],
      missionType: 'drone_hunt',
      prompt: 'Press [E] to talk to Leo — Lost Drone Retrieval',
      dialog: 'My 3 survey drones drifted onto the crane & nearby walls! Climb up and grab them!',
    });

    questNPCs.push({
      id: 'davis',
      name: 'Officer Davis',
      pos: { x: 52, y: 1.07, z: 32 },
      yaw: -1.4,
      jacket: [0.14, 0.24, 0.46],
      skin: SKIN_TONES[2],
      missionType: 'crime_patrol',
      prompt: 'Press [E] to talk to Officer Davis — City Patrol',
      dialog: 'Keep an eye on the red crime markers on your minimap, Spider-Man! Press [E] or [V] to web thugs!',
    });

    // 3. Spawn 24 Traffic Vehicles on Road Lanes
    for (let i = 0; i < 24; i++) {
      const lane = world.roadLanes[i % world.roadLanes.length];
      const along = lerp(lane.min, lane.max, rng());
      const isX = lane.axis === 'x';
      const col = CAR_COLORS[i % CAR_COLORS.length];
      const isPolice = i % 8 === 2;
      const isTaxi = i % 8 === 0 || i % 8 === 1;
      vehicles.push({
        id: i,
        lane,
        along,
        pos: {
          x: isX ? along : lane.coord,
          y: 0.72,
          z: isX ? lane.coord : along,
        },
        yaw: isX ? (lane.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) : (lane.dir > 0 ? 0 : Math.PI),
        baseSpeed: 11 + rng() * 6,
        curSpeed: 10,
        color: isPolice ? [0.14, 0.20, 0.34] : col,
        isPolice,
        isTaxi,
        hornCooldown: 0,
      });
    }

    // 4. Spawn Dynamic Crime Encounters (Street Thug Groups)
    let nextCrimeId = 1;
    function spawnCrimeGroup() {
      // Pick an intersection / sidewalk plaza away from Central Park center
      const blocks = world.sidewalkBlocks.filter((b) => !b.isPark && (Math.abs(b.gx) > 0 || Math.abs(b.gz) > 0));
      const blk = blocks[Math.floor(rng() * blocks.length)];
      const cornerX = blk.cx + (rng() < 0.5 ? -1 : 1) * (blk.half - 4.5);
      const cornerZ = blk.cz + (rng() < 0.5 ? -1 : 1) * (blk.half - 4.5);
      const groupId = nextCrimeId++;
      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2;
        thugs.push({
          id: `${groupId}_${k}`,
          groupId,
          home: { x: cornerX + Math.cos(ang) * 2.5, y: 1.07, z: cornerZ + Math.sin(ang) * 2.5 },
          pos: { x: cornerX + Math.cos(ang) * 2.5, y: 1.07, z: cornerZ + Math.sin(ang) * 2.5 },
          yaw: ang + Math.PI,
          phase: rng() * Math.PI * 2,
          webbed: false,
          webTimer: 0,
          alerted: false,
        });
      }
    }
    spawnCrimeGroup();
    spawnCrimeGroup();

    // 5. Spawn Rooftop Pigeon Flocks
    for (let i = 0; i < Math.min(8, world.buildings.length); i++) {
      const b = world.buildings[Math.floor(rng() * world.buildings.length)];
      for (let j = 0; j < 4; j++) {
        birds.push({
          home: { x: b.x + (rng() - 0.5) * b.w * 0.6, y: b.height + 0.3, z: b.z + (rng() - 0.5) * b.d * 0.6 },
          pos: { x: b.x + (rng() - 0.5) * b.w * 0.6, y: b.height + 0.3, z: b.z + (rng() - 0.5) * b.d * 0.6 },
          flying: false,
          flyTimer: 0,
          angle: rng() * Math.PI * 2,
        });
      }
    }

    function spawnBurst(pos, color, count = 8) {
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const spd = 2 + rng() * 6;
        particles.push({
          pos: { x: pos.x, y: pos.y, z: pos.z },
          vel: { x: Math.cos(a) * spd, y: 2 + rng() * 5, z: Math.sin(a) * spd },
          life: 0.45 + rng() * 0.35,
          maxLife: 0.8,
          color,
          size: 0.18 + rng() * 0.22,
        });
      }
    }

    function startMission(type) {
      if (type === 'climb_race') {
        activeMission = {
          id: 'climb_race',
          title: 'Skyscraper Climb Challenge',
          desc: 'Climb the buildings and touch each glowing beacon!',
          checkpoints: [
            { pos: { x: 88 + 21, y: 47.5, z: 0 }, label: 'Hero Tower Setback' },
            { pos: { x: 88, y: 141.5, z: 8.5 }, label: 'Hero Tower Crown' },
            { pos: { x: 88, y: 165.5, z: 0 }, label: 'Hero Tower Spire Tip!' },
          ],
          index: 0,
          timer: 120,
        };
      } else if (type === 'drone_hunt') {
        activeMission = {
          id: 'drone_hunt',
          title: 'Lost Survey Drones',
          desc: 'Climb walls & the crane to collect all 3 drones!',
          checkpoints: [
            { pos: { x: -88 + 16, y: 69.5, z: 88 + 12 }, label: 'Construction Crane Mast' },
            { pos: { x: -88 - 24, y: 69.5, z: 88 + 12 }, label: 'Crane Jib Tip' },
            { pos: { x: -88 - 10, y: 39.5, z: 88 - 8 }, label: 'Site Roof' },
          ],
          index: 0,
          timer: 120,
        };
      } else {
        // Focus nearest crime group
        if (thugs.length === 0) spawnCrimeGroup();
        emit('toast', 'Crime patrol active! Follow red icons on your minimap.');
        return;
      }
      emit('toast', `Mission Started: ${activeMission.title}`);
    }

    function interactOrStrike(player, input) {
      // 1. Check nearby unwebbed thugs for Web-Strike!
      let nearestThug = null;
      let nearestDist = 17;
      for (let i = 0; i < thugs.length; i++) {
        const t = thugs[i];
        if (t.webbed) continue;
        const d = v3Dist(player.pos, t.pos);
        if (d < nearestDist) {
          nearestDist = d;
          nearestThug = t;
        }
      }

      if (nearestThug && input.interactPressed) {
        // Zip-kick & web up thug!
        nearestThug.webbed = true;
        nearestThug.webTimer = 4.5;
        player.heroScore += 350;
        player.combo += 1;
        // Nudge player slightly above thug if far
        if (nearestDist > 3.5) {
          const dir = v3Norm(v3Sub(nearestThug.pos, player.pos));
          player.pos = v3Add(nearestThug.pos, { x: -dir.x * 1.6, y: 1.0, z: -dir.z * 1.6 });
          player.vel = { x: dir.x * 5, y: 5, z: dir.z * 5 };
        }
        spawnBurst(nearestThug.pos, [0.95, 0.98, 1.0], 12);
        emit('thwip', { kind: 'zip' });
        emit('toast', 'Thug webbed! +350 Hero Score');
        triggerCitizenCheers(nearestThug.pos);
        return;
      }

      // 2. Check Quest NPCs
      if (input.interactPressed) {
        for (let i = 0; i < questNPCs.length; i++) {
          const qn = questNPCs[i];
          if (v3Dist(player.pos, qn.pos) < 5.5) {
            emit('dialog', { npc: qn });
            if (!activeMission || activeMission.id !== qn.missionType) {
              startMission(qn.missionType);
            }
            return;
          }
        }
      }
    }

    function triggerCitizenCheers(centerPos) {
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        if (v3Dist(p.pos, centerPos) < 28) {
          p.reactTimer = 3.5;
          p.quote = THANKS_QUOTES[Math.floor(rng() * THANKS_QUOTES.length)];
        }
      }
    }

    function update(dt, player, input) {
      dt = Math.min(dt, 0.05);
      events.length = 0;

      // Consume player events for particles & NPC reactions
      for (let i = 0; i < player.events.length; i++) {
        const ev = player.events[i];
        if (ev.type === 'land' && ev.data.intensity > 0.3) {
          spawnBurst({ x: ev.data.pos.x, y: ev.data.pos.y - 0.85, z: ev.data.pos.z }, [0.85, 0.85, 0.88], 10);
        } else if (ev.type === 'token') {
          spawnBurst(ev.data.token.pos, [1.0, 0.35, 0.35], 14);
        }
      }

      interactOrStrike(player, input);

      // Update active mission checkpoints
      if (activeMission) {
        activeMission.timer -= dt;
        const cp = activeMission.checkpoints[activeMission.index];
        if (cp && v3Dist(player.pos, cp.pos) < 4.2) {
          spawnBurst(cp.pos, [0.25, 0.95, 0.65], 16);
          activeMission.index++;
          player.heroScore += 300;
          if (activeMission.index >= activeMission.checkpoints.length) {
            player.heroScore += 1000;
            emit('missionSuccess', { title: activeMission.title });
            emit('toast', `Mission Complete: ${activeMission.title}! +1000 Score`);
            activeMission = null;
          } else {
            emit('token', {});
            emit('toast', `Checkpoint reached! Next: ${activeMission.checkpoints[activeMission.index].label}`);
          }
        } else if (activeMission.timer <= 0) {
          emit('toast', `Mission expired: ${activeMission.title}. Talk to NPC to retry!`);
          activeMission = null;
        }
      }

      // Check player web-shots hitting thugs!
      for (let w = player.webShots.length - 1; w >= 0; w--) {
        const ws = player.webShots[w];
        for (let tIdx = 0; tIdx < thugs.length; tIdx++) {
          const thug = thugs[tIdx];
          if (thug.webbed) continue;
          if (v3Dist(ws.pos, thug.pos) < 1.8) {
            thug.webbed = true;
            thug.webTimer = 4.5;
            player.heroScore += 350;
            spawnBurst(thug.pos, [0.95, 0.98, 1.0], 12);
            player.webShots.splice(w, 1);
            emit('toast', 'Bullseye web shot! +350 Score');
            triggerCitizenCheers(thug.pos);
            break;
          }
        }
      }

      // 1. Update Pedestrians
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        p.quoteCooldown = Math.max(0, p.quoteCooldown - dt);
        p.reactTimer = Math.max(0, p.reactTimer - dt);

        const distToPlayer = v3Dist(p.pos, player.pos);
        if (distToPlayer < 16 && p.quoteCooldown <= 0) {
          p.reactTimer = 2.8;
          p.quoteCooldown = 9 + rng() * 6;
          p.quote = CITIZEN_QUOTES[Math.floor(rng() * CITIZEN_QUOTES.length)];
        }

        if (p.reactTimer > 0 && distToPlayer < 22) {
          // Turn to watch Spider-Man!
          const dx = player.pos.x - p.pos.x;
          const dz = player.pos.z - p.pos.z;
          p.yaw = Math.atan2(dx, dz);
        } else {
          // Patrol sidewalk perimeter cleanly
          const half = p.block.half - 2.6;
          const spd = p.speed * dt;
          if (p.patrolEdge === 0) {
            p.pos.x += spd * p.dirSign;
            p.yaw = p.dirSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            if (Math.abs(p.pos.x - p.block.cx) > half) {
              p.pos.x = p.block.cx + clamp(p.pos.x - p.block.cx, -half, half);
              p.patrolEdge = p.dirSign > 0 ? 1 : 3;
              p.dirSign = -1;
            }
          } else if (p.patrolEdge === 1) {
            p.pos.z += spd * p.dirSign;
            p.yaw = p.dirSign > 0 ? 0 : Math.PI;
            if (Math.abs(p.pos.z - p.block.cz) > half) {
              p.pos.z = p.block.cz + clamp(p.pos.z - p.block.cz, -half, half);
              p.patrolEdge = p.dirSign > 0 ? 0 : 2;
              p.dirSign = -1;
            }
          } else if (p.patrolEdge === 2) {
            p.pos.x += spd * p.dirSign;
            p.yaw = p.dirSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            if (Math.abs(p.pos.x - p.block.cx) > half) {
              p.pos.x = p.block.cx + clamp(p.pos.x - p.block.cx, -half, half);
              p.patrolEdge = p.dirSign > 0 ? 1 : 3;
              p.dirSign = 1;
            }
          } else {
            p.pos.z += spd * p.dirSign;
            p.yaw = p.dirSign > 0 ? 0 : Math.PI;
            if (Math.abs(p.pos.z - p.block.cz) > half) {
              p.pos.z = p.block.cz + clamp(p.pos.z - p.block.cz, -half, half);
              p.patrolEdge = p.dirSign > 0 ? 0 : 2;
              p.dirSign = 1;
            }
          }
          p.phase += dt * p.speed * 3.1;
        }
      }

      // 2. Update Vehicles
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        v.hornCooldown = Math.max(0, v.hornCooldown - dt);
        const lane = v.lane;
        const isX = lane.axis === 'x';

        // Check obstacle ahead (Spider-Man on street or another car in same lane)
        let blocked = false;
        const fwdX = isX ? lane.dir : 0;
        const fwdZ = isX ? 0 : lane.dir;
        const toPlayerX = player.pos.x - v.pos.x;
        const toPlayerZ = player.pos.z - v.pos.z;
        const projP = toPlayerX * fwdX + toPlayerZ * fwdZ;
        const latP = Math.abs(toPlayerX * fwdZ - toPlayerZ * fwdX);
        if (player.pos.y < 3.0 && projP > 1.5 && projP < 12.0 && latP < 2.4) {
          blocked = true;
          if (v.hornCooldown <= 0 && projP < 9) {
            v.hornCooldown = 3.5;
            emit('horn', { pos: v.pos });
          }
        }

        if (!blocked) {
          for (let j = 0; j < vehicles.length; j++) {
            if (i === j) continue;
            const o = vehicles[j];
            const dx = o.pos.x - v.pos.x;
            const dz = o.pos.z - v.pos.z;
            const proj = dx * fwdX + dz * fwdZ;
            const lat = Math.abs(dx * fwdZ - dz * fwdX);
            if (proj > 0 && proj < 9.5 && lat < 2.2) {
              blocked = true;
              break;
            }
          }
        }

        const targetSpd = blocked ? 0 : v.baseSpeed;
        v.curSpeed = lerp(v.curSpeed, targetSpd, clamp(dt * (blocked ? 7 : 2.5), 0, 1));
        v.along += lane.dir * v.curSpeed * dt;
        if (v.along > lane.max) v.along = lane.min;
        if (v.along < lane.min) v.along = lane.max;

        v.pos.x = isX ? v.along : lane.coord;
        v.pos.z = isX ? lane.coord : v.along;
      }

      // 3. Update Thugs
      let activeThugCount = 0;
      for (let i = thugs.length - 1; i >= 0; i--) {
        const th = thugs[i];
        if (th.webbed) {
          th.webTimer -= dt;
          if (th.webTimer <= 0) {
            thugs.splice(i, 1);
          }
          continue;
        }
        activeThugCount++;
        const distP = v3Dist(th.pos, player.pos);
        if (distP < 20) {
          th.alerted = true;
          th.yaw = Math.atan2(player.pos.x - th.pos.x, player.pos.z - th.pos.z);
          th.phase += dt * 6;
        } else {
          th.alerted = false;
          th.phase += dt * 2.2;
        }
      }
      if (activeThugCount === 0 && thugs.length === 0) {
        spawnCrimeGroup();
      }

      // 4. Update Birds
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        if (!b.flying && v3Dist(b.pos, player.pos) < 12) {
          b.flying = true;
          b.flyTimer = 5.5;
        }
        if (b.flying) {
          b.flyTimer -= dt;
          b.angle += dt * 2.4;
          b.pos.x = b.home.x + Math.cos(b.angle) * 8;
          b.pos.z = b.home.z + Math.sin(b.angle) * 8;
          b.pos.y = b.home.y + 4 + Math.sin(b.angle * 2) * 1.5;
          if (b.flyTimer <= 0) {
            b.flying = false;
            b.pos = { x: b.home.x, y: b.home.y, z: b.home.z };
          }
        }
      }

      // 5. Update Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        pt.vel.y -= 14 * dt;
        pt.pos.x += pt.vel.x * dt;
        pt.pos.y += pt.vel.y * dt;
        pt.pos.z += pt.vel.z * dt;
      }
    }

    // Helper: Find nearby interact prompt for HUD
    function getPromptForPlayer(player) {
      for (let i = 0; i < thugs.length; i++) {
        const t = thugs[i];
        if (!t.webbed && v3Dist(player.pos, t.pos) < 17) {
          return 'Press [E] for Web-Strike  or  [V] Web-Shot!';
        }
      }
      for (let i = 0; i < questNPCs.length; i++) {
        const qn = questNPCs[i];
        if (v3Dist(player.pos, qn.pos) < 5.5) {
          return qn.prompt;
        }
      }
      return '';
    }

    // Render all NPCs, vehicles, tokens, mission beacons, and particles!
    function drawAll(renderer, dynamicDraws, playerPos, time, timeOfDay) {
      const renderRadiusSq = 185 * 185;
      const isNight = timeOfDay === 'night' || timeOfDay === 'sunset';

      function drawHumanoid(pos, yaw, phase, jacket, pants, skin, waving, webbed = false) {
        const dx = pos.x - playerPos.x;
        const dz = pos.z - playerPos.z;
        if (dx * dx + dz * dz > renderRadiusSq) return;

        const rootQ = qFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
        const swing = waving ? 0 : Math.sin(phase) * 0.55;
        const armWave = waving ? -2.4 + Math.sin(time * 9) * 0.4 : swing;

        function pushBox(lx, ly, lz, sx, sy, sz, col, rx = 0) {
          const lp = { x: lx, y: ly, z: lz };
          const wp = v3Add(pos, qRotateVec(rootQ, lp));
          const q = rx ? qMul(rootQ, qFromAxisAngle({ x: 1, y: 0, z: 0 }, rx)) : rootQ;
          dynamicDraws.push({ mesh: renderer.unitBox, matrix: m4Compose(wp, q, { x: sx, y: sy, z: sz }), tint: col, texture: 'plain' });
        }

        // Torso & Head
        pushBox(0, 0.25, 0, 0.42, 0.52, 0.24, jacket);
        const hp = v3Add(pos, qRotateVec(rootQ, { x: 0, y: 0.68, z: 0 }));
        dynamicDraws.push({ mesh: renderer.unitSphere, matrix: m4Compose(hp, rootQ, { x: 0.28, y: 0.30, z: 0.28 }), tint: skin, texture: 'plain' });
        // Arms
        pushBox(0.28, 0.26, 0, 0.13, 0.44, 0.13, jacket, armWave);
        pushBox(-0.28, 0.26, 0, 0.13, 0.44, 0.13, jacket, -swing);
        // Legs
        pushBox(0.11, -0.34, 0, 0.15, 0.56, 0.16, pants, -swing * 0.8);
        pushBox(-0.11, -0.34, 0, 0.15, 0.56, 0.16, pants, swing * 0.8);

        if (webbed) {
          dynamicDraws.push({
            mesh: renderer.unitSphere,
            matrix: m4Compose({ x: pos.x, y: pos.y + 0.1, z: pos.z }, rootQ, { x: 0.88, y: 1.45, z: 0.88 }),
            tint: [0.95, 0.97, 1.0],
            texture: 'suit',
            unlit: true,
          });
        }
      }

      // Pedestrians
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        drawHumanoid(p.pos, p.yaw, p.phase, p.jacket, p.pants, p.skin, p.reactTimer > 0);
      }

      // Quest NPCs + Floating Cyan Marker
      for (let i = 0; i < questNPCs.length; i++) {
        const qn = questNPCs[i];
        drawHumanoid(qn.pos, qn.yaw, 0, qn.jacket, [0.16, 0.18, 0.22], qn.skin, true);
        const bob = Math.sin(time * 3.5 + i) * 0.25;
        const mq = qFromAxisAngle({ x: 0, y: 1, z: 0 }, time * 2);
        dynamicDraws.push({
          mesh: renderer.unitBox,
          matrix: m4Compose({ x: qn.pos.x, y: qn.pos.y + 1.85 + bob, z: qn.pos.z }, mq, { x: 0.35, y: 0.35, z: 0.35 }),
          tint: [0.22, 0.88, 1.0],
          texture: 'plain',
          unlit: true,
          noShadow: true,
        });
      }

      // Thugs + Floating Red Alert Marker
      for (let i = 0; i < thugs.length; i++) {
        const th = thugs[i];
        drawHumanoid(th.pos, th.yaw, th.phase, [0.18, 0.18, 0.20], [0.14, 0.14, 0.16], [0.76, 0.58, 0.48], th.alerted && !th.webbed, th.webbed);
        if (!th.webbed) {
          const bob = Math.sin(time * 4.5 + i) * 0.2;
          dynamicDraws.push({
            mesh: renderer.unitSphere,
            matrix: m4Compose({ x: th.pos.x, y: th.pos.y + 1.7 + bob, z: th.pos.z }, qIdentity(), { x: 0.30, y: 0.30, z: 0.30 }),
            tint: [1.0, 0.22, 0.22],
            texture: 'plain',
            unlit: true,
            noShadow: true,
          });
        }
      }

      // Traffic Vehicles
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        const dx = v.pos.x - playerPos.x;
        const dz = v.pos.z - playerPos.z;
        if (dx * dx + dz * dz > renderRadiusSq) continue;
        const q = qFromAxisAngle({ x: 0, y: 1, z: 0 }, v.yaw);
        // Body
        dynamicDraws.push({
          mesh: renderer.unitBox,
          matrix: m4Compose(v.pos, q, { x: 2.1, y: 0.82, z: 4.4 }),
          tint: v.color,
          texture: 'plain',
          specStrength: 0.65,
        });
        // Cabin
        const cabPos = v3Add(v.pos, qRotateVec(q, { x: 0, y: 0.62, z: -0.15 }));
        dynamicDraws.push({
          mesh: renderer.unitBox,
          matrix: m4Compose(cabPos, q, { x: 1.78, y: 0.62, z: 2.2 }),
          tint: [0.22, 0.30, 0.38],
          texture: 'plain',
          specStrength: 0.8,
        });
        // Taxi sign or NYPD siren bar
        if (v.isTaxi || v.isPolice) {
          const topPos = v3Add(v.pos, qRotateVec(q, { x: 0, y: 1.04, z: -0.1 }));
          const flash = Math.sin(time * 12 + v.id) > 0;
          dynamicDraws.push({
            mesh: renderer.unitBox,
            matrix: m4Compose(topPos, q, { x: v.isPolice ? 1.1 : 0.6, y: 0.16, z: 0.28 }),
            tint: v.isPolice ? (flash ? [0.2, 0.5, 1.0] : [1.0, 0.2, 0.2]) : [1.0, 0.92, 0.45],
            texture: 'plain',
            unlit: true,
            noShadow: true,
          });
        }
        // Headlights & Taillights
        if (isNight) {
          const hl = v3Add(v.pos, qRotateVec(q, { x: 0.68, y: 0.05, z: 2.22 }));
          const hr = v3Add(v.pos, qRotateVec(q, { x: -0.68, y: 0.05, z: 2.22 }));
          dynamicDraws.push({
            mesh: renderer.unitBox,
            matrix: m4Compose(hl, q, { x: 0.35, y: 0.18, z: 0.08 }),
            tint: [1.0, 0.96, 0.78],
            texture: 'plain',
            unlit: true,
            noShadow: true,
          });
          dynamicDraws.push({
            mesh: renderer.unitBox,
            matrix: m4Compose(hr, q, { x: 0.35, y: 0.18, z: 0.08 }),
            tint: [1.0, 0.96, 0.78],
            texture: 'plain',
            unlit: true,
            noShadow: true,
          });
        }
      }

      // Collectible Spider Tokens (spinning glowing red/gold orbs!)
      for (let i = 0; i < world.tokens.length; i++) {
        const tok = world.tokens[i];
        if (tok.collected) continue;
        const dx = tok.pos.x - playerPos.x;
        const dz = tok.pos.z - playerPos.z;
        if (dx * dx + dz * dz > 280 * 280) continue;
        const bob = Math.sin(time * 2.8 + tok.phase) * 0.35;
        const q = qFromAxisAngle({ x: 0, y: 1, z: 0 }, time * 2.2 + tok.phase);
        const p = { x: tok.pos.x, y: tok.pos.y + bob, z: tok.pos.z };
        dynamicDraws.push({
          mesh: renderer.unitSphere,
          matrix: m4Compose(p, q, { x: 1.05, y: 1.05, z: 1.05 }),
          tint: [1.0, 0.25, 0.22],
          texture: 'suit',
          unlit: true,
          noShadow: true,
        });
        dynamicDraws.push({
          mesh: renderer.unitBox,
          matrix: m4Compose(p, q, { x: 1.45, y: 0.16, z: 1.45 }),
          tint: [1.0, 0.85, 0.25],
          texture: 'plain',
          unlit: true,
          noShadow: true,
        });
      }

      // Active Mission Checkpoint Beacon
      if (activeMission && activeMission.checkpoints[activeMission.index]) {
        const cp = activeMission.checkpoints[activeMission.index];
        const q = qFromAxisAngle({ x: 0, y: 1, z: 0 }, time * 2.5);
        dynamicDraws.push({
          mesh: renderer.unitCyl,
          matrix: m4Compose({ x: cp.pos.x, y: cp.pos.y + 3.0, z: cp.pos.z }, q, { x: 1.8, y: 6.5, z: 1.8 }),
          tint: [0.22, 0.95, 0.68],
          texture: 'plain',
          unlit: true,
          noShadow: true,
        });
      }

      // Rooftop Pigeons
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const dx = b.pos.x - playerPos.x;
        const dz = b.pos.z - playerPos.z;
        if (dx * dx + dz * dz > 110 * 110) continue;
        const q = qFromAxisAngle({ x: 0, y: 1, z: 0 }, b.angle);
        dynamicDraws.push({
          mesh: renderer.unitBox,
          matrix: m4Compose(b.pos, q, { x: b.flying ? 0.65 : 0.25, y: 0.14, z: 0.34 }),
          tint: [0.72, 0.74, 0.78],
          texture: 'plain',
          noShadow: true,
        });
      }

      // Particles
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        const s = pt.size * (pt.life / pt.maxLife);
        dynamicDraws.push({
          mesh: renderer.unitSphere,
          matrix: m4Compose(pt.pos, qIdentity(), { x: s, y: s, z: s }),
          tint: pt.color,
          texture: 'plain',
          unlit: true,
          noShadow: true,
        });
      }
    }

    return {
      pedestrians,
      questNPCs,
      vehicles,
      thugs,
      birds,
      events,
      getActiveMission: () => activeMission,
      getPromptForPlayer,
      update,
      drawAll,
    };
  }

  global.SpiderNPC = {
    createNPCManager,
  };
})(typeof window !== 'undefined' ? window : globalThis);
