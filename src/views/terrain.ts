import type { Dataset } from '../datasets/index.ts';
import { sigmoid } from '../engine/activations.ts';
import type { Surface } from '../engine/surface.ts';
import { viewDomain, type View } from '../state/view.ts';
import { rgb, type Tokens } from '../theme/tokens.ts';

/** Orbit angles in radians, and how far the map has risen out of the page (0 is the flat map). */
export interface Camera { readonly yaw: number; readonly pitch: number; readonly rise: number }
export const HOME: Camera = { yaw: -0.5, pitch: 0.74, rise: 1 };
export const PITCH_LIMITS = [0.25, 1.4] as const;

/** Where the plot square sits: center and half side, in CSS pixels. */
export interface Frame { readonly width: number; readonly height: number; readonly cx: number; readonly cy: number; readonly half: number }

const HEIGHT = 0.6;
const PERSPECTIVE = 0.13;

/** Plot coordinates (−1 to 1, height 0 to 1) to canvas pixels. The shader does the same arithmetic. */
export function project(camera: Camera, frame: Frame, x: number, y: number, p: number): [number, number, number] {
  const angle = camera.yaw * camera.rise;
  const tilt = camera.pitch * camera.rise;
  const z = (p - 0.5) * HEIGHT * camera.rise;
  const x1 = x * Math.cos(angle) - y * Math.sin(angle);
  const y1 = x * Math.sin(angle) + y * Math.cos(angle);
  const y2 = y1 * Math.cos(tilt) + z * Math.sin(tilt);
  const depth = z * Math.cos(tilt) - y1 * Math.sin(tilt);
  const w = 1 - PERSPECTIVE * camera.rise * depth;
  return [frame.cx + (x1 * frame.half) / w, frame.cy - (y2 * frame.half) / w, depth];
}

const PROJECT = `
uniform float yaw, tilt, rise; uniform vec2 center, canvas; uniform float halfSide;
vec4 place(vec2 at, float p, float lift) {
  float z = (p - 0.5) * ${HEIGHT.toFixed(3)} * rise;
  vec2 q = vec2(at.x * cos(yaw) - at.y * sin(yaw), at.x * sin(yaw) + at.y * cos(yaw));
  float up = q.y * cos(tilt) + z * sin(tilt);
  float depth = z * cos(tilt) - q.y * sin(tilt);
  float w = 1.0 - ${PERSPECTIVE.toFixed(3)} * rise * depth;
  vec2 px = center + vec2(q.x, -up) * halfSide / w;
  return vec4((px.x / canvas.x * 2.0 - 1.0) * w, (1.0 - px.y / canvas.y * 2.0) * w, (-depth * 0.35 - lift) * w, w);
}`;

const GROUND_VERTEX = `#version 300 es
in vec2 at; in float p; in vec2 slope; out vec2 where; out float value; out vec3 normal;
${PROJECT}
void main() { where = at; value = p; normal = normalize(vec3(-slope * ${HEIGHT.toFixed(3)} * rise, 1.0)); gl_Position = place(at, p, 0.0); }`;

const GROUND_FRAGMENT = `#version 300 es
precision highp float;
in vec2 where; in float value; in vec3 normal; out vec4 color;
uniform vec3 low, mid, high, ink; uniform float yaw, rise, shade;
float line(float level, float width) { float d = abs(value - level) / max(fwidth(value), 1e-5); return 1.0 - smoothstep(width - 0.6, width + 0.6, d); }
void main() {
  if (max(abs(where.x), abs(where.y)) > 1.0) discard;
  vec3 base = mix(mid, value < 0.5 ? low : high, abs(value - 0.5) * 2.0);
  vec3 sun = normalize(vec3(-0.55, 0.5, 0.75));
  sun.xy = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * sun.xy;
  float light = dot(normal, sun) / sun.z;
  base *= mix(1.0, clamp(0.45 + 0.55 * light, 0.5, 1.12), shade * rise);
  float thin = max(max(line(0.1, 0.45), line(0.25, 0.45)), max(line(0.75, 0.45), line(0.9, 0.45))) * 0.32;
  color = vec4(mix(base, ink, max(thin, line(0.5, 1.2))), 1.0);
}`;

const FRAME_VERTEX = `#version 300 es
in vec2 at; in float p;
${PROJECT}
void main() { gl_Position = place(at, p, 0.0); }`;
const FRAME_FRAGMENT = `#version 300 es
precision mediump float; uniform vec4 tone; out vec4 color; void main() { color = tone; }`;

