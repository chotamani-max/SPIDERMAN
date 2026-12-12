(function (global) {
  'use strict';

  const {
    v3, v3Clone, v3Add, v3Sub, v3Scale, v3AddScaled, v3Dot, v3Cross,
    v3Len, v3LenSq, v3Dist, v3Norm, v3Lerp, v3ProjectPlane,
    qIdentity, qFromAxisAngle, qMul, qRotateVec, qSlerp, qFromBasis,
    m4Identity, m4Compose, m4Mul,
    clamp, lerp, damp, sphereVsAABB, closestPointOnAABB, raycastAABB
  } = global.SpiderMath;

  const GRAVITY = 28.0;
  const BODY_RADIUS = 0.50;
  const STAND_HALF_H = 0.95;

  function createPlayer(world) {
    const player = {
      pos: v3(0, 1.2, 34), // Starts near Central Park looking toward Hero Tower & Midtown
      vel: v3(0, 0, 0),
      yaw: Math.PI, // Facing North (-Z)
      orient: qIdentity(),
      state: 'ground', // 'ground' | 'air' | 'climb' | 'swing' | 'zip'
      grounded: true,
      groundY: 0.22,

      // Climbing state
      wallNormal: v3(0, 0, 1),
      wallCollider: null,
      climbDir: v3(0, 1, 0),
      wallRunning: false,
      climbDetachCooldown: 0,
      mantleTimer: 0,

      // Swinging state
      swingAnchor: null,
      swingCollider: null,
      ropeLength: 20,
      swingHand: 1, // +1 right hand, -1 left hand
      swingTimer: 0,

      // Web-Zip state
      zipTarget: null,
      zipWebPoint: null,
      zipMode: 'rooftop',
      zipCollider: null,
      zipNormal: v3(0, 1, 0),
      zipSpeed: 54,

      // Air / Jump / Dive
      jumpCharge: 0,
      diving: false,
      airFlip: 0,
      animTime: 0,
      climbPhase: 0,
      landImpact: 0,

      // Web-shot / Combat burst
      webShots: [],
      strikeCooldown: 0,

      // Gameplay stats
      tokensCollected: 0,
      heroScore: 0,
      combo: 0,
      maxHeightReached: 0,
      speedKmh: 0,
      altitude: 0,

      // Events emitted for audio/HUD callbacks
      events: [],
    };

    function emit(type, data) {
      player.events.push({ type, data });
    }

    function resolveGroundAndWalls(dt, allowClimbAttach, input) {
      const nearby = world.queryNear(player.pos.x, player.pos.z, 6);
      let groundedNow = false;
      let highestFloor = 0.0; // Base road level

      // Keep within playable island bounds
      const bound = world.MAP_HALF - 1.5;
      if (player.pos.x < -bound) { player.pos.x = -bound; player.vel.x = Math.max(0, player.vel.x); }
      if (player.pos.x > bound) { player.pos.x = bound; player.vel.x = Math.min(0, player.vel.x); }
      if (player.pos.z < -bound) { player.pos.z = -bound; player.vel.z = Math.max(0, player.vel.z); }
      if (player.pos.z > bound) { player.pos.z = bound; player.vel.z = Math.min(0, player.vel.z); }

      // 1. Check horizontal & vertical collisions against AABBs
      // Capsule-like representation: lower sphere (feet/hips) + upper sphere (chest/head)
      const lowerOff = -0.45;
      const upperOff = 0.45;

      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < nearby.length; i++) {
          const c = nearby[i];

          // Check feet support for standing on roofs / sidewalks / skybridges
          const withinXZ =
            player.pos.x >= c.min.x - BODY_RADIUS * 0.65 &&
            player.pos.x <= c.max.x + BODY_RADIUS * 0.65 &&
            player.pos.z >= c.min.z - BODY_RADIUS * 0.65 &&
            player.pos.z <= c.max.z + BODY_RADIUS * 0.65;

          if (withinXZ) {
            const feetY = player.pos.y - STAND_HALF_H;
            if (feetY >= c.max.y - 0.55 && feetY <= c.max.y + 0.16 && player.vel.y <= 2.5) {
              if (c.max.y > highestFloor) {
                highestFloor = c.max.y;
                groundedNow = true;
              }
            }
          }

          // Skip sidewalk horizontal push if above sidewalk top
          if (c.kind === 'sidewalk' && player.pos.y - STAND_HALF_H >= c.max.y - 0.35) {
            continue;
          }

          // Sphere checks at lower & upper body
          const spheres = [
            { x: player.pos.x, y: player.pos.y + lowerOff, z: player.pos.z },
            { x: player.pos.x, y: player.pos.y + upperOff, z: player.pos.z },
          ];
          for (let s = 0; s < spheres.length; s++) {
            const hit = sphereVsAABB(spheres[s], BODY_RADIUS, c.min, c.max);
            if (!hit) continue;

            // If we hit a vertical climbable wall face while moving into it or airborne, attach!
            const isVerticalWall = Math.abs(hit.normal.y) < 0.35;
            if (
              allowClimbAttach &&
              isVerticalWall &&
              c.climbable &&
              player.climbDetachCooldown <= 0 &&
              player.pos.y > c.min.y + 0.55 &&
              player.pos.y < c.max.y + 0.25
            ) {
              // Check if player is pushing toward wall or jumping/swinging onto it
              const pushInto = -(input.moveWorld.x * hit.normal.x + input.moveWorld.z * hit.normal.z);
              const velInto = -(player.vel.x * hit.normal.x + player.vel.z * hit.normal.z);
              if (pushInto > 0.12 || velInto > 1.8 || !player.grounded) {
                attachToWall(c, hit.normal, {
                  x: hit.point.x,
                  y: clamp(player.pos.y, c.min.y + 0.8, c.max.y - 0.25),
                  z: hit.point.z,
                });
                return;
              }
            }

            // Push out
            player.pos.x += hit.normal.x * hit.penetration;
            player.pos.y += hit.normal.y * hit.penetration;
            player.pos.z += hit.normal.z * hit.penetration;

            const vn = v3Dot(player.vel, hit.normal);
            if (vn < 0) {
              player.vel.x -= hit.normal.x * vn;
              player.vel.y -= hit.normal.y * vn;
              player.vel.z -= hit.normal.z * vn;
            }
            if (hit.normal.y > 0.65 && player.vel.y <= 0) {
              groundedNow = true;
              highestFloor = Math.max(highestFloor, c.max.y);
            }
          }
        }
      }

      // Road floor clamp
      if (player.pos.y - STAND_HALF_H <= highestFloor + 0.04 && player.vel.y <= 0.5) {
        const impactSpeed = -player.vel.y;
        player.pos.y = highestFloor + STAND_HALF_H;
        player.vel.y = 0;
        if (!player.grounded && impactSpeed > 14) {
          player.landImpact = clamp((impactSpeed - 12) / 28, 0.2, 1.0);
          emit('land', { intensity: player.landImpact, pos: v3Clone(player.pos) });
        } else if (!player.grounded && impactSpeed > 4) {
          emit('step', { surface: 'ground' });
        }
        player.grounded = true;
        player.groundY = highestFloor;
        player.diving = false;
        if (player.state === 'air') {
          player.state = 'ground';
        }
      } else {
        player.grounded = groundedNow;
        if (groundedNow && player.vel.y <= 0) {
          player.pos.y = highestFloor + STAND_HALF_H;
          player.vel.y = 0;
          player.diving = false;
          if (player.state === 'air') player.state = 'ground';
        } else if (!groundedNow && player.state === 'ground') {
          player.state = 'air';
        }
      }
    }

    function attachToWall(collider, normal, hitPoint) {
      const n = v3Norm({ x: normal.x, y: 0, z: normal.z });
      player.state = 'climb';
      player.grounded = false;
      player.diving = false;
      player.wallCollider = collider;
      player.wallNormal = n;
      player.pos.x = hitPoint.x + n.x * 0.50;
      player.pos.y = clamp(hitPoint.y, collider.min.y + 0.75, collider.max.y - 0.15);
      player.pos.z = hitPoint.z + n.z * 0.50;

      // Preserve some tangential momentum along the wall!
      const tangentVel = v3ProjectPlane(player.vel, n);
      player.vel = v3Scale(tangentVel, 0.45);
      player.climbDir = v3LenSq(tangentVel) > 4 ? v3Norm(tangentVel) : v3(0, 1, 0);
      emit('wallAttach', { pos: v3Clone(player.pos), normal: n });
    }

    function detachFromWall(jumpImpulse = false, awayBias = 1.0) {
      const n = player.wallNormal;
      player.state = 'air';
      player.wallCollider = null;
      player.climbDetachCooldown = 0.22;
      if (jumpImpulse) {
        player.vel = {
          x: n.x * 12.5 * awayBias + player.vel.x * 0.55,
          y: 16.5,
          z: n.z * 12.5 * awayBias + player.vel.z * 0.55,
        };
        player.airFlip = 1.0;
        emit('jump', { wallJump: true });
      } else {
        player.pos = v3AddScaled(player.pos, n, 0.25);
        player.vel = v3AddScaled(player.vel, n, 3.0);
      }
    }

    function updateClimbing(dt, input, camForward, camRight) {
      const c = player.wallCollider;
      if (!c) {
        player.state = 'air';
        return;
      }

      const n = player.wallNormal;
      const worldUp = v3(0, 1, 0);

      // Determine intuitive climb movement vectors on the wall plane:
      // Screen-right projected onto wall plane always maps A/D left/right when facing wall.
      // When looking parallel along a wall with Sprint held, W runs forward along the building!
      const intoWall = clamp(-(camForward.x * n.x + camForward.z * n.z), -1, 1);
      const parallelWallRun = input.sprint && intoWall < 0.35 && Math.abs(camForward.y) < 0.5;
      player.wallRunning = input.sprint && (Math.abs(input.forward) > 0.1 || Math.abs(input.right) > 0.1);

      let moveDir = v3(0, 0, 0);
      if (parallelWallRun) {
        const fwdOnWall = v3Norm(v3ProjectPlane({ x: camForward.x, y: 0.28, z: camForward.z }, n), worldUp);
        const sideCross = v3Cross(worldUp, n);
        const camSideSign = v3Dot(camForward, sideCross) >= 0 ? 1 : -1;
        moveDir = v3Add(
          v3Scale(fwdOnWall, input.forward),
          v3Scale(worldUp, -input.right * camSideSign * 0.85) // A into wall climbs slightly up, D away goes down
        );
      } else {
        const rightOnWall = v3Norm(v3ProjectPlane(camRight, n), v3Cross(worldUp, n));
        // Keep horizontal tangent strictly horizontal on vertical walls
        rightOnWall.y = 0;
        const horizRight = v3Norm(rightOnWall, v3Cross(worldUp, n));
        moveDir = v3Add(
          v3Scale(worldUp, input.forward),
          v3Scale(horizRight, input.right)
        );
      }

      const moveMag = v3Len(moveDir);
      if (moveMag > 0.01) {
        moveDir = v3Scale(moveDir, 1 / Math.max(1, moveMag));
      }

      const maxClimbSpeed = input.sprint ? 19.5 : 10.5;
      const targetVel = v3Scale(moveDir, maxClimbSpeed * Math.min(1, moveMag));
      player.vel.x = damp(player.vel.x, targetVel.x, 14, dt);
      player.vel.y = damp(player.vel.y, targetVel.y, 14, dt);
      player.vel.z = damp(player.vel.z, targetVel.z, 14, dt);

      if (v3LenSq(player.vel) > 0.8) {
        player.climbDir = v3Lerp(player.climbDir, v3Norm(player.vel), clamp(dt * 12, 0, 1));
        player.climbDir = v3Norm(v3ProjectPlane(player.climbDir, n), worldUp);
        player.climbPhase += v3Len(player.vel) * dt * (input.sprint ? 0.9 : 1.15);
      }

      // Advance along wall
      const nextPos = v3AddScaled(player.pos, player.vel, dt);

      // 1. Wall-jump / Drop controls
      if (input.jumpPressed) {
        if (input.forward > 0.5 && intoWall > 0.45 && input.sprint) {
          // Upward wall-boost leap
          player.state = 'air';
          player.wallCollider = null;
          player.climbDetachCooldown = 0.18;
          player.vel = { x: n.x * 4.5, y: 21.0, z: n.z * 4.5 };
          emit('jump', { wallJump: true });
          return;
        }
        detachFromWall(true, 1.0);
        return;
      }

      if (input.divePressed) {
        detachFromWall(false, 1.0);
        return;
      }

      // 2. Check if climbing onto a perpendicular inside wall (e.g., upper setback or adjacent building)
      const nearby = world.queryNear(nextPos.x, nextPos.z, 4);
      for (let i = 0; i < nearby.length; i++) {
        const other = nearby[i];
        if (other.id === c.id || !other.climbable) continue;
        const hit = sphereVsAABB(nextPos, 0.48, other.min, other.max);
        if (hit && Math.abs(hit.normal.y) < 0.35 && v3Dot(hit.normal, n) < 0.5) {
          attachToWall(other, hit.normal, hit.point);
          return;
        }
      }

      // 3. Check rooftop mantle when climbing past c.max.y!
      if (nextPos.y >= c.max.y - 0.12 && player.vel.y > 0.2) {
        // Check if rooftop surface just inward is clear of upper building tiers
        const roofSpot = {
          x: clamp(nextPos.x - n.x * 1.15, c.min.x + 0.5, c.max.x - 0.5),
          y: c.max.y + STAND_HALF_H + 0.15,
          z: clamp(nextPos.z - n.z * 1.15, c.min.z + 0.5, c.max.z - 0.5),
        };
        let blockedBySetback = false;
        let setbackHit = null;
        for (let i = 0; i < nearby.length; i++) {
          const other = nearby[i];
          if (other.id === c.id || !other.climbable) continue;
          const hit = sphereVsAABB(roofSpot, 0.45, other.min, other.max);
          if (hit) {
            blockedBySetback = true;
            setbackHit = { other, hit };
            break;
          }
        }

        if (blockedBySetback && setbackHit && Math.abs(setbackHit.hit.normal.y) < 0.4) {
          attachToWall(setbackHit.other, setbackHit.hit.normal, setbackHit.hit.point);
          return;
        }

        // Mantle cleanly onto the roof!
        player.state = 'ground';
        player.grounded = true;
        player.wallCollider = null;
        player.pos = {
          x: roofSpot.x,
          y: c.max.y + STAND_HALF_H,
          z: roofSpot.z,
        };
        player.vel = { x: -n.x * 5.5, y: 2.5, z: -n.z * 5.5 };
        player.mantleTimer = 0.26;
        player.groundY = c.max.y;
        emit('mantle', { pos: v3Clone(player.pos) });
        return;
      }

      // 4. Check crawling down to ground/sidewalk
      if (nextPos.y <= Math.max(0.85, c.min.y + 0.65) && player.vel.y < -0.2) {
        player.state = 'ground';
        player.wallCollider = null;
        player.climbDetachCooldown = 0.15;
        player.pos = {
          x: nextPos.x + n.x * 0.45,
          y: Math.max(0.22 + STAND_HALF_H, c.min.y + STAND_HALF_H),
          z: nextPos.z + n.z * 0.45,
        };
        player.vel = v3(0, 0, 0);
        return;
      }

      // 5. Check horizontal corner wrapping around building edges!
      const margin = 0.12;
      if (Math.abs(n.z) > 0.5) {
        // Currently on +Z or -Z face; check X bounds
        if (nextPos.x > c.max.x + margin) {
          wrapCorner(c, v3(1, 0, 0), nextPos.y, c.max.z, c.min.z, n.z > 0);
          return;
        }
        if (nextPos.x < c.min.x - margin) {
          wrapCorner(c, v3(-1, 0, 0), nextPos.y, c.max.z, c.min.z, n.z > 0);
          return;
        }
      } else {
        // Currently on +X or -X face; check Z bounds
        if (nextPos.z > c.max.z + margin) {
          wrapCorner(c, v3(0, 0, 1), nextPos.y, c.max.x, c.min.x, n.x > 0);
          return;
        }
        if (nextPos.z < c.min.z - margin) {
          wrapCorner(c, v3(0, 0, -1), nextPos.y, c.max.x, c.min.x, n.x > 0);
          return;
        }
      }

      // Keep glued accurately to wall surface
      if (n.x > 0.5) nextPos.x = c.max.x + 0.50;
      else if (n.x < -0.5) nextPos.x = c.min.x - 0.50;
      else if (n.z > 0.5) nextPos.z = c.max.z + 0.50;
      else if (n.z < -0.5) nextPos.z = c.min.z - 0.50;

      player.pos = nextPos;
      player.pos.y = clamp(player.pos.y, c.min.y + 0.65, c.max.y - 0.10);

      // Update orientation smoothly: belly faces -n, head points along climbDir
      const targetOrient = qFromBasis(v3Scale(n, -1), player.climbDir);
      player.orient = qSlerp(player.orient, targetOrient, clamp(dt * 16, 0, 1));
    }

    function wrapCorner(c, newNormal, y, maxOther, minOther, fromPositiveSide) {
      const offsetIn = 0.45;
      const newPos = {
        x: newNormal.x !== 0 ? (newNormal.x > 0 ? c.max.x + 0.50 : c.min.x - 0.50)
          : (fromPositiveSide ? maxOther - offsetIn : minOther + offsetIn),
        y: clamp(y, c.min.y + 0.65, c.max.y - 0.12),
        z: newNormal.z !== 0 ? (newNormal.z > 0 ? c.max.z + 0.50 : c.min.z - 0.50)
          : (fromPositiveSide ? maxOther - offsetIn : minOther + offsetIn),
      };

      // Make sure wrapped position doesn't overlap an adjacent touching building
      const nearby = world.queryNear(newPos.x, newPos.z, 3);
      for (let i = 0; i < nearby.length; i++) {
        const other = nearby[i];
        if (other.id === c.id || !other.climbable) continue;
        const hit = sphereVsAABB(newPos, 0.44, other.min, other.max);
        if (hit && Math.abs(hit.normal.y) < 0.35) {
          attachToWall(other, hit.normal, hit.point);
          return;
        }
      }

      player.wallNormal = newNormal;
      player.pos = newPos;
      // Rotate velocity gently onto new plane
      const spd = v3Len(player.vel);
      const along = v3Norm(v3ProjectPlane(player.vel, newNormal), { x: 0, y: 1, z: 0 });
      player.vel = v3Scale(along, spd * 0.85);
      emit('cornerWrap', {});
    }

    function startSwing(camForward) {
      const anchor = world.findSwingAnchor(player.pos, camForward, player.vel);
      if (!anchor) return false;

      player.state = 'swing';
      player.grounded = false;
      player.diving = false;
      player.wallCollider = null;
      player.swingAnchor = v3Clone(anchor.point);
      player.swingCollider = anchor.collider;
      player.ropeLength = clamp(v3Dist(player.pos, anchor.point) * 0.94, 8, 62);
      player.swingTimer = 0;

      // Choose left or right shooting hand based on which side anchor is on
      const toAnchor = v3Sub(anchor.point, player.pos);
      const rightVec = v3Cross(v3(0, 1, 0), camForward);
      player.swingHand = v3Dot(toAnchor, rightVec) >= 0 ? -1 : 1;

      // Give a slight initial forward/upward kick if swinging from low altitude
      if (player.pos.y < 6 && player.vel.y < 6) {
        player.vel.y = Math.max(player.vel.y, 7.5);
      }
      const fwdHoriz = v3Norm({ x: camForward.x, y: 0, z: camForward.z });
      player.vel = v3AddScaled(player.vel, fwdHoriz, 5.5);

      emit('thwip', { kind: 'swing', pos: v3Clone(anchor.point) });
      return true;
    }

    function releaseSwing(boostJump = false) {
      if (player.state !== 'swing') return;
      player.state = 'air';
      player.swingAnchor = null;
      player.swingCollider = null;
      if (boostJump) {
        // Satisfying Spider-Man swing launch!
        const horizSpd = Math.hypot(player.vel.x, player.vel.z);
        player.vel.y = Math.max(player.vel.y + 8.5, 13.5 + horizSpd * 0.14);
        const hDir = v3Norm({ x: player.vel.x, y: 0, z: player.vel.z }, { x: Math.sin(player.yaw), y: 0, z: Math.cos(player.yaw) });
        player.vel.x += hDir.x * 5.0;
        player.vel.z += hDir.z * 5.0;
        player.airFlip = 1.0;
        emit('jump', { swingLaunch: true });
      }
    }

    function startZip(camPos, camForward) {
      const target = world.findZipTarget(camPos, camForward, player.pos);
      if (!target) return false;
      player.state = 'zip';
      player.grounded = false;
      player.diving = false;
      player.wallCollider = null;
      player.swingAnchor = null;
      player.zipTarget = target.point;
      player.zipWebPoint = target.webPoint;
      player.zipMode = target.mode;
      player.zipCollider = target.collider;
      player.zipNormal = target.normal;
      player.zipSpeed = 58;
      emit('thwip', { kind: 'zip', pos: v3Clone(target.webPoint) });
      return true;
    }

    function fireWebShot(camPos, camForward) {
      if (player.strikeCooldown > 0) return;
      player.strikeCooldown = 0.25;
      const start = v3Add(player.pos, { x: 0, y: 0.4, z: 0 });
      const dir = v3Norm(camForward);
      player.webShots.push({
        pos: start,
        vel: v3Scale(dir, 82),
        life: 0.9,
      });
      emit('thwip', { kind: 'shot', pos: start });
    }

    function update(dt, input, camera) {
      dt = Math.min(dt, 0.05);
      player.events.length = 0;
      player.animTime += dt;
      player.climbDetachCooldown = Math.max(0, player.climbDetachCooldown - dt);
      player.mantleTimer = Math.max(0, player.mantleTimer - dt);
      player.strikeCooldown = Math.max(0, player.strikeCooldown - dt);
      player.landImpact = Math.max(0, player.landImpact - dt * 2.5);
      player.airFlip = Math.max(0, player.airFlip - dt * 1.45);

      const camForward = camera.forward;
      const camRight = camera.right;
      const camHorizFwd = v3Norm({ x: camForward.x, y: 0, z: camForward.z }, { x: 0, y: 0, z: -1 });
      const camHorizRight = v3Norm({ x: camRight.x, y: 0, z: camRight.z }, { x: 1, y: 0, z: 0 });

      const moveWorld = v3Add(
        v3Scale(camHorizFwd, input.forward),
        v3Scale(camHorizRight, input.right)
      );
      const moveLen = v3Len(moveWorld);
      const normMove = moveLen > 0.01 ? v3Scale(moveWorld, 1 / Math.max(1, moveLen)) : v3(0, 0, 0);
      input.moveWorld = normMove;

      // Update active web shots
      for (let i = player.webShots.length - 1; i >= 0; i--) {
        const ws = player.webShots[i];
        ws.pos = v3AddScaled(ws.pos, ws.vel, dt);
        ws.life -= dt;
        if (ws.life <= 0) {
          player.webShots.splice(i, 1);
        }
      }

      // Check Web-Zip trigger
      if (input.zipPressed) {
        startZip(camera.pos, camForward);
      }

      // Check Web-Shot trigger
      if (input.webShotPressed) {
        fireWebShot(camera.pos, camForward);
      }

      // Check Swing start / hold / release
      if (player.state === 'swing') {
        if (!input.swingHeld) {
          releaseSwing(false);
        } else if (input.jumpPressed) {
          releaseSwing(true);
        }
      } else if (input.swingPressed && player.state !== 'zip') {
        startSwing(camForward);
      }

      // State machine
      if (player.state === 'zip') {
        const toTarget = v3Sub(player.zipTarget, player.pos);
        const dist = v3Len(toTarget);
        const stepDist = player.zipSpeed * dt;
        if (dist <= stepDist + 0.65) {
          if (player.zipMode === 'wall' && player.zipCollider) {
            attachToWall(player.zipCollider, player.zipNormal, player.zipWebPoint);
          } else {
            player.pos = {
              x: player.zipTarget.x,
              y: player.zipTarget.y + STAND_HALF_H,
              z: player.zipTarget.z,
            };
            player.vel = v3(0, 0, 0);
            player.state = 'ground';
            player.grounded = true;
            player.groundY = player.zipTarget.y;
            emit('land', { intensity: 0.35, pos: v3Clone(player.pos) });
          }
          player.zipTarget = null;
        } else {
          const dir = v3Scale(toTarget, 1 / dist);
          player.vel = v3Scale(dir, player.zipSpeed);
          player.pos = v3AddScaled(player.pos, dir, stepDist);
          player.orient = qSlerp(player.orient, qFromBasis(dir, { x: 0, y: 1, z: 0 }), clamp(dt * 18, 0, 1));
        }
      } else if (player.state === 'climb') {
        updateClimbing(dt, input, camForward, camRight);
      } else if (player.state === 'swing') {
        player.swingTimer += dt;
        const anchor = player.swingAnchor;

        // Gravity + air pump acceleration in camera/input direction
        player.vel.y -= GRAVITY * dt;
        const pumpAccel = (input.forward > 0 ? 22 : 12) + (input.sprint ? 8 : 0);
        if (moveLen > 0.01) {
          player.vel.x += normMove.x * pumpAccel * dt;
          player.vel.z += normMove.z * pumpAccel * dt;
        }

        // Gently reel in slightly if holding forward or close to ground
        if (player.pos.y < 8 && player.ropeLength > 9) {
          player.ropeLength = Math.max(8, player.ropeLength - 9.0 * dt);
        } else if (input.sprint && player.ropeLength > 12) {
          player.ropeLength -= 2.5 * dt;
        }

        player.pos = v3AddScaled(player.pos, player.vel, dt);

        // Enforce taut pendulum constraint
        const fromAnchor = v3Sub(player.pos, anchor);
        const dist = v3Len(fromAnchor);
        if (dist > player.ropeLength && dist > 0.01) {
          const dir = v3Scale(fromAnchor, 1 / dist);
          player.pos = v3AddScaled(anchor, dir, player.ropeLength);
          const radialVel = v3Dot(player.vel, dir);
          if (radialVel > 0) {
            player.vel = v3AddScaled(player.vel, dir, -radialVel);
          }
          // Gentle aerodynamic drag keeps top speed controllable & smooth
          player.vel = v3Scale(player.vel, 1 - 0.08 * dt);
        }

        // Floor clearance while swinging low over streets
        if (player.pos.y < 1.35) {
          player.pos.y = 1.35;
          player.vel.y = Math.max(player.vel.y, 3.0);
        }

        // Collide with buildings if swinging into a wall -> auto attach!
        resolveGroundAndWalls(dt, true, input);

        if (player.state === 'swing') {
          const hSpeed = Math.hypot(player.vel.x, player.vel.z);
          if (hSpeed > 0.5) {
            player.yaw = Math.atan2(player.vel.x, player.vel.z);
          }
          const ropeUp = v3Norm(v3Sub(anchor, player.pos));
          const fwd = v3Norm(v3ProjectPlane(player.vel, ropeUp), { x: Math.sin(player.yaw), y: 0, z: Math.cos(player.yaw) });
          player.orient = qSlerp(player.orient, qFromBasis(fwd, ropeUp), clamp(dt * 12, 0, 1));
        }
      } else {
        // Ground or Air locomotion
        if (player.grounded) {
          const maxSpd = input.sprint ? 21.5 : 10.5;
          const targetVx = normMove.x * maxSpd * Math.min(1, moveLen);
          const targetVz = normMove.z * maxSpd * Math.min(1, moveLen);
          const accel = moveLen > 0.01 ? 14 : 18;
          player.vel.x = damp(player.vel.x, targetVx, accel, dt);
          player.vel.z = damp(player.vel.z, targetVz, accel, dt);

          // Charge jump or instant jump
          if (input.jumpHeld) {
            player.jumpCharge = Math.min(1, player.jumpCharge + dt * 1.45);
          }
          if (input.jumpPressed || (input.jumpReleased && player.jumpCharge > 0.1)) {
            const chargeBonus = player.jumpCharge * 9.5;
            player.vel.y = (input.sprint ? 15.5 : 13.5) + chargeBonus;
            if (moveLen > 0.1) {
              player.vel.x += normMove.x * (3.5 + player.jumpCharge * 6);
              player.vel.z += normMove.z * (3.5 + player.jumpCharge * 6);
            }
            player.grounded = false;
            player.state = 'air';
            player.jumpCharge = 0;
            player.airFlip = input.sprint ? 1.0 : 0.0;
            emit('jump', { charged: chargeBonus > 3 });
          } else if (!input.jumpHeld) {
            player.jumpCharge = 0;
          }
        } else {
          // Air control & dive!
          player.diving = input.diveHeld && player.vel.y < 6;
          const grav = player.diving ? GRAVITY * 1.55 : GRAVITY;
          player.vel.y -= grav * dt;
          if (player.diving) {
            player.vel.y = Math.max(player.vel.y, -62);
          }

          const airAccel = 18;
          if (moveLen > 0.01) {
            player.vel.x += normMove.x * airAccel * dt;
            player.vel.z += normMove.z * airAccel * dt;
            const hSpd = Math.hypot(player.vel.x, player.vel.z);
            const maxAir = 38;
            if (hSpd > maxAir) {
              player.vel.x *= maxAir / hSpd;
              player.vel.z *= maxAir / hSpd;
            }
          }
        }

        player.pos = v3AddScaled(player.pos, player.vel, dt);
        resolveGroundAndWalls(dt, true, input);

        // Update orientation for ground / air
        if (player.state === 'ground' || player.state === 'air') {
          const hSpd = Math.hypot(player.vel.x, player.vel.z);
          if (hSpd > 0.6) {
            player.yaw = Math.atan2(player.vel.x, player.vel.z);
          }
          const flatFwd = { x: Math.sin(player.yaw), y: 0, z: Math.cos(player.yaw) };
          let targetOrient;
          if (player.diving) {
            const diveFwd = v3Norm(player.vel, flatFwd);
            targetOrient = qFromBasis(diveFwd, { x: 0, y: 1, z: 0 });
          } else {
            const lean = player.grounded ? clamp(hSpd / 45, 0, 0.25) : 0;
            const tiltedFwd = v3Norm({ x: flatFwd.x, y: -lean, z: flatFwd.z });
            targetOrient = qFromBasis(tiltedFwd, { x: 0, y: 1, z: 0 });
            if (player.airFlip > 0.05) {
              const flipQ = qFromAxisAngle({ x: 1, y: 0, z: 0 }, (1 - player.airFlip) * Math.PI * 2);
              targetOrient = qMul(targetOrient, flipQ);
            }
          }
          player.orient = qSlerp(player.orient, targetOrient, clamp(dt * 14, 0, 1));
        }
      }

      // Collect nearby Spider Tokens
      for (let i = 0; i < world.tokens.length; i++) {
        const tok = world.tokens[i];
        if (tok.collected) continue;
        if (v3Dist(player.pos, tok.pos) < 2.6) {
          tok.collected = true;
          player.tokensCollected++;
          player.heroScore += 250;
          emit('token', { token: tok });
        }
      }

      player.altitude = Math.max(0, player.pos.y - STAND_HALF_H);
      player.maxHeightReached = Math.max(player.maxHeightReached, player.altitude);
      player.speedKmh = Math.round(v3Len(player.vel) * 3.6);
    }

    return {
      player,
      update,
      attachToWall,
      detachFromWall,
      startSwing,
      releaseSwing,
      startZip,
    };
  }

  // =========================================================================
  // Articulated 3D Spider-Man Character Renderer
  // =========================================================================
  function drawPlayer(player, renderer, dynamicDraws, cameraPos) {
    const RED = [0.88, 0.11, 0.14];
    const DARK_RED = [0.72, 0.08, 0.12];
    const BLUE = [0.09, 0.22, 0.62];
    const BLACK = [0.10, 0.10, 0.12];
    const WHITE = [0.98, 0.99, 1.0];
    const WEB_COL = [0.95, 0.97, 1.0];

    const rootPos = player.pos;
    const rootQ = player.orient;

    function pushPart(mesh, localPos, localEuler, scale, tint, texture = 'suit', unlit = false) {
      const worldPos = v3Add(rootPos, qRotateVec(rootQ, localPos));
      let lq = qIdentity();
      if (localEuler[1]) lq = qMul(lq, qFromAxisAngle({ x: 0, y: 1, z: 0 }, localEuler[1]));
      if (localEuler[0]) lq = qMul(lq, qFromAxisAngle({ x: 1, y: 0, z: 0 }, localEuler[0]));
      if (localEuler[2]) lq = qMul(lq, qFromAxisAngle({ x: 0, y: 0, z: 1 }, localEuler[2]));
      const worldQ = qMul(rootQ, lq);
      const mat = m4Compose(worldPos, worldQ, { x: scale[0], y: scale[1], z: scale[2] });
      dynamicDraws.push({
        mesh,
        matrix: mat,
        tint,
        texture,
        specStrength: unlit ? 0 : 0.42,
        unlit,
      });
      return worldPos;
    }

    // Compute procedural limb poses for current state!
    const hSpd = Math.hypot(player.vel.x, player.vel.z);
    const t = player.animTime;

    let torsoPitch = 0;
    let lArm = [-0.1, 0, 0.18], lFore = [0.25, 0, 0];
    let rArm = [-0.1, 0, -0.18], rFore = [0.25, 0, 0];
    let lThigh = [0, 0, 0.06], lShin = [0, 0, 0];
    let rThigh = [0, 0, -0.06], rShin = [0, 0, 0];
    let bobY = 0;

    if (player.state === 'climb') {
      // Iconic 4-limb spider crawl along building facade!
      // Local +Z faces into the wall; negative X-rot swings limbs forward (+Z) onto the wall!
      const ph = player.climbPhase;
      const moveAmt = clamp(v3Len(player.vel) / 10, 0, 1);
      const s = Math.sin(ph) * moveAmt;
      const c = Math.cos(ph) * moveAmt;

      torsoPitch = 0.08;
      // Arms spread wide & reach forward/up onto wall (+Z / +Y)
      lArm = [-2.05 - s * 0.55, 0, 0.72];
      lFore = [0.75 - c * 0.30, 0, 0];
      rArm = [-2.05 + s * 0.55, 0, -0.72];
      rFore = [0.75 + c * 0.30, 0, 0];

      // Knees splayed out & bent onto wall (+Z), shins gripping down
      lThigh = [-1.05 + s * 0.55, 0, 0.55];
      lShin = [-1.35 + c * 0.25, 0, 0];
      rThigh = [-1.05 - s * 0.55, 0, -0.55];
      rShin = [-1.35 - c * 0.25, 0, 0];
    } else if (player.state === 'swing') {
      const sh = player.swingHand;
      // One arm straight up holding web line, opposite arm swept out
      if (sh > 0) {
        rArm = [-2.65, 0, -0.15];
        rFore = [0.1, 0, 0];
        lArm = [0.45, 0, 0.85];
        lFore = [0.6, 0, 0];
      } else {
        lArm = [-2.65, 0, 0.15];
        lFore = [0.1, 0, 0];
        rArm = [0.45, 0, -0.85];
        rFore = [0.6, 0, 0];
      }
      const kick = Math.sin(player.swingTimer * 3.5) * 0.25;
      lThigh = [-0.65 + kick, 0, 0.15];
      lShin = [-1.05, 0, 0];
      rThigh = [-0.85 + kick, 0, -0.15];
      rShin = [-1.25, 0, 0];
    } else if (player.state === 'zip') {
      lArm = [-2.3, 0, 0.25];
      rArm = [-2.3, 0, -0.25];
      lThigh = [-0.45, 0, 0.1];
      lShin = [-0.75, 0, 0];
      rThigh = [-0.25, 0, -0.1];
      rShin = [-0.45, 0, 0];
    } else if (!player.grounded) {
      if (player.diving) {
        lArm = [0.55, 0, 0.95];
        rArm = [0.55, 0, -0.95];
        lThigh = [0.25, 0, 0.18];
        rThigh = [0.25, 0, -0.18];
      } else {
        // Athletic mid-air crouch
        lArm = [-0.7, 0, 0.55];
        lFore = [0.85, 0, 0];
        rArm = [0.45, 0, -0.55];
        rFore = [0.7, 0, 0];
        lThigh = [-0.85, 0, 0.14];
        lShin = [-1.15, 0, 0];
        rThigh = [-0.35, 0, -0.14];
        rShin = [-0.65, 0, 0];
      }
    } else if (hSpd > 1.2) {
      // Running cycle
      const runFreq = hSpd > 13 ? 13.5 : 9.0;
      const amp = clamp(hSpd / 16, 0.45, 1.05);
      const ph = t * runFreq;
      const s = Math.sin(ph);
      bobY = Math.abs(Math.cos(ph)) * 0.08 * amp;
      torsoPitch = 0.16 * amp;
      lArm = [s * 0.95 * amp, 0, 0.22];
      lFore = [0.75 + Math.max(0, -s) * 0.5, 0, 0];
      rArm = [-s * 0.95 * amp, 0, -0.22];
      rFore = [0.75 + Math.max(0, s) * 0.5, 0, 0];
      lThigh = [-s * 0.85 * amp, 0, 0.06];
      lShin = [-Math.max(0, s) * 1.15 * amp, 0, 0];
      rThigh = [s * 0.85 * amp, 0, -0.06];
      rShin = [-Math.max(0, -s) * 1.15 * amp, 0, 0];
    } else {
      // Idle heroic crouch-ready stance
      bobY = Math.sin(t * 2.4) * 0.025;
      torsoPitch = 0.08 + player.jumpCharge * 0.35;
      const squat = player.jumpCharge * 0.55;
      lArm = [-0.25, 0, 0.24];
      lFore = [0.55, 0, 0];
      rArm = [-0.25, 0, -0.24];
      rFore = [0.55, 0, 0];
      lThigh = [-0.25 - squat, 0, 0.12];
      lShin = [-(0.4 + squat * 1.6), 0, 0];
      rThigh = [-0.25 - squat, 0, -0.12];
      rShin = [-(0.4 + squat * 1.6), 0, 0];
    }

    // Pelvis & Torso
    pushPart(renderer.unitBox, { x: 0, y: -0.02 + bobY, z: 0 }, [torsoPitch, 0, 0], [0.34, 0.20, 0.22], BLUE);
    pushPart(renderer.unitBox, { x: 0, y: 0.26 + bobY, z: torsoPitch * 0.12 }, [torsoPitch, 0, 0], [0.42, 0.42, 0.25], RED);
    // Blue torso side accents & back/chest spider emblem
    pushPart(renderer.unitBox, { x: 0, y: 0.27 + bobY, z: 0.132 + torsoPitch * 0.12 }, [torsoPitch, 0, 0], [0.13, 0.18, 0.03], BLACK, 'plain');
    pushPart(renderer.unitBox, { x: 0, y: 0.27 + bobY, z: -0.132 + torsoPitch * 0.12 }, [torsoPitch, 0, 0], [0.16, 0.19, 0.03], BLACK, 'plain');

    // Head + Expressive White Spider-Man Eyes
    const headZ = torsoPitch * 0.22;
    pushPart(renderer.unitSphere, { x: 0, y: 0.62 + bobY, z: headZ }, [torsoPitch * 0.5, 0, 0], [0.27, 0.31, 0.28], RED);
    // Eye rims + white lenses
    pushPart(renderer.unitBox, { x: 0.065, y: 0.64 + bobY, z: headZ + 0.125 }, [0, -0.22, 0.22], [0.085, 0.062, 0.035], BLACK, 'plain');
    pushPart(renderer.unitBox, { x: -0.065, y: 0.64 + bobY, z: headZ + 0.125 }, [0, 0.22, -0.22], [0.085, 0.062, 0.035], BLACK, 'plain');
    pushPart(renderer.unitBox, { x: 0.064, y: 0.64 + bobY, z: headZ + 0.134 }, [0, -0.22, 0.22], [0.062, 0.042, 0.03], WHITE, 'plain', true);
    pushPart(renderer.unitBox, { x: -0.064, y: 0.64 + bobY, z: headZ + 0.134 }, [0, 0.22, -0.22], [0.062, 0.042, 0.03], WHITE, 'plain', true);

    // Helper to draw articulated 2-segment limbs (shoulder->elbow->hand, hip->knee->boot)
    function drawLimb(shoulderOff, upperRot, lowerRot, upperLen, lowerLen, upperThick, lowerThick, upperCol, lowerCol) {
      let uQ = qIdentity();
      uQ = qMul(uQ, qFromAxisAngle({ x: 0, y: 0, z: 1 }, upperRot[2]));
      uQ = qMul(uQ, qFromAxisAngle({ x: 1, y: 0, z: 0 }, upperRot[0]));

      const uMidLocal = v3Add(shoulderOff, qRotateVec(uQ, { x: 0, y: -upperLen * 0.5, z: 0 }));
      const elbowLocal = v3Add(shoulderOff, qRotateVec(uQ, { x: 0, y: -upperLen, z: 0 }));

      // Push upper limb aligned with uQ
      const wPosU = v3Add(rootPos, qRotateVec(rootQ, uMidLocal));
      const wQU = qMul(rootQ, uQ);
      dynamicDraws.push({
        mesh: renderer.unitCyl,
        matrix: m4Compose(wPosU, wQU, { x: upperThick, y: upperLen, z: upperThick }),
        tint: upperCol,
        texture: 'suit',
        specStrength: 0.35,
      });

      let lQ = qMul(uQ, qFromAxisAngle({ x: 1, y: 0, z: 0 }, -lowerRot[0]));
      const lMidLocal = v3Add(elbowLocal, qRotateVec(lQ, { x: 0, y: -lowerLen * 0.5, z: 0 }));
      const tipLocal = v3Add(elbowLocal, qRotateVec(lQ, { x: 0, y: -lowerLen, z: 0 }));

      const wPosL = v3Add(rootPos, qRotateVec(rootQ, lMidLocal));
      const wQL = qMul(rootQ, lQ);
      dynamicDraws.push({
        mesh: renderer.unitCyl,
        matrix: m4Compose(wPosL, wQL, { x: lowerThick, y: lowerLen, z: lowerThick }),
        tint: lowerCol,
        texture: 'suit',
        specStrength: 0.35,
      });

      return v3Add(rootPos, qRotateVec(rootQ, tipLocal));
    }

    const rHandPos = drawLimb({ x: -0.25, y: 0.41 + bobY, z: 0 }, rArm, rFore, 0.31, 0.30, 0.12, 0.10, BLUE, RED);
    const lHandPos = drawLimb({ x: 0.25, y: 0.41 + bobY, z: 0 }, lArm, lFore, 0.31, 0.30, 0.12, 0.10, BLUE, RED);
    drawLimb({ x: -0.11, y: -0.08 + bobY, z: 0 }, rThigh, rShin, 0.42, 0.44, 0.15, 0.12, BLUE, DARK_RED);
    drawLimb({ x: 0.11, y: -0.08 + bobY, z: 0 }, lThigh, lShin, 0.42, 0.44, 0.15, 0.12, BLUE, DARK_RED);

    // Helper to draw a taut glowing 3D web line between two world positions
    function drawWebLine(a, b, thickness = 0.045) {
      const diff = v3Sub(b, a);
      const len = v3Len(diff);
      if (len < 0.1) return;
      const dir = v3Scale(diff, 1 / len);
      const mid = v3Lerp(a, b, 0.5);
      // Cylinder axis is Y, so orient Y along dir
      const ref = Math.abs(dir.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const fwd = v3Norm(v3Cross(dir, ref));
      const q = qFromBasis(fwd, dir);
      dynamicDraws.push({
        mesh: renderer.unitCyl,
        matrix: m4Compose(mid, q, { x: thickness, y: len, z: thickness }),
        tint: WEB_COL,
        texture: 'plain',
        unlit: true,
        noShadow: true,
      });
    }

    // Active swing web line
    if (player.state === 'swing' && player.swingAnchor) {
      const hand = player.swingHand > 0 ? rHandPos : lHandPos;
      drawWebLine(hand, player.swingAnchor, 0.055);
      // Web anchor node sphere
      dynamicDraws.push({
        mesh: renderer.unitSphere,
        matrix: m4Compose(player.swingAnchor, qIdentity(), { x: 0.28, y: 0.28, z: 0.28 }),
        tint: WEB_COL,
        texture: 'plain',
        unlit: true,
        noShadow: true,
      });
    }

    // Active dual web-zip lines
    if (player.state === 'zip' && player.zipWebPoint) {
      drawWebLine(rHandPos, player.zipWebPoint, 0.045);
      drawWebLine(lHandPos, player.zipWebPoint, 0.045);
    }

    // Fired web-shots
    for (let i = 0; i < player.webShots.length; i++) {
      const ws = player.webShots[i];
      const q = qFromBasis(v3Norm(ws.vel), { x: 0, y: 1, z: 0 });
      dynamicDraws.push({
        mesh: renderer.unitSphere,
        matrix: m4Compose(ws.pos, q, { x: 0.24, y: 0.24, z: 0.72 }),
        tint: WEB_COL,
        texture: 'plain',
        unlit: true,
        noShadow: true,
      });
    }
  }

  global.SpiderPlayer = {
    createPlayer,
    drawPlayer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
