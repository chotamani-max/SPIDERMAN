(function (global) {
  'use strict';

  const {
    v3, v3Add, v3Sub, v3Scale, v3AddScaled, v3Cross, v3Norm, v3Dist, v3Len,
    clamp, lerp, damp, projectToScreen
  } = global.SpiderMath;

  function boot() {
    const glCanvas = document.getElementById('glCanvas');
    const hudCanvas = document.getElementById('hudCanvas');
    const hudCtx = hudCanvas.getContext('2d');

    const renderer = global.SpiderGL.createRenderer(glCanvas);
    const world = global.SpiderWorld.createWorld(42069);
    const staticBatches = world.buildRenderBatches(renderer);
    const playerCtrl = global.SpiderPlayer.createPlayer(world);
    const player = playerCtrl.player;
    const npcMgr = global.SpiderNPC.createNPCManager(world);
    const audio = global.SpiderAudio.createAudio();

    // DOM elements
    const startOverlay = document.getElementById('startOverlay');
    const playBtn = document.getElementById('playBtn');
    const statePill = document.getElementById('statePill');
    const scoreVal = document.getElementById('scoreVal');
    const tokenVal = document.getElementById('tokenVal');
    const altVal = document.getElementById('altVal');
    const speedVal = document.getElementById('speedVal');
    const missionBox = document.getElementById('missionBox');
    const missionTitle = document.getElementById('missionTitle');
    const missionDesc = document.getElementById('missionDesc');
    const missionTimer = document.getElementById('missionTimer');
    const interactPrompt = document.getElementById('interactPrompt');
    const toastBox = document.getElementById('toastBox');
    const dialogBox = document.getElementById('dialogBox');
    const dialogSpeaker = document.getElementById('dialogSpeaker');
    const dialogText = document.getElementById('dialogText');
    const controlsPanel = document.getElementById('controlsPanel');
    const timeBtn = document.getElementById('timeBtn');
    const muteBtn = document.getElementById('muteBtn');
    const helpBtn = document.getElementById('helpBtn');

    const TIME_MODES = ['day', 'sunset', 'night'];
    const TIME_LABELS = { day: '☀ Day (T)', sunset: '🌇 Sunset (T)', night: '🌙 Night (T)' };
    let timeModeIdx = 0;

    let toastTimer = 0;
    let dialogTimer = 0;
    let paused = true;
    let pointerLocked = false;
    let draggingLook = false;

    function showToast(msg) {
      toastBox.textContent = msg;
      toastBox.classList.remove('hidden');
      toastTimer = 3.2;
    }

    function showDialog(speaker, text) {
      dialogSpeaker.textContent = speaker;
      dialogText.textContent = text;
      dialogBox.classList.remove('hidden');
      dialogTimer = 5.0;
    }

    function cycleTimeOfDay() {
      timeModeIdx = (timeModeIdx + 1) % TIME_MODES.length;
      const mode = TIME_MODES[timeModeIdx];
      timeBtn.textContent = TIME_LABELS[mode];
      showToast(`Time of Day: ${mode.toUpperCase()}`);
    }

    function toggleMute() {
      const m = audio.toggleMute();
      muteBtn.textContent = m ? '🔇 Muted (M)' : '🔊 Sound (M)';
    }

    function toggleHelp() {
      controlsPanel.classList.toggle('hidden');
    }

    timeBtn.addEventListener('click', cycleTimeOfDay);
    muteBtn.addEventListener('click', toggleMute);
    helpBtn.addEventListener('click', toggleHelp);

    // Input State
    const keys = new Set();
    const justPressed = new Set();
    const justReleased = new Set();
    let mouseLeftHeld = false;
    let mouseLeftPressed = false;
    let mouseRightPressed = false;

    // Camera state
    const camera = {
      yaw: Math.PI, // Facing North (-Z) toward Central Park & Hero Tower
      pitch: 0.18,
      dist: 5.8,
      fovDeg: 62,
      fovRad: (62 * Math.PI) / 180,
      pos: v3(0, 4, 40),
      target: v3(0, 2, 34),
      forward: v3(0, 0, -1),
      right: v3(1, 0, 0),
      up: v3(0, 1, 0),
    };

    function startGame() {
      audio.unlock();
      paused = false;
      startOverlay.classList.add('hidden');
      if (glCanvas.requestPointerLock) {
        try {
          glCanvas.requestPointerLock();
        } catch (_) {}
      }
    }

    playBtn.addEventListener('click', startGame);
    glCanvas.addEventListener('click', () => {
      if (paused) return;
      audio.unlock();
      if (document.pointerLockElement !== glCanvas && glCanvas.requestPointerLock) {
        try { glCanvas.requestPointerLock(); } catch (_) {}
      }
    });

    document.addEventListener('pointerlockchange', () => {
      pointerLocked = document.pointerLockElement === glCanvas;
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (!keys.has(code)) justPressed.add(code);
      keys.add(code);

      if (code === 'KeyT') cycleTimeOfDay();
      if (code === 'KeyM') toggleMute();
      if (code === 'KeyH') toggleHelp();
      if (code === 'KeyP') {
        paused = !paused;
        startOverlay.classList.toggle('hidden', !paused);
        if (paused && document.exitPointerLock) {
          try { document.exitPointerLock(); } catch (_) {}
        }
      }
      if (code === 'Escape' && !pointerLocked) {
        paused = !paused;
        startOverlay.classList.toggle('hidden', !paused);
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      keys.delete(e.code);
      justReleased.add(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (paused) return;
      if (e.target !== glCanvas) return;
      if (e.button === 0) {
        mouseLeftHeld = true;
        mouseLeftPressed = true;
        if (!pointerLocked) draggingLook = true;
      } else if (e.button === 2) {
        mouseRightPressed = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        mouseLeftHeld = false;
        draggingLook = false;
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (paused) return;
      if (!pointerLocked && !draggingLook) return;
      const sens = 0.0024;
      camera.yaw -= e.movementX * sens;
      camera.pitch = clamp(camera.pitch + e.movementY * sens, -1.18, 1.25);
    });

    window.addEventListener('wheel', (e) => {
      camera.dist = clamp(camera.dist + e.deltaY * 0.004, 3.6, 12.0);
    }, { passive: true });

    function updateCamera(dt) {
      // Arrow-key look support
      const keyLookSpd = 2.0 * dt;
      if (keys.has('ArrowLeft')) camera.yaw += keyLookSpd;
      if (keys.has('ArrowRight')) camera.yaw -= keyLookSpd;
      if (keys.has('ArrowUp')) camera.pitch = clamp(camera.pitch - keyLookSpd * 0.75, -1.18, 1.25);
      if (keys.has('ArrowDown')) camera.pitch = clamp(camera.pitch + keyLookSpd * 0.75, -1.18, 1.25);

      const speedFactor = clamp(player.speedKmh / 140, 0, 1);
      const targetFov = 62 + speedFactor * 16;
      camera.fovDeg = damp(camera.fovDeg, targetFov, 7, dt);
      camera.fovRad = (camera.fovDeg * Math.PI) / 180;

      const cp = Math.cos(camera.pitch);
      const sp = Math.sin(camera.pitch);
      const sy = Math.sin(camera.yaw);
      const cy = Math.cos(camera.yaw);

      // Forward direction from camera into world
      const camFwd = v3Norm({ x: -sy * cp, y: -sp, z: -cy * cp });
      const camRight = v3Norm(v3Cross(camFwd, { x: 0, y: 1, z: 0 }), { x: 1, y: 0, z: 0 });
      const camUp = v3Norm(v3Cross(camRight, camFwd));

      camera.forward = camFwd;
      camera.right = camRight;
      camera.up = camUp;

      // Focus slightly above center & pushed slightly off climbing wall so Spider-Man is clearly visible
      let focusOffset = v3(0, 0.75, 0);
      if (player.state === 'climb') {
        focusOffset = v3Add(focusOffset, v3Scale(player.wallNormal, 0.55));
      }
      const focus = v3Add(player.pos, focusOffset);
      camera.target = focus;

      const desiredDist = camera.dist + (player.state === 'swing' ? 1.8 : 0) + speedFactor * 1.4;
      const backDir = v3Scale(camFwd, -1);

      // Raycast from focus backward to prevent clipping inside buildings!
      let finalDist = desiredDist;
      const hit = world.raycast(focus, backDir, desiredDist, (c) => c.kind !== 'sidewalk' && c.kind !== 'tree');
      if (hit) {
        finalDist = Math.max(1.3, hit.t - 0.55);
      }

      const idealPos = v3AddScaled(focus, backDir, finalDist);
      idealPos.y = Math.max(0.65, idealPos.y);
      camera.pos = idealPos;
    }

    function drawMinimap(ctx, w, h) {
      const radius = 84;
      const cx = radius + 18;
      const cy = h - radius - 18;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 15, 28, 0.82)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.stroke();
      ctx.clip();

      const scale = 0.44; // pixels per meter -> ~190m radius visible
      // Rotate map so camera forward is UP
      ctx.translate(cx, cy);
      ctx.rotate(-camera.yaw);

      function toMap(wx, wz) {
        return [(wx - player.pos.x) * scale, (wz - player.pos.z) * scale];
      }

      // Draw city blocks & Central Park
      for (let i = 0; i < world.sidewalkBlocks.length; i++) {
        const blk = world.sidewalkBlocks[i];
        const [mx, mz] = toMap(blk.cx, blk.cz);
        const hs = blk.half * scale;
        if (Math.abs(mx) > radius + hs || Math.abs(mz) > radius + hs) continue;
        ctx.fillStyle = blk.isPark ? 'rgba(56, 148, 72, 0.68)' : 'rgba(55, 68, 92, 0.65)';
        ctx.fillRect(mx - hs, mz - hs, hs * 2, hs * 2);
      }

      // Buildings
      for (let i = 0; i < world.buildings.length; i++) {
        const b = world.buildings[i];
        const [mx, mz] = toMap(b.x, b.z);
        const hw = (b.w * 0.5) * scale;
        const hd = (b.d * 0.5) * scale;
        if (Math.abs(mx) > radius + hw || Math.abs(mz) > radius + hd) continue;
        ctx.fillStyle = b.isLandmark ? 'rgba(72, 219, 251, 0.85)' : 'rgba(130, 148, 178, 0.72)';
        ctx.fillRect(mx - hw, mz - hd, hw * 2, hd * 2);
      }

      // Tokens (gold dots)
      for (let i = 0; i < world.tokens.length; i++) {
        const t = world.tokens[i];
        if (t.collected) continue;
        const [mx, mz] = toMap(t.pos.x, t.pos.z);
        if (mx * mx + mz * mz > radius * radius) continue;
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(mx, mz, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Quest NPCs (cyan diamonds)
      for (let i = 0; i < npcMgr.questNPCs.length; i++) {
        const q = npcMgr.questNPCs[i];
        const [mx, mz] = toMap(q.pos.x, q.pos.z);
        const d = Math.hypot(mx, mz);
        const clampR = Math.min(d, radius - 7);
        const px = d > 0.1 ? (mx / d) * clampR : 0;
        const pz = d > 0.1 ? (mz / d) * clampR : 0;
        ctx.fillStyle = '#48dbfb';
        ctx.beginPath();
        ctx.arc(px, pz, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Street Thugs (red dots)
      for (let i = 0; i < npcMgr.thugs.length; i++) {
        const th = npcMgr.thugs[i];
        if (th.webbed) continue;
        const [mx, mz] = toMap(th.pos.x, th.pos.z);
        const d = Math.hypot(mx, mz);
        const clampR = Math.min(d, radius - 7);
        const px = d > 0.1 ? (mx / d) * clampR : 0;
        const pz = d > 0.1 ? (mz / d) * clampR : 0;
        ctx.fillStyle = '#ff4757';
        ctx.beginPath();
        ctx.arc(px, pz, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Active Mission Checkpoint (bright green pulsing dot)
      const mission = npcMgr.getActiveMission();
      if (mission && mission.checkpoints[mission.index]) {
        const cp = mission.checkpoints[mission.index];
        const [mx, mz] = toMap(cp.pos.x, cp.pos.z);
        const d = Math.hypot(mx, mz);
        const clampR = Math.min(d, radius - 8);
        const px = d > 0.1 ? (mx / d) * clampR : 0;
        const pz = d > 0.1 ? (mz / d) * clampR : 0;
        ctx.fillStyle = '#55efc4';
        ctx.beginPath();
        ctx.arc(px, pz, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Player triangle at center (rotated to player yaw vs camera yaw)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-(player.yaw - camera.yaw) + Math.PI);
      ctx.fillStyle = '#ff384c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Compass N indicator
      ctx.save();
      ctx.font = '700 11px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.textAlign = 'center';
      const nx = cx + Math.sin(camera.yaw) * (radius - 10);
      const ny = cy - Math.cos(camera.yaw) * (radius - 10) + 4;
      ctx.fillText('N', nx, ny);
      ctx.restore();
    }

    function drawHudOverlay(viewProjMat, width, height) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (hudCanvas.width !== width || hudCanvas.height !== height) {
        hudCanvas.width = width;
        hudCanvas.height = height;
      }
      hudCtx.clearRect(0, 0, width, height);
      hudCtx.save();
      hudCtx.scale(dpr, dpr);
      const cssW = width / dpr;
      const cssH = height / dpr;

      // 1. Center Crosshair & Web-Zip Target Reticle!
      const cx = cssW * 0.5;
      const cy = cssH * 0.5;
      hudCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      hudCtx.lineWidth = 1.5;
      hudCtx.beginPath();
      hudCtx.arc(cx, cy, 4, 0, Math.PI * 2);
      hudCtx.stroke();

      const zipTarget = world.findZipTarget(camera.pos, camera.forward, player.pos);
      if (zipTarget && !paused) {
        const sp = projectToScreen(zipTarget.webPoint, viewProjMat, cssW, cssH);
        if (sp.visible) {
          const isRoof = zipTarget.mode === 'rooftop';
          const col = isRoof ? '#55efc4' : '#48dbfb';
          hudCtx.save();
          hudCtx.translate(sp.x, sp.y);
          hudCtx.strokeStyle = col;
          hudCtx.lineWidth = 2.2;
          hudCtx.beginPath();
          hudCtx.moveTo(0, -14);
          hudCtx.lineTo(14, 0);
          hudCtx.lineTo(0, 14);
          hudCtx.lineTo(-14, 0);
          hudCtx.closePath();
          hudCtx.stroke();
          hudCtx.font = '700 10px sans-serif';
          hudCtx.fillStyle = col;
          hudCtx.textAlign = 'center';
          const distM = Math.round(v3Dist(player.pos, zipTarget.webPoint));
          hudCtx.fillText(`ZIP ${isRoof ? 'ROOF' : 'WALL'} ${distM}m`, 0, -20);
          hudCtx.restore();
        }
      }

      // 2. Speed lines at high airspeed
      if (player.speedKmh > 95) {
        const alpha = clamp((player.speedKmh - 95) / 140, 0, 0.35);
        hudCtx.strokeStyle = `rgba(220, 240, 255, ${alpha})`;
        hudCtx.lineWidth = 1.5;
        for (let i = 0; i < 18; i++) {
          const ang = (i / 18) * Math.PI * 2 + performance.now() * 0.002;
          const r1 = Math.min(cssW, cssH) * 0.38;
          const r2 = Math.min(cssW, cssH) * 0.65;
          hudCtx.beginPath();
          hudCtx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
          hudCtx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
          hudCtx.stroke();
        }
      }

      // 3. Citizen Speech Bubbles & Quest NPC Labels
      hudCtx.font = '600 12px sans-serif';
      hudCtx.textAlign = 'center';
      for (let i = 0; i < npcMgr.pedestrians.length; i++) {
        const p = npcMgr.pedestrians[i];
        if (p.reactTimer <= 0 || !p.quote) continue;
        if (v3Dist(p.pos, player.pos) > 32) continue;
        const sp = projectToScreen({ x: p.pos.x, y: p.pos.y + 1.65, z: p.pos.z }, viewProjMat, cssW, cssH);
        if (!sp.visible) continue;
        const tw = hudCtx.measureText(p.quote).width + 16;
        hudCtx.fillStyle = 'rgba(12, 18, 32, 0.85)';
        hudCtx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        hudCtx.beginPath();
        if (hudCtx.roundRect) {
          hudCtx.roundRect(sp.x - tw * 0.5, sp.y - 24, tw, 22, 11);
        } else {
          hudCtx.rect(sp.x - tw * 0.5, sp.y - 24, tw, 22);
        }
        hudCtx.fill();
        hudCtx.stroke();
        hudCtx.fillStyle = '#fff';
        hudCtx.fillText(p.quote, sp.x, sp.y - 9);
      }

      for (let i = 0; i < npcMgr.questNPCs.length; i++) {
        const qn = npcMgr.questNPCs[i];
        const d = v3Dist(qn.pos, player.pos);
        if (d > 75) continue;
        const sp = projectToScreen({ x: qn.pos.x, y: qn.pos.y + 2.35, z: qn.pos.z }, viewProjMat, cssW, cssH);
        if (!sp.visible) continue;
        hudCtx.fillStyle = '#48dbfb';
        hudCtx.fillText(`${qn.name} (${Math.round(d)}m)`, sp.x, sp.y);
      }

      // 4. Active Mission Screen Marker
      const mission = npcMgr.getActiveMission();
      if (mission && mission.checkpoints[mission.index]) {
        const cp = mission.checkpoints[mission.index];
        const d = Math.round(v3Dist(player.pos, cp.pos));
        const sp = projectToScreen({ x: cp.pos.x, y: cp.pos.y + 2.2, z: cp.pos.z }, viewProjMat, cssW, cssH);
        if (sp.visible) {
          hudCtx.fillStyle = '#55efc4';
          hudCtx.font = '800 13px sans-serif';
          hudCtx.fillText(`★ ${cp.label} (${d}m)`, sp.x, sp.y - 8);
        }
      }

      // 5. Minimap
      drawMinimap(hudCtx, cssW, cssH);

      hudCtx.restore();
    }

    let lastTime = performance.now();
    let simTime = 0;

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0) toastBox.classList.add('hidden');
      }
      if (dialogTimer > 0) {
        dialogTimer -= dt;
        if (dialogTimer <= 0) dialogBox.classList.add('hidden');
      }

      if (!paused) {
        simTime += dt;
        const input = {
          forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
          right: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
          sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
          jumpHeld: keys.has('Space'),
          jumpPressed: justPressed.has('Space'),
          jumpReleased: justReleased.has('Space'),
          swingHeld: mouseLeftHeld || keys.has('KeyQ'),
          swingPressed: mouseLeftPressed || justPressed.has('KeyQ'),
          zipPressed: mouseRightPressed || justPressed.has('KeyF'),
          interactPressed: justPressed.has('KeyE'),
          webShotPressed: justPressed.has('KeyV'),
          diveHeld: keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight'),
          divePressed: justPressed.has('KeyC') || justPressed.has('ControlLeft') || justPressed.has('ControlRight'),
          moveWorld: v3(0, 0, 0),
        };

        playerCtrl.update(dt, input, camera);
        npcMgr.update(dt, player, input);
        updateCamera(dt);

        // Process audio & UI events
        for (let i = 0; i < player.events.length; i++) {
          const ev = player.events[i];
          if (ev.type === 'thwip') audio.playThwip(ev.data.kind);
          else if (ev.type === 'jump') audio.playJump(ev.data.wallJump);
          else if (ev.type === 'land') audio.playLand(ev.data.intensity);
          else if (ev.type === 'wallAttach') audio.playWallAttach();
          else if (ev.type === 'token') {
            audio.playToken();
            showToast(`Spider Token! (${player.tokensCollected}/${world.tokens.length}) +250`);
          }
        }
        for (let i = 0; i < npcMgr.events.length; i++) {
          const ev = npcMgr.events[i];
          if (ev.type === 'toast') showToast(ev.data);
          else if (ev.type === 'dialog') showDialog(ev.data.npc.name, ev.data.npc.dialog);
          else if (ev.type === 'horn') audio.playHorn();
          else if (ev.type === 'thwip') audio.playThwip(ev.data.kind);
          else if (ev.type === 'token') audio.playToken();
          else if (ev.type === 'missionSuccess') audio.playMissionSuccess();
        }
        audio.updateWind(player.speedKmh, !player.grounded && player.state !== 'climb');
      } else {
        updateCamera(0.016);
      }

      justPressed.clear();
      justReleased.clear();
      mouseLeftPressed = false;
      mouseRightPressed = false;

      // Update DOM HUD
      const stateLabels = {
        ground: player.grounded ? 'GROUND' : 'AIRBORNE',
        air: player.diving ? 'FREEFALL DIVE' : 'AIRBORNE',
        climb: player.wallRunning ? 'WALL-RUNNING' : 'WALL-CRAWLING',
        swing: 'WEB-SWINGING',
        zip: 'WEB-ZIPPING',
      };
      statePill.textContent = stateLabels[player.state] || player.state.toUpperCase();
      statePill.className = 'state-pill ' + (player.state === 'climb' ? 'climb' : player.state === 'swing' ? 'swing' : '');
      scoreVal.textContent = player.heroScore.toLocaleString();
      tokenVal.textContent = `${player.tokensCollected} / ${world.tokens.length}`;
      altVal.textContent = `${Math.round(player.altitude)} m`;
      speedVal.textContent = `${player.speedKmh} km/h`;

      const mission = npcMgr.getActiveMission();
      if (mission) {
        missionBox.classList.remove('hidden');
        missionTitle.textContent = `${mission.title} (${mission.index}/${mission.checkpoints.length})`;
        missionDesc.textContent = mission.checkpoints[mission.index]?.label || mission.desc;
        missionTimer.textContent = `Time Left: ${Math.ceil(mission.timer)}s`;
      } else {
        missionBox.classList.add('hidden');
      }

      const prompt = !paused ? npcMgr.getPromptForPlayer(player) : '';
      if (prompt) {
        interactPrompt.textContent = prompt;
        interactPrompt.classList.remove('hidden');
      } else {
        interactPrompt.classList.add('hidden');
      }

      // Build Dynamic Draw List & Render 3D Scene
      const dynamicDraws = [];
      const timeOfDay = TIME_MODES[timeModeIdx];
      global.SpiderPlayer.drawPlayer(player, renderer, dynamicDraws, camera.pos);
      npcMgr.drawAll(renderer, dynamicDraws, player.pos, simTime, timeOfDay);

      const { viewProjMat, width, height } = renderer.renderFrame({
        staticBatches,
        dynamicDraws,
        camera,
        shadowCenter: player.pos,
        timeOfDay,
      });

      drawHudOverlay(viewProjMat, width, height);
    }

    requestAnimationFrame(frame);
  }

  window.addEventListener('DOMContentLoaded', boot);
})(typeof window !== 'undefined' ? window : globalThis);