const POINT_VERTEX = `#version 300 es
in vec2 at; in float p; in vec4 look; out vec4 style; uniform float size;
${PROJECT}
void main() { style = look; gl_Position = place(at, p, 0.03); gl_PointSize = size * (look.w > 0.5 ? 1.7 : 1.0); }`;
/** look = (class, filled, wrong, selected). Circles and triangles, as on the flat map. */
const POINT_FRAGMENT = `#version 300 es
precision highp float;
in vec4 style; out vec4 color; uniform vec3 first, second, plate, ink; uniform float size;
float shape(vec2 q) {
  if (style.x < 0.5) return length(q) - 0.42;
  q.y -= 0.06; return max(abs(q.x) * 0.87 + q.y * -0.5, q.y) - 0.3;
}
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0; float px = 2.0 / (size * (style.w > 0.5 ? 1.7 : 1.0));
  if (style.w > 0.5) q *= 1.35;
  float d = shape(q); vec3 tone = style.x < 0.5 ? first : second;
  float ring = style.w > 0.5 ? abs(length(q) - 1.2) - px * 1.6 : 9.0;
  float bracket = style.z > 0.5 ? max(abs(abs(q.x) - 0.88) - px * 0.9, abs(q.y) - 0.8) : 9.0;
  float edge = d - px * 2.2;
  float cover = 1.0 - smoothstep(-px, px, min(min(edge, ring), bracket));
  if (cover < 0.02) discard;
  vec3 fill = style.y > 0.5 ? tone : (d > -px * 3.4 ? tone : plate);
  vec3 body = d > 0.0 ? plate : fill;
  color = vec4(min(ring, bracket) < edge ? ink : body, cover);
}`;

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const linked = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed');
    gl.attachShader(linked, shader);
  }
  gl.linkProgram(linked);
  if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(linked) ?? 'Program failed');
  return linked;
}

export interface TerrainScene {
  readonly camera: Camera;
  readonly frame: Frame;
  readonly ratio: number;
  readonly view: View;
  readonly surface: Surface | null;
  readonly data: Dataset;
  readonly logits: Float64Array | null;
  readonly trained: boolean;
  readonly layers: { readonly train: boolean; readonly validation: boolean };
  readonly point: number | null;
}

