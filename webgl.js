(function (global) {
  'use strict';

  const {
    m4Identity, m4Mul, m4Perspective, m4Ortho, m4LookAt, m4Compose,
    v3, v3Add, v3Sub, v3Norm, v3Scale, v3Cross, v3Len, clamp, lerp
  } = global.SpiderMath;

  // =========================================================================
  // Procedural Texture Atlas / Material Textures
  // =========================================================================
  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeSeededRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function buildFacadeTexture(style) {
    const W = 512, H = 512;
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    const rng = makeSeededRng(style === 'glass' ? 101 : style === 'brick' ? 202 : style === 'tech' ? 303 : 404);

    // Default background (alpha encodes emissive/specular mask: 0 = matte wall, 0.5..1.0 = glass/lit window)
    ctx.clearRect(0, 0, W, H);
    const img = ctx.createImageData(W, H);
    const d = img.data;

    const cols = style === 'glass' ? 8 : style === 'tech' ? 6 : 6;
    const rows = style === 'glass' ? 12 : style === 'tech' ? 10 : 8;
    const cellW = W / cols;
    const cellH = H / rows;

    // Pre-roll per-window lit state
    const lit = [];
    const tint = [];
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const v = rng();
        lit.push(v < 0.42 ? (0.45 + rng() * 0.55) : 0.08);
        tint.push(rng());
      }
    }

    for (let y = 0; y < H; y++) {
      const rIdx = Math.min(rows - 1, Math.floor(y / cellH));
      const ly = (y % cellH) / cellH;
      for (let x = 0; x < W; x++) {
        const cIdx = Math.min(cols - 1, Math.floor(x / cellW));
        const lx = (x % cellW) / cellW;
        const idx = (y * W + x) * 4;
        const wIdx = rIdx * cols + cIdx;
        const n = (rng() - 0.5) * 14;

        let R = 128, G = 128, B = 128, A = 0;

        if (style === 'glass') {
          const isMullion = lx < 0.09 || lx > 0.91 || ly < 0.12 || ly > 0.88;
          const isFloorSlab = ly < 0.20;
          if (isFloorSlab) {
            R = 54 + n * 0.4; G = 64 + n * 0.4; B = 78 + n * 0.4; A = 12;
          } else if (isMullion) {
            R = 38; G = 46; B = 58; A = 30;
          } else {
            // Reflective glass pane with subtle interior gradient + window lit mask in alpha
            const grad = 0.85 + 0.25 * (1 - ly);
            const warm = tint[wIdx];
            R = (105 + warm * 25) * grad + n * 0.3;
            G = (145 + warm * 20) * grad + n * 0.3;
            B = (182 - warm * 15) * grad + n * 0.3;
            A = Math.round(clamp(lit[wIdx], 0.1, 1.0) * 255);
          }
        } else if (style === 'brick') {
          const inWin = lx > 0.22 && lx < 0.78 && ly > 0.18 && ly < 0.78;
          const isSill = lx > 0.18 && lx < 0.82 && ly >= 0.78 && ly < 0.87;
          const isCornice = rIdx === 0 && ly < 0.16;
          if (isCornice || isSill) {
            R = 175 + n * 0.5; G = 165 + n * 0.5; B = 152 + n * 0.5; A = 0;
          } else if (inWin) {
            const mullion = Math.abs(lx - 0.5) < 0.03 || Math.abs(ly - 0.48) < 0.03;
            if (mullion) {
              R = 50; G = 48; B = 46; A = 10;
            } else {
              R = 68; G = 86; B = 108;
              A = Math.round(clamp(lit[wIdx], 0.05, 1.0) * 245);
            }
          } else {
            // Subtle brick courses
            const brickRow = Math.floor(y / 8);
            const brickOff = (brickRow % 2) * 12;
            const mortar = (y % 8 === 0) || ((x + brickOff) % 24 === 0);
            if (mortar) {
              R = 150 + n * 0.4; G = 138 + n * 0.4; B = 126 + n * 0.4;
            } else {
              R = 186 + n; G = 148 + n * 0.8; B = 128 + n * 0.7;
            }
            A = 0;
          }
        } else if (style === 'tech') {
          const isBand = lx < 0.08 || lx > 0.92;
          const isStrip = ly < 0.14;
          if (isStrip) {
            R = 32; G = 38; B = 48; A = 20;
          } else if (isBand) {
            R = 30; G = 210; B = 240; A = 230;
          } else {
            R = 72 + n * 0.4; G = 84 + n * 0.4; B = 102 + n * 0.4;
            const inWin = lx > 0.16 && lx < 0.84 && ly > 0.24 && ly < 0.82;
            A = inWin ? Math.round(clamp(lit[wIdx], 0.12, 1.0) * 235) : 15;
          }
        } else {
          // Concrete / Modern limestone tower
          const inWin = lx > 0.17 && lx < 0.83 && ly > 0.20 && ly < 0.84;
          const isSeam = ly < 0.07 || lx < 0.04;
          if (isSeam) {
            R = 138; G = 138; B = 142; A = 0;
          } else if (inWin) {
            R = 82; G = 108; B = 134;
            A = Math.round(clamp(lit[wIdx], 0.08, 1.0) * 235);
          } else {
            R = 196 + n * 0.6; G = 192 + n * 0.6; B = 184 + n * 0.6; A = 0;
          }
        }

        d[idx] = clamp(Math.round(R), 0, 255);
        d[idx + 1] = clamp(Math.round(G), 0, 255);
        d[idx + 2] = clamp(Math.round(B), 0, 255);
        d[idx + 3] = clamp(Math.round(A), 0, 255);
      }
    }

    ctx.putImageData(img, 0, 0);
    return c;
  }

  function buildGroundTexture(kind) {
    const W = 256, H = 256;
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    const rng = makeSeededRng(kind === 'road' ? 505 : kind === 'grass' ? 606 : 707);

    if (kind === 'road') {
      ctx.fillStyle = '#32363e';
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 4500; i++) {
        const v = 42 + Math.floor(rng() * 24);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
        ctx.fillRect(rng() * W, rng() * H, 2, 2);
      }
      // Subtle lane stripe pattern in center
      ctx.fillStyle = '#d7b446';
      ctx.fillRect(W * 0.49, 0, W * 0.02, H);
    } else if (kind === 'sidewalk') {
      ctx.fillStyle = '#9aa0a6';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#7b8087';
      ctx.lineWidth = 2;
      const step = 64;
      for (let x = 0; x <= W; x += step) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 0; y <= H; y += step) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      for (let i = 0; i < 2000; i++) {
        const v = 135 + Math.floor(rng() * 35);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(rng() * W, rng() * H, 2, 2);
      }
    } else if (kind === 'grass') {
      ctx.fillStyle = '#3a6f35';
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 5000; i++) {
        const g = 88 + Math.floor(rng() * 48);
        ctx.fillStyle = `rgb(${Math.floor(g * 0.5)},${g},${Math.floor(g * 0.44)})`;
        ctx.fillRect(rng() * W, rng() * H, 2, 3);
      }
    } else {
      // Rooftop / concrete / water / neutral
      ctx.fillStyle = '#c8cdd4';
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 3000; i++) {
        const v = 180 + Math.floor(rng() * 35);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(rng() * W, rng() * H, 2, 2);
      }
    }

    // Set alpha = 0 so non-window surfaces don't emit at night
    const img = ctx.getImageData(0, 0, W, H);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 0;
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function buildSpiderSuitTexture() {
    const W = 256, H = 256;
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Subtle crisp web mesh overlay (black lines on white base so vertex color tints red/blue cleanly)
    ctx.strokeStyle = 'rgba(22, 22, 28, 0.42)';
    ctx.lineWidth = 2;
    const step = 32;
    for (let x = 0; x <= W; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(20, 20, 26, 0.25)';
    ctx.lineWidth = 1.5;
    for (let y = 16; y < H; y += step) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const sag = (x % step === 16) ? 5 : 0;
        if (x === 0) ctx.moveTo(x, y + sag);
        else ctx.lineTo(x, y + sag);
      }
      ctx.stroke();
    }

    const img = ctx.getImageData(0, 0, W, H);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 18;
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // =========================================================================
  // Geometry Mesh Builder (interleaved: pos3, norm3, uv2, color3 = 11 floats)
  // =========================================================================
  const STRIDE_FLOATS = 11;

  function createMeshBuilder() {
    const verts = [];
    const indices = [];

    function pushVert(x, y, z, nx, ny, nz, u, v, r, g, b) {
      const idx = verts.length / STRIDE_FLOATS;
      verts.push(x, y, z, nx, ny, nz, u, v, r, g, b);
      return idx;
    }

    function addQuad(p0, p1, p2, p3, n, uScale, vScale, col) {
      const i0 = pushVert(p0[0], p0[1], p0[2], n[0], n[1], n[2], 0, vScale, col[0], col[1], col[2]);
      const i1 = pushVert(p1[0], p1[1], p1[2], n[0], n[1], n[2], uScale, vScale, col[0], col[1], col[2]);
      const i2 = pushVert(p2[0], p2[1], p2[2], n[0], n[1], n[2], uScale, 0, col[0], col[1], col[2]);
      const i3 = pushVert(p3[0], p3[1], p3[2], n[0], n[1], n[2], 0, 0, col[0], col[1], col[2]);
      indices.push(i0, i1, i2, i0, i2, i3);
    }

    // Add an axis-aligned box centered at (cx, cy, cz) with size (sx, sy, sz)
    function addBox(cx, cy, cz, sx, sy, sz, col = [1, 1, 1], uvTile = 0, topCol = null) {
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const x0 = cx - hx, x1 = cx + hx;
      const y0 = cy - hy, y1 = cy + hy;
      const z0 = cz - hz, z1 = cz + hz;
      const tc = topCol || col;

      const uX = uvTile > 0 ? sx / uvTile : 1;
      const uZ = uvTile > 0 ? sz / uvTile : 1;
      const vY = uvTile > 0 ? sy / uvTile : 1;

      // +Z
      addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], uX, vY, col);
      // -Z
      addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], uX, vY, col);
      // +X
      addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], uZ, vY, col);
      // -X
      addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], uZ, vY, col);
      // +Y (top)
      addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], uX, uZ, tc);
      // -Y (bottom)
      addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], uX, uZ, col);
    }

    function addCylinder(cx, cy, cz, rBottom, rTop, height, segs = 12, col = [1, 1, 1]) {
      const hy = height * 0.5;
      const base = verts.length / STRIDE_FLOATS;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const ny = (rBottom - rTop) / height;
        const nLen = Math.hypot(ca, ny, sa);
        const nx = ca / nLen, nyn = ny / nLen, nz = sa / nLen;
        pushVert(cx + ca * rBottom, cy - hy, cz + sa * rBottom, nx, nyn, nz, i / segs, 1, col[0], col[1], col[2]);
        pushVert(cx + ca * rTop, cy + hy, cz + sa * rTop, nx, nyn, nz, i / segs, 0, col[0], col[1], col[2]);
      }
      for (let i = 0; i < segs; i++) {
        const b = base + i * 2;
        indices.push(b, b + 3, b + 2, b, b + 1, b + 3);
      }
      // Top & bottom caps
      const topCenter = pushVert(cx, cy + hy, cz, 0, 1, 0, 0.5, 0.5, col[0], col[1], col[2]);
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const a2 = ((i + 1) / segs) * Math.PI * 2;
        const v1 = pushVert(cx + Math.cos(a) * rTop, cy + hy, cz + Math.sin(a) * rTop, 0, 1, 0, 0, 0, col[0], col[1], col[2]);
        const v2 = pushVert(cx + Math.cos(a2) * rTop, cy + hy, cz + Math.sin(a2) * rTop, 0, 1, 0, 1, 1, col[0], col[1], col[2]);
        indices.push(topCenter, v2, v1);
      }
      const botCenter = pushVert(cx, cy - hy, cz, 0, -1, 0, 0.5, 0.5, col[0], col[1], col[2]);
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const a2 = ((i + 1) / segs) * Math.PI * 2;
        const v1 = pushVert(cx + Math.cos(a) * rBottom, cy - hy, cz + Math.sin(a) * rBottom, 0, -1, 0, 0, 0, col[0], col[1], col[2]);
        const v2 = pushVert(cx + Math.cos(a2) * rBottom, cy - hy, cz + Math.sin(a2) * rBottom, 0, -1, 0, 1, 1, col[0], col[1], col[2]);
        indices.push(botCenter, v1, v2);
      }
    }

    function addSphere(cx, cy, cz, rx, ry, rz, rings = 10, segs = 14, col = [1, 1, 1]) {
      const base = verts.length / STRIDE_FLOATS;
      for (let r = 0; r <= rings; r++) {
        const v = r / rings;
        const phi = v * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let s = 0; s <= segs; s++) {
          const u = s / segs;
          const theta = u * Math.PI * 2;
          const ct = Math.cos(theta), st = Math.sin(theta);
          const nx = sp * ct, ny = cp, nz = sp * st;
          pushVert(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz, u, v, col[0], col[1], col[2]);
        }
      }
      const row = segs + 1;
      for (let r = 0; r < rings; r++) {
        for (let s = 0; s < segs; s++) {
          const a = base + r * row + s;
          const b = a + row;
          indices.push(a, a + 1, b + 1, a, b + 1, b);
        }
      }
    }

    function build() {
      return {
        vertices: new Float32Array(verts),
        indices: indices.length > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
        isUint32: indices.length > 65535,
        indexCount: indices.length,
      };
    }

    return { addQuad, addBox, addCylinder, addSphere, build };
  }

  // =========================================================================
  // Shaders
  // =========================================================================
  const MAIN_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNorm;
  layout(location = 2) in vec2 aUv;
  layout(location = 3) in vec3 aColor;

  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat4 uLightViewProj;
  uniform vec3 uTint;

  out vec3 vWorldPos;
  out vec3 vWorldNorm;
  out vec2 vUv;
  out vec3 vColor;
  out vec4 vLightSpacePos;

  void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    vWorldNorm = normalize(mat3(uModel) * aNorm);
    vUv = aUv;
    vColor = aColor * uTint;
    vLightSpacePos = uLightViewProj * wp;
    gl_Position = uViewProj * wp;
  }`;

  const MAIN_FS = `#version 300 es
  precision highp float;

  in vec3 vWorldPos;
  in vec3 vWorldNorm;
  in vec2 vUv;
  in vec3 vColor;
  in vec4 vLightSpacePos;

  uniform sampler2D uTex;
  uniform sampler2D uShadowMap;
  uniform vec3 uCameraPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyAmbient;
  uniform vec3 uGroundAmbient;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uSpecStrength;
  uniform float uEmissiveScale;
  uniform float uUnlit;
  uniform float uNightFactor;

  out vec4 outColor;

  float calcShadow(vec4 lightPos, vec3 norm) {
    vec3 proj = lightPos.xyz / lightPos.w;
    proj = proj * 0.5 + 0.5;
    if (proj.x < 0.01 || proj.x > 0.99 || proj.y < 0.01 || proj.y > 0.99 || proj.z > 0.999) {
      return 1.0;
    }
    float ndotl = max(dot(norm, uSunDir), 0.0);
    float bias = max(0.0012 * (1.0 - ndotl), 0.00045);
    float texel = 1.0 / 2048.0;
    float shadow = 0.0;
    for (int x = -1; x <= 1; x += 2) {
      for (int y = -1; y <= 1; y += 2) {
        float pcfDepth = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel).r;
        shadow += (proj.z - bias > pcfDepth) ? 0.0 : 1.0;
      }
    }
    return shadow * 0.25;
  }

  void main() {
    vec4 tex = texture(uTex, vUv);
    vec3 albedo = tex.rgb * vColor;

    if (uUnlit > 0.5) {
      outColor = vec4(albedo, 1.0);
      return;
    }

    vec3 N = normalize(vWorldNorm);
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);

    float ndotl = max(dot(N, L), 0.0);
    float shadow = (ndotl > 0.0) ? calcShadow(vLightSpacePos, N) : 0.0;

    // Hemisphere ambient
    float hemi = N.y * 0.5 + 0.5;
    vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemi);

    // Specular (stronger on glass windows encoded in tex.a)
    float glassMask = clamp(tex.a * 1.4, 0.1, 1.0);
    float specPow = mix(24.0, 72.0, glassMask);
    float spec = pow(max(dot(N, H), 0.0), specPow) * uSpecStrength * glassMask * shadow;

    // Subtle rim light for hero & buildings silhouette pop
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.16;

    vec3 lit = albedo * (ambient + uSunColor * ndotl * shadow) + uSunColor * spec + uSkyAmbient * rim;

    // Emissive window glow at sunset & night
    float winGlow = tex.a * uEmissiveScale * (0.15 + 0.85 * uNightFactor);
    vec3 warmGlow = mix(vec3(1.0, 0.82, 0.48), vec3(0.55, 0.88, 1.0), step(0.85, tex.a));
    lit += warmGlow * winGlow;

    // Distance atmospheric fog
    float dist = length(uCameraPos - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
    fogFactor = clamp(fogFactor, 0.0, 1.0);
    vec3 finalCol = mix(lit, uFogColor, fogFactor);

    outColor = vec4(finalCol, 1.0);
  }`;

  const SHADOW_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uModel;
  uniform mat4 uLightViewProj;
  void main() {
    gl_Position = uLightViewProj * uModel * vec4(aPos, 1.0);
  }`;

  const SHADOW_FS = `#version 300 es
  precision mediump float;
  void main() {}`;

  const SKY_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uViewProjNoTrans;
  out vec3 vDir;
  void main() {
    vDir = aPos;
    vec4 p = uViewProjNoTrans * vec4(aPos, 1.0);
    gl_Position = p.xyww;
  }`;

  const SKY_FS = `#version 300 es
  precision highp float;
  in vec3 vDir;
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunGlowColor;
  uniform float uNightFactor;
  out vec4 outColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.55));

    float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
    sky += uSunGlowColor * pow(sunDot, 12.0) * 0.45;
    sky += uSunGlowColor * smoothstep(0.996, 0.9995, sunDot) * 1.4;

    // Subtle procedural stars at night
    if (uNightFactor > 0.2 && d.y > 0.08) {
      vec2 starUv = floor(d.xz / (d.y + 0.25) * 180.0);
      float st = hash21(starUv);
      if (st > 0.994) {
        sky += vec3(0.85, 0.92, 1.0) * (st - 0.994) * 160.0 * uNightFactor * smoothstep(0.08, 0.35, d.y);
      }
    }

    if (d.y < 0.0) {
      sky = mix(uHorizonColor, uHorizonColor * 0.55, clamp(-d.y * 4.0, 0.0, 1.0));
    }
    outColor = vec4(sky, 1.0);
  }`;

  // =========================================================================
  // WebGL2 Renderer Class
  // =========================================================================
  function createRenderer(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) {
      throw new Error('WebGL2 is not supported by this browser.');
    }

    function compileShader(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const err = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error('Shader compile error: ' + err);
      }
      return s;
    }

    function linkProgram(vsSrc, fsSrc) {
      const p = gl.createProgram();
      const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
      const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return p;
    }

    const mainProg = linkProgram(MAIN_VS, MAIN_FS);
    const shadowProg = linkProgram(SHADOW_VS, SHADOW_FS);
    const skyProg = linkProgram(SKY_VS, SKY_FS);

    const mainLoc = {
      uModel: gl.getUniformLocation(mainProg, 'uModel'),
      uViewProj: gl.getUniformLocation(mainProg, 'uViewProj'),
      uLightViewProj: gl.getUniformLocation(mainProg, 'uLightViewProj'),
      uTint: gl.getUniformLocation(mainProg, 'uTint'),
      uTex: gl.getUniformLocation(mainProg, 'uTex'),
      uShadowMap: gl.getUniformLocation(mainProg, 'uShadowMap'),
      uCameraPos: gl.getUniformLocation(mainProg, 'uCameraPos'),
      uSunDir: gl.getUniformLocation(mainProg, 'uSunDir'),
      uSunColor: gl.getUniformLocation(mainProg, 'uSunColor'),
      uSkyAmbient: gl.getUniformLocation(mainProg, 'uSkyAmbient'),
      uGroundAmbient: gl.getUniformLocation(mainProg, 'uGroundAmbient'),
      uFogColor: gl.getUniformLocation(mainProg, 'uFogColor'),
      uFogDensity: gl.getUniformLocation(mainProg, 'uFogDensity'),
      uSpecStrength: gl.getUniformLocation(mainProg, 'uSpecStrength'),
      uEmissiveScale: gl.getUniformLocation(mainProg, 'uEmissiveScale'),
      uUnlit: gl.getUniformLocation(mainProg, 'uUnlit'),
      uNightFactor: gl.getUniformLocation(mainProg, 'uNightFactor'),
    };

    const shadowLoc = {
      uModel: gl.getUniformLocation(shadowProg, 'uModel'),
      uLightViewProj: gl.getUniformLocation(shadowProg, 'uLightViewProj'),
    };

    const skyLoc = {
      uViewProjNoTrans: gl.getUniformLocation(skyProg, 'uViewProjNoTrans'),
      uSunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
      uZenithColor: gl.getUniformLocation(skyProg, 'uZenithColor'),
      uHorizonColor: gl.getUniformLocation(skyProg, 'uHorizonColor'),
      uSunGlowColor: gl.getUniformLocation(skyProg, 'uSunGlowColor'),
      uNightFactor: gl.getUniformLocation(skyProg, 'uNightFactor'),
    };

    // Shadow map setup (2048x2048)
    const SHADOW_SIZE = 2048;
    const shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Upload canvas texture
    function uploadTexture(srcCanvas, repeat = true) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return tex;
    }

    const textures = {
      glass: uploadTexture(buildFacadeTexture('glass')),
      brick: uploadTexture(buildFacadeTexture('brick')),
      tech: uploadTexture(buildFacadeTexture('tech')),
      concrete: uploadTexture(buildFacadeTexture('concrete')),
      road: uploadTexture(buildGroundTexture('road')),
      sidewalk: uploadTexture(buildGroundTexture('sidewalk')),
      grass: uploadTexture(buildGroundTexture('grass')),
      plain: uploadTexture(buildGroundTexture('plain')),
      suit: uploadTexture(buildSpiderSuitTexture()),
    };

    function uploadMesh(meshData) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, meshData.vertices, gl.STATIC_DRAW);

      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, meshData.indices, gl.STATIC_DRAW);

      const stride = STRIDE_FLOATS * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 32);

      gl.bindVertexArray(null);
      return {
        vao,
        vbo,
        ibo,
        indexCount: meshData.indexCount,
        indexType: meshData.isUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      };
    }

    // Reusable unit primitives for dynamic objects (Spider-Man, NPCs, cars, webs, tokens)
    const unitBoxB = createMeshBuilder();
    unitBoxB.addBox(0, 0, 0, 1, 1, 1);
    const unitBox = uploadMesh(unitBoxB.build());

    const unitCylB = createMeshBuilder();
    unitCylB.addCylinder(0, 0, 0, 0.5, 0.5, 1, 12);
    const unitCyl = uploadMesh(unitCylB.build());

    const unitSphereB = createMeshBuilder();
    unitSphereB.addSphere(0, 0, 0, 0.5, 0.5, 0.5, 10, 14);
    const unitSphere = uploadMesh(unitSphereB.build());

    // Skybox cube
    const skyVao = gl.createVertexArray();
    gl.bindVertexArray(skyVao);
    const skyVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyVbo);
    const skyVerts = new Float32Array([
      -1,  1, -1, -1, -1, -1,  1, -1, -1,  1, -1, -1,  1,  1, -1, -1,  1, -1,
      -1, -1,  1, -1, -1, -1, -1,  1, -1, -1,  1, -1, -1,  1,  1, -1, -1,  1,
       1, -1, -1,  1, -1,  1,  1,  1,  1,  1,  1,  1,  1,  1, -1,  1, -1, -1,
      -1, -1,  1, -1,  1,  1,  1,  1,  1,  1,  1,  1,  1, -1,  1, -1, -1,  1,
      -1,  1, -1,  1,  1, -1,  1,  1,  1,  1,  1,  1, -1,  1,  1, -1,  1, -1,
      -1, -1, -1, -1, -1,  1,  1, -1, -1,  1, -1, -1, -1, -1,  1,  1, -1,  1,
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, skyVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    // Reusable scratch matrices
    const identityMat = m4Identity();
    const viewMat = m4Identity();
    const projMat = m4Identity();
    const viewProjMat = m4Identity();
    const viewNoTrans = m4Identity();
    const viewProjNoTrans = m4Identity();
    const lightView = m4Identity();
    const lightProj = m4Identity();
    const lightViewProj = m4Identity();

    const TIME_PRESETS = {
      day: {
        sunDir: v3Norm({ x: 0.55, y: 0.78, z: 0.35 }),
        sunColor: [1.05, 0.99, 0.90],
        skyAmbient: [0.42, 0.54, 0.72],
        groundAmbient: [0.22, 0.22, 0.24],
        zenithColor: [0.16, 0.44, 0.85],
        horizonColor: [0.68, 0.84, 0.96],
        sunGlowColor: [1.0, 0.95, 0.80],
        fogColor: [0.68, 0.82, 0.94],
        fogDensity: 0.0014,
        nightFactor: 0.0,
      },
      sunset: {
        sunDir: v3Norm({ x: 0.78, y: 0.26, z: 0.52 }),
        sunColor: [1.18, 0.64, 0.36],
        skyAmbient: [0.36, 0.32, 0.48],
        groundAmbient: [0.20, 0.14, 0.16],
        zenithColor: [0.18, 0.22, 0.46],
        horizonColor: [0.95, 0.55, 0.38],
        sunGlowColor: [1.0, 0.65, 0.28],
        fogColor: [0.85, 0.54, 0.42],
        fogDensity: 0.0016,
        nightFactor: 0.55,
      },
      night: {
        sunDir: v3Norm({ x: -0.45, y: 0.65, z: -0.55 }),
        sunColor: [0.36, 0.46, 0.72],
        skyAmbient: [0.15, 0.20, 0.34],
        groundAmbient: [0.09, 0.10, 0.14],
        zenithColor: [0.02, 0.04, 0.11],
        horizonColor: [0.08, 0.12, 0.24],
        sunGlowColor: [0.55, 0.68, 0.95],
        fogColor: [0.06, 0.09, 0.18],
        fogDensity: 0.0018,
        nightFactor: 1.0,
      },
    };

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { width: w, height: h };
    }

    function renderFrame(scene) {
      const { width, height } = resize();
      const preset = TIME_PRESETS[scene.timeOfDay || 'day'] || TIME_PRESETS.day;
      const sunDir = preset.sunDir;

      // 1. Light space matrix snapped to texel grid around camera target/player
      const center = scene.shadowCenter || { x: 0, y: 0, z: 0 };
      const shadowHalf = 115;
      const texelSize = (shadowHalf * 2) / SHADOW_SIZE;
      const snappedX = Math.round(center.x / texelSize) * texelSize;
      const snappedY = Math.round(center.y / texelSize) * texelSize;
      const snappedZ = Math.round(center.z / texelSize) * texelSize;
      const lightPos = {
        x: snappedX + sunDir.x * 220,
        y: snappedY + sunDir.y * 220,
        z: snappedZ + sunDir.z * 220,
      };
      m4LookAt(lightPos, { x: snappedX, y: snappedY, z: snappedZ }, { x: 0, y: 1, z: 0 }, lightView);
      m4Ortho(-shadowHalf, shadowHalf, -shadowHalf, shadowHalf, 10, 480, lightProj);
      m4Mul(lightProj, lightView, lightViewProj);

      // 2. Shadow Pass
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.clearDepth(1.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);

      gl.useProgram(shadowProg);
      gl.uniformMatrix4fv(shadowLoc.uLightViewProj, false, lightViewProj);

      for (let i = 0; i < scene.staticBatches.length; i++) {
        const b = scene.staticBatches[i];
        if (b.noShadow) continue;
        gl.uniformMatrix4fv(shadowLoc.uModel, false, identityMat);
        gl.bindVertexArray(b.mesh.vao);
        gl.drawElements(gl.TRIANGLES, b.mesh.indexCount, b.mesh.indexType, 0);
      }
      for (let i = 0; i < scene.dynamicDraws.length; i++) {
        const d = scene.dynamicDraws[i];
        if (d.noShadow) continue;
        gl.uniformMatrix4fv(shadowLoc.uModel, false, d.matrix);
        gl.bindVertexArray(d.mesh.vao);
        gl.drawElements(gl.TRIANGLES, d.mesh.indexCount, d.mesh.indexType, 0);
      }

      // 3. Main Pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.clearColor(preset.fogColor[0], preset.fogColor[1], preset.fogColor[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const cam = scene.camera;
      m4Perspective(cam.fovRad, width / height, 0.35, 1400, projMat);
      m4LookAt(cam.pos, cam.target, cam.up || { x: 0, y: 1, z: 0 }, viewMat);
      m4Mul(projMat, viewMat, viewProjMat);

      gl.useProgram(mainProg);
      gl.uniformMatrix4fv(mainLoc.uViewProj, false, viewProjMat);
      gl.uniformMatrix4fv(mainLoc.uLightViewProj, false, lightViewProj);
      gl.uniform3f(mainLoc.uCameraPos, cam.pos.x, cam.pos.y, cam.pos.z);
      gl.uniform3f(mainLoc.uSunDir, sunDir.x, sunDir.y, sunDir.z);
      gl.uniform3fv(mainLoc.uSunColor, preset.sunColor);
      gl.uniform3fv(mainLoc.uSkyAmbient, preset.skyAmbient);
      gl.uniform3fv(mainLoc.uGroundAmbient, preset.groundAmbient);
      gl.uniform3fv(mainLoc.uFogColor, preset.fogColor);
      gl.uniform1f(mainLoc.uFogDensity, preset.fogDensity);
      gl.uniform1f(mainLoc.uNightFactor, preset.nightFactor);

      // Bind shadow map on unit 1
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, shadowTex);
      gl.uniform1i(mainLoc.uShadowMap, 1);

      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(mainLoc.uTex, 0);

      // Draw static city batches
      for (let i = 0; i < scene.staticBatches.length; i++) {
        const b = scene.staticBatches[i];
        gl.bindTexture(gl.TEXTURE_2D, textures[b.texture] || textures.plain);
        gl.uniformMatrix4fv(mainLoc.uModel, false, identityMat);
        gl.uniform3f(mainLoc.uTint, 1, 1, 1);
        gl.uniform1f(mainLoc.uSpecStrength, b.specStrength ?? 0.2);
        gl.uniform1f(mainLoc.uEmissiveScale, b.emissiveScale ?? 0.0);
        gl.uniform1f(mainLoc.uUnlit, b.unlit ? 1.0 : 0.0);
        gl.bindVertexArray(b.mesh.vao);
        gl.drawElements(gl.TRIANGLES, b.mesh.indexCount, b.mesh.indexType, 0);
      }

      // Draw dynamic entities (Spider-Man, NPCs, Cars, Tokens, Webs, Particles)
      for (let i = 0; i < scene.dynamicDraws.length; i++) {
        const d = scene.dynamicDraws[i];
        gl.bindTexture(gl.TEXTURE_2D, textures[d.texture || 'plain']);
        gl.uniformMatrix4fv(mainLoc.uModel, false, d.matrix);
        const t = d.tint || [1, 1, 1];
        gl.uniform3f(mainLoc.uTint, t[0], t[1], t[2]);
        gl.uniform1f(mainLoc.uSpecStrength, d.specStrength ?? 0.35);
        gl.uniform1f(mainLoc.uEmissiveScale, d.emissiveScale ?? 0.0);
        gl.uniform1f(mainLoc.uUnlit, d.unlit ? 1.0 : 0.0);
        gl.bindVertexArray(d.mesh.vao);
        gl.drawElements(gl.TRIANGLES, d.mesh.indexCount, d.mesh.indexType, 0);
      }

      // 4. Sky Dome Pass (LEQUAL depth test at far plane)
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(skyProg);
      viewNoTrans.set(viewMat);
      viewNoTrans[12] = 0; viewNoTrans[13] = 0; viewNoTrans[14] = 0;
      m4Mul(projMat, viewNoTrans, viewProjNoTrans);
      gl.uniformMatrix4fv(skyLoc.uViewProjNoTrans, false, viewProjNoTrans);
      gl.uniform3f(skyLoc.uSunDir, sunDir.x, sunDir.y, sunDir.z);
      gl.uniform3fv(skyLoc.uZenithColor, preset.zenithColor);
      gl.uniform3fv(skyLoc.uHorizonColor, preset.horizonColor);
      gl.uniform3fv(skyLoc.uSunGlowColor, preset.sunGlowColor);
      gl.uniform1f(skyLoc.uNightFactor, preset.nightFactor);
      gl.bindVertexArray(skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 36);
      gl.depthFunc(gl.LESS);
      gl.enable(gl.CULL_FACE);

      return { viewProjMat, width, height };
    }

    return {
      gl,
      uploadMesh,
      unitBox,
      unitCyl,
      unitSphere,
      renderFrame,
      resize,
    };
  }

  global.SpiderGL = {
    createMeshBuilder,
    createRenderer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
