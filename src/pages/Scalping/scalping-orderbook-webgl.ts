// @ts-nocheck
/**
 * WebGL-рендер геометрии скальперского стакана (фоны, полосы объёма, шарики).
 * Текст и тонкие обводки остаются на Canvas 2D overlay.
 * Координаты берутся из того же draw-пути (measureText), без отдельного layout.
 */

/** Цвет в линейном rgba 0…1. */
export interface ScalpingOrderbookWebGlRgba {
  /** R */
  r: number;
  /** G */
  g: number;
  /** B */
  b: number;
  /** A */
  a: number;
}

/** Ось-выровненный прямоугольник. */
export interface ScalpingOrderbookWebGlQuad {
  /** X CSS px */
  x: number;
  /** Y CSS px */
  y: number;
  /** Ширина */
  w: number;
  /** Высота */
  h: number;
  /** Цвет */
  color: ScalpingOrderbookWebGlRgba;
}

/** Эллипс / шарик ленты. */
export interface ScalpingOrderbookWebGlCircle {
  /** Центр X */
  x: number;
  /** Центр Y */
  y: number;
  /** Радиус по X */
  rx: number;
  /** Радиус по Y */
  ry: number;
  /** Цвет заливки */
  color: ScalpingOrderbookWebGlRgba;
}

/** Сцена для одного кадра. */
export interface ScalpingOrderbookWebGlScene {
  /** CSS-ширина */
  width: number;
  /** CSS-высота */
  height: number;
  /** devicePixelRatio */
  dpr: number;
  /** Цвет очистки (фон) */
  clearColor: ScalpingOrderbookWebGlRgba;
  /** Прямоугольники */
  quads: readonly ScalpingOrderbookWebGlQuad[];
  /** Шарики ленты */
  circles: readonly ScalpingOrderbookWebGlCircle[];
  /** Клип шариков (лента); null — без scissor */
  circleClip?: ScalpingOrderbookWebGlClipRect | null;
}

/** Клип в CSS px (для scissor ленты). */
export interface ScalpingOrderbookWebGlClipRect {
  /** X */
  x: number;
  /** Y */
  y: number;
  /** Ширина */
  w: number;
  /** Высота */
  h: number;
}

/**
 * Приёмник непрозрачной геометрии из Canvas-draw (те же координаты, что fillRect/ellipse).
 */
export interface ScalpingOrderbookGeometrySink {
  /** Прямоугольник */
  pushQuad(x: number, y: number, w: number, h: number, cssColor: string): void;
  /** Эллипс / круг */
  pushCircle(x: number, y: number, rx: number, ry: number, cssColor: string): void;
  /** Клип для шариков ленты (WebGL scissor) */
  setCircleClip?(x: number, y: number, w: number, h: number): void;
}

/** Экземпляр WebGL-рендерера. */
export interface ScalpingOrderbookWebGlRenderer {
  /** Отрисовать сцену */
  draw(scene: ScalpingOrderbookWebGlScene): void;
  /** Освободить буферы / программу */
  destroy(): void;
  /** Жив ли контекст */
  isAlive(): boolean;
}

const VS_SOURCE = `
attribute vec2 a_pos;
attribute vec4 a_color;
attribute vec2 a_uv;
uniform vec2 u_resolution;
varying vec4 v_color;
varying vec2 v_uv;
void main() {
  vec2 zeroToOne = a_pos / u_resolution;
  vec2 clip = zeroToOne * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_color = a_color;
  v_uv = a_uv;
}
`;

const FS_SOURCE = `
precision mediump float;
varying vec4 v_color;
varying vec2 v_uv;
uniform float u_circle;
void main() {
  vec4 color = v_color;
  if (u_circle > 0.5) {
    vec2 p = v_uv * 2.0 - 1.0;
    float dist = length(p);
    float mask = 1.0 - smoothstep(0.92, 1.0, dist);
    if (mask <= 0.001) discard;
    color.a *= mask;
  }
  // premultiplied для контекста с premultipliedAlpha: true
  gl_FragColor = vec4(color.rgb * color.a, color.a);
}
`;