/** The probability map as a landscape. Height is the probability of a triangle, nothing else. */
export class TerrainRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ground: WebGLProgram;
  private readonly lines: WebGLProgram;
  private readonly points: WebGLProgram;
  private readonly buffers: Record<'at' | 'p' | 'slope' | 'index' | 'frame' | 'points', WebGLBuffer>;
  private grid: { surface: Surface; view: View } | null = null;
  private res = 0;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.ground = program(gl, GROUND_VERTEX, GROUND_FRAGMENT);
    this.lines = program(gl, FRAME_VERTEX, FRAME_FRAGMENT);
    this.points = program(gl, POINT_VERTEX, POINT_FRAGMENT);
    const make = () => gl.createBuffer();
    this.buffers = { at: make(), p: make(), slope: make(), index: make(), frame: make(), points: make() };
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private bind(target: WebGLProgram, name: string, buffer: WebGLBuffer, size: number, stride = 0, offset = 0): void {
    const { gl } = this;
    const at = gl.getAttribLocation(target, name);
    if (at < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
  }

  private load(surface: Surface, view: View): void {
    const { gl, buffers } = this;
    const { res, domain, p } = surface;
    const at = new Float32Array(res * res * 2);
    const slope = new Float32Array(res * res * 2);
    const dx = (domain.x1 - domain.x0) / (res - 1) / view.half;
    for (let r = 0; r < res; r++) {
      for (let c = 0; c < res; c++) {
        const k = r * res + c;
        at[k * 2] = (domain.x0 + ((domain.x1 - domain.x0) * c) / (res - 1) - view.cx) / view.half;
        at[k * 2 + 1] = (domain.y0 + ((domain.y1 - domain.y0) * r) / (res - 1) - view.cy) / view.half;
        const [left, right] = [Math.max(0, c - 1), Math.min(res - 1, c + 1)];
        const [down, up] = [Math.max(0, r - 1), Math.min(res - 1, r + 1)];
        slope[k * 2] = (p[r * res + right]! - p[r * res + left]!) / ((right - left) * dx);
        slope[k * 2 + 1] = (p[up * res + c]! - p[down * res + c]!) / ((up - down) * dx);
      }
    }
    for (const [buffer, values] of [[buffers.at, at], [buffers.p, p], [buffers.slope, slope]] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
    }
    if (res !== this.res) {
      const index = new Uint32Array((res - 1) * (res - 1) * 6);
      let n = 0;
      for (let r = 0; r < res - 1; r++) {
        for (let c = 0; c < res - 1; c++) {
          const k = r * res + c;
          index.set([k, k + 1, k + res, k + 1, k + res + 1, k + res], n);
          n += 6;
        }
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      this.res = res;
    }
    this.grid = { surface, view };
  }

  draw(scene: TerrainScene, t: Tokens): void {
    const { gl, buffers } = this;
    const { camera, frame, view, surface, data, ratio } = scene;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const tone = (hex: string) => rgb(hex).map((v) => v / 255) as [number, number, number];
    const activate = (target: WebGLProgram) => {
      gl.useProgram(target);
      const at = (name: string) => gl.getUniformLocation(target, name);
      gl.uniform1f(at('yaw'), camera.yaw * camera.rise);
      gl.uniform1f(at('tilt'), camera.pitch * camera.rise);
      gl.uniform1f(at('rise'), camera.rise);
      gl.uniform2f(at('center'), frame.cx, frame.cy);
      gl.uniform2f(at('canvas'), frame.width, frame.height);
      gl.uniform1f(at('halfSide'), frame.half);
      return at;
    };

    if (surface) {
      if (this.grid?.surface !== surface || this.grid.view !== view) this.load(surface, view);
      const at = activate(this.ground);
      gl.uniform3fv(at('low'), tone(t.field0));
      gl.uniform3fv(at('mid'), tone(t['field-mid']));
      gl.uniform3fv(at('high'), tone(t.field1));
      gl.uniform3fv(at('ink'), tone(t.contour));
      gl.uniform1f(at('shade'), 0.8);
      this.bind(this.ground, 'at', buffers.at, 2);
      this.bind(this.ground, 'p', buffers.p, 1);
      this.bind(this.ground, 'slope', buffers.slope, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index);
      gl.drawElements(gl.TRIANGLES, (this.res - 1) ** 2 * 6, gl.UNSIGNED_INT, 0);
    }

    // Floor (0%), ceiling corner posts and the 50% level give the height a scale.
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    const loop = (p: number) => corners.flatMap(([x, y], k) => [x, y, p, ...corners[(k + 1) % 4]!, p]);
    const vertices = new Float32Array([...loop(0), ...corners.flatMap(([x, y]) => [x, y, 0, x, y, 1])]);
    const line = activate(this.lines);
    gl.uniform4f(line('tone'), ...tone(t['rule-strong']), 0.75 * camera.rise);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.frame);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    this.bind(this.lines, 'at', buffers.frame, 2, 12, 0);
    this.bind(this.lines, 'p', buffers.frame, 1, 12, 8);
    gl.drawArrays(gl.LINES, 0, vertices.length / 3);

    const rows: number[] = [];
    const domain = viewDomain(view);
    const add = (list: Uint32Array, filled: number) => {
      for (const k of list) {
        const [x, y] = [data.raw[k * 2]!, data.raw[k * 2 + 1]!];
        if (x < domain.x0 || x > domain.x1 || y < domain.y0 || y > domain.y1) continue;
        const logit = scene.logits?.[k] ?? 0;
        const wrong = scene.trained && (logit >= 0 ? 1 : 0) !== data.y[k];
        rows.push((x - view.cx) / view.half, (y - view.cy) / view.half, sigmoid(logit), data.y[k]!, filled, wrong ? 1 : 0, scene.point === k ? 1 : 0);
      }
    };
    if (scene.layers.train) add(data.train, 1);
    if (scene.layers.validation) add(data.val, 0);
    const at = activate(this.points);
    gl.uniform1f(at('size'), (data.n > 500 ? 13 : 16) * ratio);
    gl.uniform3fv(at('first'), tone(t.class0));
    gl.uniform3fv(at('second'), tone(t.class1));
    gl.uniform3fv(at('plate'), tone(t.plate));
    gl.uniform3fv(at('ink'), tone(t.ink));
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.points);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.DYNAMIC_DRAW);
    this.bind(this.points, 'at', buffers.points, 2, 28, 0);
    this.bind(this.points, 'p', buffers.points, 1, 28, 8);
    this.bind(this.points, 'look', buffers.points, 4, 28, 12);
    gl.drawArrays(gl.POINTS, 0, rows.length / 7);
  }
}
