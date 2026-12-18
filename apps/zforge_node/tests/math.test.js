// ZFORGE 3D — Testes: núcleo matemático (quaternions, eixos)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  quatFromEulerXYZ, quatMul, quatRotateVec, quatNorm, quatIdentity,
  vCross, vNorm, vLen, eulerAddAxis,
} from '../src/core/math.js';

const EQ = 1e-9;
const approx = (a, b, eps = EQ) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    assert.ok(Math.abs(a[i] - b[i]) < eps, `pos ${i}: ${a[i]} != ${b[i]}`);
  }
};

test('quat: rotação +90° em X leva +Y -> +Z (destro)', () => {
  const q = quatFromEulerXYZ(Math.PI / 2, 0, 0);
  approx(quatRotateVec(q, [0, 1, 0]), [0, 0, 1]);
});

test('quat: rotação +90° em Y leva +Z -> +X', () => {
  const q = quatFromEulerXYZ(0, Math.PI / 2, 0);
  approx(quatRotateVec(q, [0, 0, 1]), [1, 0, 0]);
});

test('quat: rotação +90° em Z leva +X -> +Y', () => {
  const q = quatFromEulerXYZ(0, 0, Math.PI / 2);
  approx(quatRotateVec(q, [1, 0, 0]), [0, 1, 0]);
});

test('quat XYZ: X aplicado primeiro, depois Y (convenção documentada)', () => {
  const q = quatFromEulerXYZ(Math.PI / 2, Math.PI / 2, 0);
  // Rx(90): (0,0,1)->(0,-1,0); depois Ry(90): (0,-1,0)->(0,-1,0)
  approx(quatRotateVec(q, [0, 0, 1]), [0, -1, 0]);
});

test('quatMul(a,b) aplica b primeiro, depois a', () => {
  const qx = quatFromEulerXYZ(Math.PI / 2, 0, 0);
  const qy = quatFromEulerXYZ(0, Math.PI / 2, 0);
  approx(quatRotateVec(quatMul(qy, qx), [0, 0, 1]), [0, -1, 0]);
});

test('quat: identidade e normalização', () => {
  approx(quatRotateVec(quatIdentity(), [1, 2, 3]), [1, 2, 3]);
  const q = quatNorm([0, 0, 0, 2]);
  approx(q, [0, 0, 0, 1]);
});

test('vetores: cross/norm/len', () => {
  approx(vCross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  assert.equal(vLen([3, 4, 0]), 5);
  approx(vNorm([0, 0, 3]), [0, 0, 1]);
});

test('eulerAddAxis soma no eixo correto', () => {
  approx(eulerAddAxis([0.1, 0.2, 0.3], 'x', 0.5), [0.6, 0.2, 0.3]);
  approx(eulerAddAxis([0.1, 0.2, 0.3], 'z', -1), [0.1, 0.2, -0.7]);
});
