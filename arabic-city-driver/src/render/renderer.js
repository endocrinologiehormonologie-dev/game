// Sahra City Driver — WebGL 2 renderer. Owns GL programs, static buffers,
// sky pass, world chunk drawing with frustum culling, and dynamic model draws.
// Rendering context is created lazily so the simulation modules stay testable.

import {
  mat4Identity, mat4Mul, mat4Perspective, mat4LookAt, mat4FromYaw,
  frustumFromVP, sphereInFrustum,
} from '../core/math.js';
import { WORLD_VS, WORLD_FS, SKY_VS, SKY_FS, PARTICLE_VS, PARTICLE_FS } from './shaders.js';

const WORLD_UNIFORMS = [
  'uProj', 'uView', 'uModel', 'uSunDir', 'uSunColor', 'uSkyColor', 'uGroundColor',
  'uFogColor', 'uCamPos', 'uTint', 'uFogDensity', 'uNight', 'uEmissive', 'uAlpha', 'uSky', 'uSkyExtent',
];
const SKY_UNIFORMS = ['uInvVP', 'uCamPos', 'uZenith', 'uHorizon', 'uSunDir', 'uSunColor', 'uNight', 'uTime'];
const PARTICLE_UNIFORMS = ['uProj', 'uView', 'uPixelScale'];