/**
 * Парсит CSS-цвет (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`) в rgba 0…1.
 */
export function parseScalpingOrderbookCssColor(
  css: string,
  fallback: ScalpingOrderbookWebGlRgba = { r: 0, g: 0, b: 0, a: 1 },
): ScalpingOrderbookWebGlRgba {
  const s = css.trim();
  if (!s) return { ...fallback };
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if ([r, g, b].every((n) => Number.isFinite(n))) {
        return { r: r / 255, g: g / 255, b: b / 255, a: 1 };
      }
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every((n) => Number.isFinite(n))) {
        return { r: r / 255, g: g / 255, b: b / 255, a };
      }
    }
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgba) {
    const r = Number(rgba[1]);
    const g = Number(rgba[2]);
    const b = Number(rgba[3]);
    const a = rgba[4] != null ? Number(rgba[4]) : 1;
    if ([r, g, b, a].every((n) => Number.isFinite(n))) {
      return {
        r: Math.min(255, r) / 255,
        g: Math.min(255, g) / 255,
        b: Math.min(255, b) / 255,
        a: Math.min(1, Math.max(0, a)),
      };
    }
  }
  return { ...fallback };
}

/**
 * Создаёт sink, пишущий в массивы сцены (CSS-цвета → rgba).
 */
export function createScalpingOrderbookGeometrySink(
  quads: ScalpingOrderbookWebGlQuad[],
  circles: ScalpingOrderbookWebGlCircle[],
  clipOut?: { current: ScalpingOrderbookWebGlClipRect | null },
): ScalpingOrderbookGeometrySink {
  return {
    pushQuad(x, y, w, h, cssColor) {
      if (!(w > 0) || !(h > 0)) return;
      quads.push({ x, y, w, h, color: parseScalpingOrderbookCssColor(cssColor) });
    },
    pushCircle(x, y, rx, ry, cssColor) {
      if (!(rx > 0) || !(ry > 0)) return;
      circles.push({ x, y, rx, ry, color: parseScalpingOrderbookCssColor(cssColor) });
    },
    setCircleClip(x, y, w, h) {
      if (!clipOut) return;
      if (!(w > 0) || !(h > 0)) {
        clipOut.current = null;
        return;
      }
      clipOut.current = { x, y, w, h };
    },
  };
}

/**
 * Создаёт WebGL-рендерер на canvas (webgl2 → webgl).
 * При неудаче возвращает null.
 */
