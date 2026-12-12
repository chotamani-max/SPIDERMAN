(function (global) {
  'use strict';

  const EPS = 1e-6;

  function clamp(x, min, max) {
    return x < min ? min : x > max ? max : x;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function damp(a, b, lambda, dt) {
    return lerp(a, b, 1 - Math.exp(-lambda * dt));
  }

  function v3(x = 0, y = 0, z = 0) {
    return { x, y, z };
  }

  function v3Clone(a) {
    return { x: a.x, y: a.y, z: a.z };
  }

  function v3Add(a, b) {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  }

  function v3Sub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  }

  function v3Scale(a, s) {
    return { x: a.x * s, y: a.y * s, z: a.z * s };
  }

  function v3AddScaled(a, b, s) {
    return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
  }

  function v3Dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function v3Cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }

  function v3LenSq(a) {
    return a.x * a.x + a.y * a.y + a.z * a.z;
  }

  function v3Len(a) {
    return Math.hypot(a.x, a.y, a.z);
  }

  function v3Norm(a, fallback = { x: 0, y: 1, z: 0 }) {
    const l = Math.hypot(a.x, a.y, a.z);
    if (l < EPS) return { x: fallback.x, y: fallback.y, z: fallback.z };
    const inv = 1 / l;
    return { x: a.x * inv, y: a.y * inv, z: a.z * inv };
  }

  function v3Dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  function v3DistSq(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
  }

  function v3Lerp(a, b, t) {
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    };
  }

  function v3ProjectPlane(v, n) {
    const d = v3Dot(v, n);
    return { x: v.x - n.x * d, y: v.y - n.y * d, z: v.z - n.z * d };
  }

  // Quaternions (x, y, z, w)
  function qIdentity() {
    return { x: 0, y: 0, z: 0, w: 1 };
  }

  function qNorm(q) {
    const l = Math.hypot(q.x, q.y, q.z, q.w);
    if (l < EPS) return qIdentity();
    const inv = 1 / l;
    return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
  }

  function qFromAxisAngle(axis, angle) {
    const n = v3Norm(axis);
    const half = angle * 0.5;
    const s = Math.sin(half);
    return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(half) };
  }

  function qMul(a, b) {
    return {
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    };
  }

  function qRotateVec(q, v) {
    const qv = { x: q.x, y: q.y, z: q.z };
    const t = v3Scale(v3Cross(qv, v), 2);
    return v3Add(v3Add(v, v3Scale(t, q.w)), v3Cross(qv, t));
  }

  function qSlerp(a, b, t) {
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
    if (dot < 0) {
      dot = -dot;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    if (dot > 0.9995) {
      return qNorm({
        x: lerp(a.x, bx, t),
        y: lerp(a.y, by, t),
        z: lerp(a.z, bz, t),
        w: lerp(a.w, bw, t),
      });
    }
    const theta0 = Math.acos(clamp(dot, -1, 1));
    const theta = theta0 * t;
    const sinTheta = Math.sin(theta);
    const sinTheta0 = Math.sin(theta0);
    const s0 = Math.cos(theta) - dot * sinTheta / sinTheta0;
    const s1 = sinTheta / sinTheta0;
    return {
      x: a.x * s0 + bx * s1,
      y: a.y * s0 + by * s1,
      z: a.z * s0 + bz * s1,
      w: a.w * s0 + bw * s1,
    };
  }

  // Construct orientation quaternion from orthonormal basis (+Z = forward, +Y = up)
  function qFromBasis(forward, up) {
    const f = v3Norm(forward, { x: 0, y: 0, z: 1 });
    let r = v3Cross(up, f);
    if (v3LenSq(r) < EPS) {
      const alt = Math.abs(f.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      r = v3Cross(alt, f);
    }
    r = v3Norm(r);
    const u = v3Cross(f, r);

    // Rotation matrix columns: [r, u, f]
    const m00 = r.x, m01 = u.x, m02 = f.x;
    const m10 = r.y, m11 = u.y, m12 = f.y;
    const m20 = r.z, m21 = u.z, m22 = f.z;
    const trace = m00 + m11 + m22;
    let q;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      q = {
        w: 0.25 / s,
        x: (m21 - m12) * s,
        y: (m02 - m20) * s,
        z: (m10 - m01) * s,
      };
    } else if (m00 > m11 && m00 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
      q = {
        w: (m21 - m12) / s,
        x: 0.25 * s,
        y: (m01 + m10) / s,
        z: (m02 + m20) / s,
      };
    } else if (m11 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
      q = {
        w: (m02 - m20) / s,
        x: (m01 + m10) / s,
        y: 0.25 * s,
        z: (m12 + m21) / s,
      };
    } else {
      const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
      q = {
        w: (m10 - m01) / s,
        x: (m02 + m20) / s,
        y: (m12 + m21) / s,
        z: 0.25 * s,
      };
    }
    return qNorm(q);
  }

  // Column-major 4x4 matrices (Float32Array)
  function m4Identity(out = new Float32Array(16)) {
    out.fill(0);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  }

  function m4Mul(a, b, out = new Float32Array(16)) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4];
      const b1 = b[i * 4 + 1];
      const b2 = b[i * 4 + 2];
      const b3 = b[i * 4 + 3];
      out[i * 4]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
      out[i * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
      out[i * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
      out[i * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
    }
    return out;
  }

  function m4Perspective(fovyRad, aspect, near, far, out = new Float32Array(16)) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }

  function m4Ortho(left, right, bottom, top, near, far, out = new Float32Array(16)) {
    const lr = 1 / (left - right);
    const bt = 1 / (bottom - top);
    const nf = 1 / (near - far);
    out.fill(0);
    out[0] = -2 * lr;
    out[5] = -2 * bt;
    out[10] = 2 * nf;
    out[12] = (left + right) * lr;
    out[13] = (top + bottom) * bt;
    out[14] = (far + near) * nf;
    out[15] = 1;
    return out;
  }

  function m4LookAt(eye, target, up, out = new Float32Array(16)) {
    let zx = eye.x - target.x;
    let zy = eye.y - target.y;
    let zz = eye.z - target.z;
    let len = Math.hypot(zx, zy, zz);
    if (len < EPS) {
      zz = 1;
    } else {
      zx /= len; zy /= len; zz /= len;
    }

    let xx = up.y * zz - up.z * zy;
    let xy = up.z * zx - up.x * zz;
    let xz = up.x * zy - up.y * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < EPS) {
      xx = 1; xy = 0; xz = 0;
    } else {
      xx /= len; xy /= len; xz /= len;
    }

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye.x + xy * eye.y + xz * eye.z);
    out[13] = -(yx * eye.x + yy * eye.y + yz * eye.z);
    out[14] = -(zx * eye.x + zy * eye.y + zz * eye.z);
    out[15] = 1;
    return out;
  }

  function m4Compose(pos, q, scale, out = new Float32Array(16)) {
    const x = q.x, y = q.y, z = q.z, w = q.w;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const sx = scale.x, sy = scale.y, sz = scale.z;

    out[0] = (1 - (yy + zz)) * sx;
    out[1] = (xy + wz) * sx;
    out[2] = (xz - wy) * sx;
    out[3] = 0;

    out[4] = (xy - wz) * sy;
    out[5] = (1 - (xx + zz)) * sy;
    out[6] = (yz + wx) * sy;
    out[7] = 0;

    out[8] = (xz + wy) * sz;
    out[9] = (yz - wx) * sz;
    out[10] = (1 - (xx + yy)) * sz;
    out[11] = 0;

    out[12] = pos.x;
    out[13] = pos.y;
    out[14] = pos.z;
    out[15] = 1;
    return out;
  }

  function m4FromEulerTRS(pos, rx, ry, rz, sx, sy, sz, out = new Float32Array(16)) {
    // Y -> X -> Z intrinsic order
    const cx = Math.cos(rx), sxn = Math.sin(rx);
    const cy = Math.cos(ry), syn = Math.sin(ry);
    const cz = Math.cos(rz), szn = Math.sin(rz);

    const r00 = cy * cz + syn * sxn * szn;
    const r01 = cz * syn * sxn - cy * szn;
    const r02 = cx * syn;

    const r10 = cx * szn;
    const r11 = cx * cz;
    const r12 = -sxn;

    const r20 = cy * sxn * szn - cz * syn;
    const r21 = cy * cz * sxn + syn * szn;
    const r22 = cx * cy;

    out[0] = r00 * sx; out[1] = r10 * sx; out[2] = r20 * sx; out[3] = 0;
    out[4] = r01 * sy; out[5] = r11 * sy; out[6] = r21 * sy; out[7] = 0;
    out[8] = r02 * sz; out[9] = r12 * sz; out[10] = r22 * sz; out[11] = 0;
    out[12] = pos.x; out[13] = pos.y; out[14] = pos.z; out[15] = 1;
    return out;
  }

  function raycastAABB(origin, dir, min, max, maxDist = Infinity) {
    let tmin = 0;
    let tmax = maxDist;
    let hitNormal = null;

    const axes = ['x', 'y', 'z'];
    for (let i = 0; i < 3; i++) {
      const a = axes[i];
      const o = origin[a];
      const d = dir[a];
      const bMin = min[a];
      const bMax = max[a];
      if (Math.abs(d) < 1e-8) {
        if (o < bMin || o > bMax) return null;
      } else {
        const inv = 1 / d;
        let t1 = (bMin - o) * inv;
        let t2 = (bMax - o) * inv;
        let nSign = -1;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          nSign = 1;
        }
        if (t1 > tmin) {
          tmin = t1;
          hitNormal = {
            x: a === 'x' ? nSign : 0,
            y: a === 'y' ? nSign : 0,
            z: a === 'z' ? nSign : 0,
          };
        }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    if (!hitNormal || tmin < 0 || tmin > maxDist) return null;
    return {
      t: tmin,
      point: v3AddScaled(origin, dir, tmin),
      normal: hitNormal,
    };
  }

  function closestPointOnAABB(p, min, max) {
    const cx = clamp(p.x, min.x, max.x);
    const cy = clamp(p.y, min.y, max.y);
    const cz = clamp(p.z, min.z, max.z);
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dz = p.z - cz;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > EPS) {
      const dist = Math.sqrt(distSq);
      return {
        point: { x: cx, y: cy, z: cz },
        normal: { x: dx / dist, y: dy / dist, z: dz / dist },
        dist,
        inside: false,
      };
    }
    // Point is inside AABB: find nearest face
    const dMinX = Math.abs(p.x - min.x);
    const dMaxX = Math.abs(max.x - p.x);
    const dMinY = Math.abs(p.y - min.y);
    const dMaxY = Math.abs(max.y - p.y);
    const dMinZ = Math.abs(p.z - min.z);
    const dMaxZ = Math.abs(max.z - p.z);
    const minD = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
    if (minD === dMinX) return { point: { x: min.x, y: p.y, z: p.z }, normal: { x: -1, y: 0, z: 0 }, dist: minD, inside: true };
    if (minD === dMaxX) return { point: { x: max.x, y: p.y, z: p.z }, normal: { x: 1, y: 0, z: 0 }, dist: minD, inside: true };
    if (minD === dMinY) return { point: { x: p.x, y: min.y, z: p.z }, normal: { x: 0, y: -1, z: 0 }, dist: minD, inside: true };
    if (minD === dMaxY) return { point: { x: p.x, y: max.y, z: p.z }, normal: { x: 0, y: 1, z: 0 }, dist: minD, inside: true };
    if (minD === dMinZ) return { point: { x: p.x, y: p.y, z: min.z }, normal: { x: 0, y: 0, z: -1 }, dist: minD, inside: true };
    return { point: { x: p.x, y: p.y, z: max.z }, normal: { x: 0, y: 0, z: 1 }, dist: minD, inside: true };
  }

  function sphereVsAABB(center, radius, min, max) {
    const closest = closestPointOnAABB(center, min, max);
    if (!closest.inside && closest.dist >= radius) return null;
    if (closest.inside) {
      return {
        point: closest.point,
        normal: closest.normal,
        penetration: radius + closest.dist,
      };
    }
    return {
      point: closest.point,
      normal: closest.normal,
      penetration: radius - closest.dist,
    };
  }

  function projectToScreen(pos, viewProj, width, height) {
    const x = pos.x * viewProj[0] + pos.y * viewProj[4] + pos.z * viewProj[8] + viewProj[12];
    const y = pos.x * viewProj[1] + pos.y * viewProj[5] + pos.z * viewProj[9] + viewProj[13];
    const z = pos.x * viewProj[2] + pos.y * viewProj[6] + pos.z * viewProj[10] + viewProj[14];
    const w = pos.x * viewProj[3] + pos.y * viewProj[7] + pos.z * viewProj[11] + viewProj[15];
    if (w <= 0.01) {
      return { x: -1000, y: -1000, z: -1, visible: false };
    }
    const ndcX = x / w;
    const ndcY = y / w;
    const ndcZ = z / w;
    return {
      x: (ndcX * 0.5 + 0.5) * width,
      y: (0.5 - ndcY * 0.5) * height,
      z: ndcZ,
      visible: ndcZ >= -1 && ndcZ <= 1 && ndcX >= -1.15 && ndcX <= 1.15 && ndcY >= -1.15 && ndcY <= 1.15,
    };
  }

  global.SpiderMath = {
    EPS,
    clamp,
    lerp,
    smoothstep,
    damp,
    v3,
    v3Clone,
    v3Add,
    v3Sub,
    v3Scale,
    v3AddScaled,
    v3Dot,
    v3Cross,
    v3LenSq,
    v3Len,
    v3Norm,
    v3Dist,
    v3DistSq,
    v3Lerp,
    v3ProjectPlane,
    qIdentity,
    qNorm,
    qFromAxisAngle,
    qMul,
    qRotateVec,
    qSlerp,
    qFromBasis,
    m4Identity,
    m4Mul,
    m4Perspective,
    m4Ortho,
    m4LookAt,
    m4Compose,
    m4FromEulerTRS,
    raycastAABB,
    closestPointOnAABB,
    sphereVsAABB,
    projectToScreen,
  };
})(typeof window !== 'undefined' ? window : globalThis);