export class Renderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.gl = null;
    this.quality = options.quality || 'high';
    this.width = 0;
    this.height = 0;
    this.world = null;
    this.vaos = {};
    this.programs = {};
    this.stats = { chunksDrawn: 0, chunksTotal: 0, triangles: 0, drawCalls: 0 };
    this._proj = mat4Identity();
    this._view = mat4Identity();
    this._vp = mat4Identity();
    this._model = mat4Identity();
    this._tmp = mat4Identity();
    this._invVP = mat4Identity();
    this._frustum = [];
  }

  init() {
    if (this.gl) return true;
    const gl = this.canvas.getContext('webgl2', {
      antialias: this.quality !== 'low',
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) return false;
    this.gl = gl;
    this.programs.world = this._link(WORLD_VS, WORLD_FS, WORLD_UNIFORMS);
    this.programs.sky = this._link(SKY_VS, SKY_FS, SKY_UNIFORMS);
    this.programs.particles = this._link(PARTICLE_VS, PARTICLE_FS, PARTICLE_UNIFORMS);
    this.skyVAO = gl.createVertexArray();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.clearColor(0.86, 0.78, 0.64, 1);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  _compile(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      throw new Error('Shader compile failed: ' + log);
    }
    return sh;
  }

  _link(vsSrc, fsSrc, uniformNames) {
    const gl = this.gl;
    const prog = gl.createProgram();
    gl.attachShader(prog, this._compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, this._compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link failed: ' + gl.getProgramInfoLog(prog));
    }
    const u = {};
    for (const name of uniformNames) u[name] = gl.getUniformLocation(prog, name);
    return { prog, u };
  }

  /** Upload the baked skyline height field as an R8-friendly RGBA luma texture. */
  uploadSkyline(sky, extent) {
    if (!sky || !this.gl) return;
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const rgba = new Uint8Array(sky.size * sky.size * 4);
    for (let i = 0; i < sky.data.length; i++) {
      rgba[i * 4] = sky.data[i];
      rgba[i * 4 + 1] = sky.data[i];
      rgba[i * 4 + 2] = sky.data[i];
      rgba[i * 4 + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sky.size, sky.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.skyTex = tex;
    this.skyExtent = extent || 820;
  }

  /** Upload the static world: one big VBO, per-chunk ranges, shared VAO layout. */
  uploadWorld(world) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, world.vertices, gl.STATIC_DRAW);
    const S = 12 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, S, 36);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, S, 44);
    gl.bindVertexArray(null);
    this.world = { vao, count: world.vertexCount, chunks: world.chunks };
    this.stats.chunksTotal = world.chunks.length;
  }

  /** Upload a dynamic mesh (vertices + optional element indices). */
  uploadMesh(name, vertices, indices) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const S = 12 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, S, 36);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, S, 44);
    let ibo = null, indexCount = 0;
    if (indices) {
      ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      indexCount = indices.length;
    }
    gl.bindVertexArray(null);
    const mesh = { vao, vbo, ibo, count: vertices.length / 12, indexCount, mode: gl.TRIANGLES };
    this.vaos[name] = mesh;
    return mesh;
  }

  setQuality(q) {
    this.quality = q;
    // quality affects the canvas resolution
    this._resizePending = true;
  }

  resize(cssW, cssH, dpr) {
    const q = this.quality;
    const scale = q === 'low' ? 0.75 : q === 'medium' ? 0.9 : 1;
    const maxDpr = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
    const pixelRatio = Math.min(dpr || 1, maxDpr) * scale;
    const w = Math.max(1, Math.floor(cssW * pixelRatio));
    const h = Math.max(1, Math.floor(cssH * pixelRatio));
    if (w !== this.width || h !== this.height) {
      this.width = w; this.height = h;
      this.canvas.width = w; this.canvas.height = h;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ frame setup
  beginFrame(env) {
    const gl = this.gl;
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(env.fogColor[0], env.fogColor[1], env.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    mat4Perspective(this._proj, env.fov, this.width / this.height, 0.25, 2400);
    mat4LookAt(this._view, env.eye, env.target, [0, 1, 0]);
    mat4Mul(this._vp, this._proj, this._view);
    this._frustum = frustumFromVP(this._vp);
    this._env = env;
    this.stats.drawCalls = 0;
    this.stats.triangles = 0;
    this.stats.chunksDrawn = 0;
  }

  endFrame() {
    if (this._resizePending) this._resizePending = false;
  }

  /** Sky full-screen pass (must be drawn first, depth test disabled). */
  drawSky(env, time) {
    const gl = this.gl;
    const s = this.programs.sky;
    gl.useProgram(s.prog);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    // inverse view-projection for ray reconstruction: cheap 4x4 inverse via
    // adjugate (only needed for an orthonormal view + perspective proj).
    this._invertVP(this._invVP, this._vp);
    gl.uniformMatrix4fv(s.u.uInvVP, false, this._invVP);
    gl.uniform3fv(s.u.uCamPos, env.eye);
    gl.uniform3fv(s.u.uZenith, env.zenith);
    gl.uniform3fv(s.u.uHorizon, env.horizon);
    gl.uniform3fv(s.u.uSunDir, env.sunDir);
    gl.uniform3fv(s.u.uSunColor, env.sunColor);
    gl.uniform1f(s.u.uNight, env.night);
    gl.uniform1f(s.u.uTime, time || 0);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  _invertVP(out, vp) {
    // General 4×4 inverse (cofactor expansion) — 30 lines, avoids any lib.
    const m = vp;
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return out;
    det = 1.0 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }

  _applyWorldUniforms() {
    const gl = this.gl;
    const w = this.programs.world;
    const env = this._env;
    gl.useProgram(w.prog);
    gl.uniformMatrix4fv(w.u.uProj, false, this._proj);
    gl.uniformMatrix4fv(w.u.uView, false, this._view);
    gl.uniform3fv(w.u.uSunDir, env.sunDir);
    gl.uniform3fv(w.u.uSunColor, env.sunColor);
    gl.uniform3fv(w.u.uSkyColor, env.skyColor);
    gl.uniform3fv(w.u.uGroundColor, env.groundColor);
    gl.uniform3fv(w.u.uFogColor, env.fogColor);
    gl.uniform3fv(w.u.uCamPos, env.eye);
    gl.uniform1f(w.u.uFogDensity, env.fogDensity);
    gl.uniform1f(w.u.uNight, env.night);
    gl.uniform3fv(w.u.uTint, [1, 1, 1]);
    gl.uniform1f(w.u.uEmissive, 0);
    gl.uniform1f(w.u.uAlpha, 1);
    if (this.skyTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.skyTex);
      gl.uniform1i(w.u.uSky, 0);
      gl.uniform1f(w.u.uSkyExtent, this.skyExtent);
    } else {
      gl.uniform1f(w.u.uSkyExtent, 0);
    }
    return w;
  }

  /** Draw the static world, culling chunks against the frustum. */
  drawWorld(forceChunks) {
    const gl = this.gl;
    if (!this.world) return;
    const w = this._applyWorldUniforms();
    gl.uniformMatrix4fv(w.u.uModel, false, mat4Identity());
    gl.bindVertexArray(this.world.vao);
    const chunks = this.world.chunks;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (!forceChunks && c.rad < 700 && !sphereInFrustum(this._frustum, c.cx, c.cy, c.cz, c.rad)) continue;
      gl.drawArrays(gl.TRIANGLES, c.first, c.count);
      this.stats.chunksDrawn++;
      this.stats.drawCalls++;
      this.stats.triangles += c.count / 3;
    }
    gl.bindVertexArray(null);
  }

  /** Draw a dynamic mesh with a model matrix (column-major Float32Array). */
  drawMesh(name, model, opts) {
    const gl = this.gl;
    const mesh = this.vaos[name];
    if (!mesh) return;
    const w = this.programs.world;
    const o = opts || {};
    gl.useProgram(w.prog);
    gl.uniformMatrix4fv(w.u.uModel, false, model);
    gl.uniform3fv(w.u.uTint, o.tint || [1, 1, 1]);
    gl.uniform1f(w.u.uEmissive, o.emissive || 0);
    gl.uniform1f(w.u.uAlpha, o.alpha === undefined ? 1 : o.alpha);
    if (o.noCull) gl.disable(gl.CULL_FACE);
    if (o.blend) { gl.enable(gl.BLEND); gl.depthMask(false); }
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexCount) gl.drawElements(mesh.mode, mesh.indexCount, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(mesh.mode, 0, mesh.count);
    this.stats.drawCalls++;
    this.stats.triangles += (mesh.indexCount ? mesh.indexCount : mesh.count) / 3;
    gl.bindVertexArray(null);
    if (o.blend) { gl.disable(gl.BLEND); gl.depthMask(true); }
    if (o.noCull) gl.enable(gl.CULL_FACE);
  }

  /** Draw a particle batch (positions/size/colors) as gl.POINTS. */
  drawParticles(particles, pixelScale) {
    const gl = this.gl;
    if (!particles || particles.count === 0) return;
    const p = this.programs.particles;
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.u.uProj, false, this._proj);
    gl.uniformMatrix4fv(p.u.uView, false, this._view);
    gl.uniform1f(p.u.uPixelScale, pixelScale || 1);
    gl.bindVertexArray(particles.vao);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, particles.count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  /** GPU picking-free helper: project a world point to screen pixels. */
  projectToScreen(x, y, z, outW, outH) {
    const m = this._vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.001) return null;
    return { x: (cx / cw * 0.5 + 0.5) * outW, y: (0.5 - cy / cw * 0.5) * outH, depth: cw };
  }
}

/** Build a model matrix for a yawed, translated object (shared by game code). */
export function modelFor(out, x, y, z, yaw) { return mat4FromYaw(out, x, y, z, yaw); }