export function createScalpingOrderbookWebGlRenderer(
  canvas: HTMLCanvasElement,
): ScalpingOrderbookWebGlRenderer | null {
  const gl =
    (canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    }) as WebGLRenderingContext | null) ||
    (canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    }) as WebGLRenderingContext | null);
  if (!gl) {
    console.warn('Скальперский стакан: WebGL недоступен, откат на Canvas 2D');
    return null;
  }

  const program = linkProgram(gl, VS_SOURCE, FS_SOURCE);
  if (!program) {
    console.warn('Скальперский стакан: не удалось слинковать WebGL-программу');
    return null;
  }

  const aPos = gl.getAttribLocation(program, 'a_pos');
  const aColor = gl.getAttribLocation(program, 'a_color');
  const aUv = gl.getAttribLocation(program, 'a_uv');
  const uResolution = gl.getUniformLocation(program, 'u_resolution');
  const uCircle = gl.getUniformLocation(program, 'u_circle');
  const buffer = gl.createBuffer();
  if (!buffer || aPos < 0 || aColor < 0 || aUv < 0 || !uResolution || !uCircle) {
    return null;
  }

  let destroyed = false;
  /** 8 floats на вершину: x y r g b a u v */
  const STRIDE = 8;

  const drawBatch = (verts: Float32Array, asCircle: boolean) => {
    if (destroyed || verts.length < STRIDE * 3) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, STRIDE * 4, 2 * 4);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, STRIDE * 4, 6 * 4);
    gl.uniform1f(uCircle, asCircle ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / STRIDE);
  };

  return {
    draw(scene) {
      if (destroyed) return;
      const { width, height, dpr, clearColor, quads, circles, circleClip } = scene;
      if (!(width > 0 && height > 0)) return;
      const bw = Math.max(1, Math.floor(width * dpr));
      const bh = Math.max(1, Math.floor(height * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      gl.viewport(0, 0, bw, bh);
      gl.disable(gl.SCISSOR_TEST);
      gl.enable(gl.BLEND);
      // Цвета в шейдере уже premultiplied
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(
        clearColor.r * clearColor.a,
        clearColor.g * clearColor.a,
        clearColor.b * clearColor.a,
        clearColor.a,
      );
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(uResolution, width, height);

      // Сначала шарики ленты (под клипом), затем стакан поверх — без bleed в книгу.
      if (circles.length > 0) {
        if (circleClip && circleClip.w > 0 && circleClip.h > 0) {
          const sx = Math.max(0, Math.floor(circleClip.x * dpr));
          const sy = Math.max(
            0,
            Math.floor((height - circleClip.y - circleClip.h) * dpr),
          );
          const sw = Math.min(bw - sx, Math.ceil(circleClip.w * dpr));
          const sh = Math.min(bh - sy, Math.ceil(circleClip.h * dpr));
          if (sw > 0 && sh > 0) {
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(sx, sy, sw, sh);
          }
        }
        drawBatch(packCircles(circles), true);
        gl.disable(gl.SCISSOR_TEST);
      }
      if (quads.length > 0) {
        drawBatch(packQuads(quads), false);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
    isAlive() {
      return !destroyed && !gl.isContextLost();
    },
  };
}

/**
 * Упаковывает quads в triangle list (2 треугольника на rect).
 */
function packQuads(quads: readonly ScalpingOrderbookWebGlQuad[]): Float32Array {
  const out = new Float32Array(quads.length * 6 * 8);
  let o = 0;
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i];
    const x0 = q.x;
    const y0 = q.y;
    const x1 = q.x + q.w;
    const y1 = q.y + q.h;
    const { r, g, b, a } = q.color;
    o = writeVert(out, o, x0, y0, r, g, b, a, 0, 0);
    o = writeVert(out, o, x1, y0, r, g, b, a, 1, 0);
    o = writeVert(out, o, x1, y1, r, g, b, a, 1, 1);
    o = writeVert(out, o, x0, y0, r, g, b, a, 0, 0);
    o = writeVert(out, o, x1, y1, r, g, b, a, 1, 1);
    o = writeVert(out, o, x0, y1, r, g, b, a, 0, 1);
  }
  return out;
}

/**
 * Упаковывает эллипсы как AABB-quads с UV для discard в FS.
 */
function packCircles(circles: readonly ScalpingOrderbookWebGlCircle[]): Float32Array {
  const out = new Float32Array(circles.length * 6 * 8);
  let o = 0;
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    const x0 = c.x - c.rx;
    const y0 = c.y - c.ry;
    const x1 = c.x + c.rx;
    const y1 = c.y + c.ry;
    const { r, g, b, a } = c.color;
    o = writeVert(out, o, x0, y0, r, g, b, a, 0, 0);
    o = writeVert(out, o, x1, y0, r, g, b, a, 1, 0);
    o = writeVert(out, o, x1, y1, r, g, b, a, 1, 1);
    o = writeVert(out, o, x0, y0, r, g, b, a, 0, 0);
    o = writeVert(out, o, x1, y1, r, g, b, a, 1, 1);
    o = writeVert(out, o, x0, y1, r, g, b, a, 0, 1);
  }
  return out;
}

function writeVert(
  out: Float32Array,
  o: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
  u: number,
  v: number,
): number {
  out[o++] = x;
  out[o++] = y;
  out[o++] = r;
  out[o++] = g;
  out[o++] = b;
  out[o++] = a;
  out[o++] = u;
  out[o++] = v;
  return o;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}
