/**
 * GRUDGE's Three.js stage.
 *
 * Three.js r188 is loaded from jsDelivr through the import map in index.html.
 * The board, furniture and chess pieces are procedural; Vex is the rigged RGNM
 * opponent attached by the controller.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BLACK, WHITE, fileOf, rankOf, squareToAlgebraic,
} from './rules.js';

const BOARD_Y = 0.181;
const MARK_Y = 0.1795;
const SQUARE_TOP = 0.176;
const FILES = 'abcdefgh';
const TAU = Math.PI * 2;


const PIECE_SCALE = { p: 1.13, n: 1.04, b: 1.0, r: 1.02, q: 1.0, k: 0.97 };
const PIECE_HEIGHT = { p: 0.67, n: 0.89, b: 1.05, r: 0.85, q: 1.2, k: 1.4 };

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * ((t - 1) ** 3) + c1 * ((t - 1) ** 2);
};

function seededRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeWoodTexture(base, light, dark, seed) {
  const rand = seededRandom(seed);
  return canvasTexture(256, 256, (ctx, w, h) => {
    const baseGradient = ctx.createLinearGradient(0, 0, w, h);
    baseGradient.addColorStop(0, light);
    baseGradient.addColorStop(0.45, base);
    baseGradient.addColorStop(1, dark);
    ctx.fillStyle = baseGradient;
    ctx.fillRect(0, 0, w, h);

    // Soft grain bands, then a scattering of very fine fibres.
    for (let i = 0; i < 38; i++) {
      const y = rand() * h;
      const amp = 4 + rand() * 13;
      const tilt = (rand() - 0.5) * 90;
      ctx.beginPath();
      ctx.moveTo(-10, y);
      ctx.bezierCurveTo(w * 0.3, y + amp + tilt * 0.2, w * 0.68, y - amp + tilt * 0.5, w + 10, y + tilt);
      ctx.strokeStyle = rand() > 0.46
        ? `rgba(255, 235, 200, ${0.025 + rand() * 0.055})`
        : `rgba(15, 8, 4, ${0.025 + rand() * 0.07})`;
      ctx.lineWidth = 0.6 + rand() * 3.2;
      ctx.stroke();
    }
    for (let i = 0; i < 240; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const length = 6 + rand() * 32;
      ctx.fillStyle = rand() > 0.5
        ? `rgba(255, 230, 190, ${0.018 + rand() * 0.035})`
        : `rgba(0, 0, 0, ${0.025 + rand() * 0.045})`;
      ctx.fillRect(x, y, length, 0.6 + rand() * 0.7);
    }
    // A subtle vignette keeps the bevels from looking flat.
    const vg = ctx.createRadialGradient(w * 0.45, h * 0.42, 10, w * 0.5, h * 0.5, w * 0.75);
    vg.addColorStop(0, 'rgba(255,255,255,0.04)');
    vg.addColorStop(1, 'rgba(0,0,0,0.14)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  });
}

function makeGlowTexture(inner = 'rgba(255,255,255,0.95)', mid = 'rgba(255,255,255,0.36)') {
  return canvasTexture(128, 128, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.28, mid);
    g.addColorStop(0.62, 'rgba(255,255,255,0.10)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
}

function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeSquareHighlightTexture(kind) {
  return canvasTexture(160, 160, (ctx, w) => {
    ctx.clearRect(0, 0, w, w);
    if (kind === 'selected' || kind === 'hover') {
      roundedPath(ctx, 12, 12, w - 24, w - 24, 24);
      ctx.fillStyle = kind === 'selected' ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.035)';
      ctx.fill();
      ctx.save();
      ctx.lineWidth = kind === 'selected' ? 9 : 6;
      ctx.strokeStyle = 'rgba(255,255,255,0.96)';
      ctx.shadowColor = 'rgba(255,255,255,0.82)';
      ctx.shadowBlur = 15;
      roundedPath(ctx, 14, 14, w - 28, w - 28, 23);
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'last') {
      const g = ctx.createRadialGradient(w / 2, w / 2, 6, w / 2, w / 2, w * 0.66);
      g.addColorStop(0, 'rgba(255,255,255,0.28)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.17)');
      g.addColorStop(1, 'rgba(255,255,255,0.09)');
      roundedPath(ctx, 10, 10, w - 20, w - 20, 22);
      ctx.fillStyle = g;
      ctx.fill();
    } else if (kind === 'check') {
      const g = ctx.createRadialGradient(w / 2, w / 2, 6, w / 2, w / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.46)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, w);
    } else if (kind === 'dot') {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = 'rgba(5,9,11,0.58)';
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 39, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      const g = ctx.createRadialGradient(w / 2 - 8, w / 2 - 10, 2, w / 2, w / 2, 29);
      g.addColorStop(0, 'rgba(255,248,224,1)');
      g.addColorStop(0.5, 'rgba(255,205,106,1)');
      g.addColorStop(1, 'rgba(222,138,45,1)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 28, 0, TAU);
      ctx.fill();
    } else if (kind === 'capture') {
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 9;
      ctx.strokeStyle = 'rgba(4,9,11,0.7)';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 52, 0, TAU);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,180,112,0.98)';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 52, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,241,210,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 59, 0, TAU);
      ctx.stroke();
    }
  });
}

function makeLabelTexture(text) {
  const texture = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.font = '700 74px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e2bb7b';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 5;
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
  texture.anisotropy = 8;
  return texture;
}

/* --------------------------- Piece geometry ----------------------------- */

const BASE_PROFILE = [
  [0, 0], [0.36, 0], [0.4, 0.022], [0.41, 0.058], [0.385, 0.095],
  [0.33, 0.126], [0.285, 0.15],
];

function lathePart(profile, segments = 42) {
  return new THREE.LatheGeometry(
    profile.map(([radius, y]) => new THREE.Vector2(radius, y)),
    segments,
  );
}

function spherePart(sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.SphereGeometry(1, 24, 16);
  g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function boxPart(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cylinderPart(rTop, rBottom, h, segments, x, y, z, rx = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, segments);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function torusPart(radius, tube, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, segments = 48) {
  const g = new THREE.TorusGeometry(radius, tube, 10, segments);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function mergeParts(parts) {
  const normalized = parts.map((geometry) => {
    const result = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    return result;
  });
  const merged = mergeGeometries(normalized, false);
  for (const geometry of new Set([...parts, ...normalized])) geometry.dispose();
  if (!merged) throw new Error('Could not merge a piece geometry');
  merged.computeBoundingSphere();
  return merged;
}

function knightHeadGeometry() {
  const shape = new THREE.Shape();
  // A left-facing horse head, drawn as a single flowing silhouette.
  shape.moveTo(-0.12, 0.2);
  shape.quadraticCurveTo(-0.24, 0.3, -0.2, 0.42);
  shape.lineTo(-0.45, 0.41);
  shape.quadraticCurveTo(-0.54, 0.42, -0.53, 0.49);
  shape.quadraticCurveTo(-0.52, 0.56, -0.42, 0.58);
  shape.quadraticCurveTo(-0.29, 0.62, -0.2, 0.68);
  shape.lineTo(-0.13, 0.86);
  shape.lineTo(-0.04, 0.73);
  shape.lineTo(0.075, 0.88);
  shape.quadraticCurveTo(0.22, 0.66, 0.22, 0.46);
  shape.quadraticCurveTo(0.21, 0.31, 0.11, 0.2);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24, steps: 1, curveSegments: 12,
    bevelEnabled: true, bevelThickness: 0.038, bevelSize: 0.038, bevelSegments: 3,
  });
  g.translate(0, 0, -0.12);
  return g;
}

function buildPieceGeometry(type) {
  const body = [];
  const accent = [];
  const addBase = (base = BASE_PROFILE) => {
    body.push(lathePart(base));
    accent.push(torusPart(0.35, 0.019, 0, 0.112, 0));
  };

  if (type === 'p') {
    addBase();
    body.push(lathePart([
      ...BASE_PROFILE,
      [0.235, 0.188], [0.17, 0.235], [0.135, 0.31], [0.122, 0.385], [0.145, 0.425],
      [0.185, 0.45], [0.2, 0.495], [0.19, 0.545], [0.163, 0.585], [0.105, 0.62],
      [0.04, 0.64], [0, 0.644],
    ]));
  } else if (type === 'r') {
    addBase([...BASE_PROFILE, [0.235, 0.188], [0.18, 0.235], [0.16, 0.33], [0.155, 0.48],
      [0.18, 0.52], [0.228, 0.548], [0.25, 0.59], [0.25, 0.705], [0.232, 0.727],
      [0.19, 0.727], [0.19, 0.635], [0, 0.635]]);
    for (let i = 0; i < 8; i++) {
      const g = new THREE.BoxGeometry(0.128, 0.15, 0.108);
      g.translate(0, 0.777, 0.202);
      g.rotateY((i / 8) * TAU + Math.PI / 8);
      body.push(g);
    }
    accent.push(torusPart(0.252, 0.016, 0, 0.724, 0));
  } else if (type === 'n') {
    addBase([...BASE_PROFILE, [0.238, 0.188], [0.185, 0.25], [0.175, 0.34], [0.195, 0.405],
      [0.235, 0.445]]);
    body.push(knightHeadGeometry());
    accent.push(spherePart(0.05, 0.05, 0.028, -0.168, 0.568, 0.144));
    accent.push(spherePart(0.05, 0.05, 0.028, -0.168, 0.568, -0.144));
    // A tiny gold mane ridge gives the knight a readable silhouette at distance.
    for (let i = 0; i < 3; i++) {
      body.push(spherePart(0.058, 0.105, 0.12, 0.166 + i * 0.012, 0.49 + i * 0.09, 0, 0, 0, -0.22));
    }
  } else if (type === 'b') {
    addBase([...BASE_PROFILE, [0.238, 0.188], [0.175, 0.245], [0.138, 0.36], [0.128, 0.49],
      [0.16, 0.548], [0.21, 0.57], [0.165, 0.612], [0.118, 0.665], [0.116, 0.725],
      [0.168, 0.775], [0.203, 0.84], [0.175, 0.917], [0.11, 0.99], [0.052, 1.035], [0, 1.05]]);
    accent.push(torusPart(0.158, 0.019, 0, 0.572, 0));
    accent.push(spherePart(0.043, 0.043, 0.043, 0, 1.07, 0));
    // The traditional mitre cut, in gold.
    accent.push(boxPart(0.03, 0.16, 0.03, 0.086, 0.86, 0.128, 0, 0, -0.62));
  } else if (type === 'q') {
    addBase([...BASE_PROFILE, [0.242, 0.188], [0.178, 0.248], [0.137, 0.38], [0.123, 0.53],
      [0.15, 0.61], [0.205, 0.655], [0.155, 0.705], [0.115, 0.77], [0.123, 0.845],
      [0.16, 0.895], [0.205, 0.92], [0.145, 0.94], [0, 0.94]]);
    body.push(cylinderPart(0.252, 0.15, 0.185, 48, 0, 0.992, 0));
    accent.push(torusPart(0.158, 0.02, 0, 0.917, 0));
    accent.push(torusPart(0.252, 0.016, 0, 1.084, 0));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const radius = 0.252;
      const size = i % 2 === 0 ? 0.057 : 0.045;
      body.push(spherePart(size, size, size, Math.cos(a) * radius, 1.108, Math.sin(a) * radius));
    }
    accent.push(spherePart(0.064, 0.064, 0.064, 0, 1.147, 0));
  } else if (type === 'k') {
    addBase([...BASE_PROFILE, [0.248, 0.188], [0.183, 0.25], [0.143, 0.38], [0.13, 0.54],
      [0.16, 0.63], [0.215, 0.675], [0.163, 0.73], [0.125, 0.79], [0.13, 0.86],
      [0.168, 0.92], [0.21, 0.97], [0.158, 1.0], [0, 1.0]]);
    body.push(cylinderPart(0.252, 0.16, 0.18, 48, 0, 1.06, 0));
    accent.push(torusPart(0.165, 0.02, 0, 0.972, 0));
    accent.push(torusPart(0.252, 0.018, 0, 1.152, 0));
    accent.push(cylinderPart(0.212, 0.212, 0.04, 40, 0, 1.173, 0));
    accent.push(boxPart(0.062, 0.235, 0.062, 0, 1.31, 0));
    accent.push(boxPart(0.182, 0.062, 0.062, 0, 1.332, 0));
  }

  return { body: mergeParts(body), accent: mergeParts(accent) };
}

/* ---------------------------- Main scene -------------------------------- */

export class GrudgeScene {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.pieces = new Map();
    this.animations = [];
    this.mode = 'opening';
    this.mood = 'idle';
    this.moodSince = performance.now();
    this.thinking = false;
    this.talking = false;
    this.voiceLevel = null;
    this.highlight = { selected: null, targets: [], lastMove: null, check: null };
    this.hoverSq = null;
    this.pointerNdc = new THREE.Vector2(0, 0);
    this.pointerParallax = new THREE.Vector2(0, 0);
    this.pointerSmooth = new THREE.Vector2(0, 0);
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.raycaster = new THREE.Raycaster();
    this.cameraReady = false;
    this.cameraMode = 'opening';
    this.cameraTargets = { opening: null, game: null };
    this.cameraNow = { target: new THREE.Vector3(), distance: 16 };
    this.cameraDirection = new THREE.Vector3(0, 0.79, 0.74).normalize();
    this.clockLast = performance.now();
    this.readyPromise = new Promise((resolve) => { this.resolveReady = resolve; });
    this.readyResolved = false;
    this._frame = this._frame.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onClick = this._onClick.bind(this);
    this._onResize = this._onResize.bind(this);

    this.initRenderer();
    this.build();
    this.bindEvents();
    this.resize();
    this.renderer.setAnimationLoop(this._frame);
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor('#060a0d', 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060a0d');
    this.scene.fog = new THREE.FogExp2('#060a0d', 0.032);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 55);
  }

  build() {
    this.buildEnvironment();
    this.buildMaterials();
    this.buildLights();
    this.buildStage();
    this.buildBoard();
    this.buildPieceGeometry();
    this.buildAtmosphere();
    this.buildHighlights();
    this.buildFitPoints();
  }

  buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(room, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.52;
    room.dispose?.();
    pmrem.dispose();
  }

  buildMaterials() {
    this.textures = {
      lightWood: makeWoodTexture('#bfa47c', '#d6bc94', '#9f8260', 0x11a4),
      darkWood: makeWoodTexture('#38281f', '#4b362b', '#211612', 0x22b5),
      glow: makeGlowTexture(),
      haloWarm: canvasTexture(256, 256, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(255,184,92,0.92)');
        g.addColorStop(0.26, 'rgba(255,130,54,0.55)');
        g.addColorStop(0.56, 'rgba(168,55,24,0.2)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
      }),
      haloCool: canvasTexture(256, 256, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(86,197,213,0.55)');
        g.addColorStop(0.38, 'rgba(27,113,135,0.2)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
      }),
      dot: makeSquareHighlightTexture('dot'),
      capture: makeSquareHighlightTexture('capture'),
      selected: makeSquareHighlightTexture('selected'),
      hover: makeSquareHighlightTexture('hover'),
      last: makeSquareHighlightTexture('last'),
      check: makeSquareHighlightTexture('check'),
    };
    this.textures.lightWood.anisotropy = 8;
    this.textures.darkWood.anisotropy = 8;

    this.materials = {
      ivory: new THREE.MeshPhysicalMaterial({
        color: 0xe9dec8, roughness: 0.27, metalness: 0.025, clearcoat: 0.8,
        clearcoatRoughness: 0.18, sheen: 0.22, sheenColor: new THREE.Color(0xffeacb),
        envMapIntensity: 0.8,
      }),
      obsidian: new THREE.MeshPhysicalMaterial({
        color: 0x0b1116, roughness: 0.22, metalness: 0.3, clearcoat: 0.95,
        clearcoatRoughness: 0.12, sheen: 0.34, sheenColor: new THREE.Color(0x245261),
        envMapIntensity: 0.95,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: 0xc99649, roughness: 0.25, metalness: 0.9, envMapIntensity: 1.1,
      }),
      goldDark: new THREE.MeshStandardMaterial({
        color: 0x94632b, roughness: 0.3, metalness: 0.88, envMapIntensity: 1.0,
      }),
      lightSquare: new THREE.MeshPhysicalMaterial({
        map: this.textures.lightWood, color: 0xffffff, roughness: 0.5, metalness: 0.02,
        clearcoat: 0.3, clearcoatRoughness: 0.52, envMapIntensity: 0.4,
      }),
      darkSquare: new THREE.MeshPhysicalMaterial({
        map: this.textures.darkWood, color: 0xffffff, roughness: 0.44, metalness: 0.06,
        clearcoat: 0.42, clearcoatRoughness: 0.42, envMapIntensity: 0.5,
      }),
      frame: new THREE.MeshPhysicalMaterial({
        color: 0x1b1410, roughness: 0.28, metalness: 0.28, clearcoat: 0.74,
        clearcoatRoughness: 0.22, envMapIntensity: 0.8,
      }),
      dais: new THREE.MeshStandardMaterial({
        color: 0x11191e, roughness: 0.3, metalness: 0.62, envMapIntensity: 1.0,
      }),
      floor: new THREE.MeshStandardMaterial({
        color: 0x070b0e, roughness: 0.4, metalness: 0.6, envMapIntensity: 0.7,
      }),
    };
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x7fa6bc, 0x1c130e, 0.64));
    const key = new THREE.DirectionalLight(0xffe3bd, 2.6);
    key.position.set(-4.2, 9.5, 6.8);
    key.target.position.set(0, 0.1, -0.2);
    key.castShadow = true;
    const mobile = window.innerWidth < 900;
    key.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    key.shadow.camera.left = -6.5;
    key.shadow.camera.right = 6.5;
    key.shadow.camera.top = 6.5;
    key.shadow.camera.bottom = -6.5;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 30;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.026;
    key.shadow.radius = 3;
    this.scene.add(key, key.target);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0x4fbfd0, 1.05);
    rim.position.set(5.5, 5.2, -6.5);
    rim.target.position.set(1.2, 1.2, -1.5);
    this.scene.add(rim, rim.target);

    const frontFill = new THREE.PointLight(0xffd5a2, 19, 19, 2);
    frontFill.position.set(0.5, 5.0, 6.6);
    this.scene.add(frontFill);

    const warmPractical = new THREE.PointLight(0xff8b38, 44, 24, 2);
    warmPractical.position.set(-5.1, 3.5, -4.6);
    this.scene.add(warmPractical);

    const cyanPractical = new THREE.PointLight(0x2aa0bb, 26, 22, 2);
    cyanPractical.position.set(5.8, 3.1, -3.6);
    this.scene.add(cyanPractical);

  }

  buildStage() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), this.materials.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.54;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const daisGeo = new THREE.CylinderGeometry(7.15, 7.45, 0.5, 96, 1);
    const dais = new THREE.Mesh(daisGeo, this.materials.dais);
    dais.position.set(0, -0.275, 0);
    dais.receiveShadow = true;
    this.scene.add(dais);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(6.45, 0.018, 8, 180), this.materials.goldDark);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.set(0, -0.022, 0);
    this.scene.add(outerRing);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(6.1, 0.011, 8, 180), this.materials.goldDark);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.set(0, -0.02, 0);
    this.scene.add(innerRing);

    // Two pillars of the midnight club frame the far stage.
    for (const x of [-6.25, 6.25]) {
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.22, 6.2, 16),
        new THREE.MeshStandardMaterial({ color: 0x12181d, roughness: 0.32, metalness: 0.66 }),
      );
      column.position.set(x, 2.4, -6.4);
      this.scene.add(column);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 32), this.materials.goldDark);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.55, -6.4);
      this.scene.add(ring);
    }
  }

  buildBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    const base = new THREE.Mesh(
      new RoundedBoxGeometry(9.2, 0.24, 9.2, 4, 0.16),
      this.materials.frame,
    );
    base.position.y = 0;
    base.receiveShadow = true;
    base.castShadow = true;
    this.boardGroup.add(base);

    const squareGeo = new RoundedBoxGeometry(0.955, 0.06, 0.955, 3, 0.027);
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const light = (file + rank) % 2 !== 0;
        const mesh = new THREE.Mesh(squareGeo, light ? this.materials.lightSquare : this.materials.darkSquare);
        mesh.position.set(file - 3.5, 0.146, 3.5 - rank);
        mesh.receiveShadow = true;
        this.boardGroup.add(mesh);
      }
    }

    // Raised lacquer lip around the playing surface.
    const longBar = new RoundedBoxGeometry(9.2, 0.18, 0.54, 3, 0.07);
    const sideBar = new RoundedBoxGeometry(0.54, 0.18, 9.2, 3, 0.07);
    for (const z of [-4.27, 4.27]) {
      const bar = new THREE.Mesh(longBar, this.materials.frame);
      bar.position.set(0, 0.15, z);
      bar.castShadow = true;
      bar.receiveShadow = true;
      this.boardGroup.add(bar);
    }
    for (const x of [-4.27, 4.27]) {
      const bar = new THREE.Mesh(sideBar, this.materials.frame);
      bar.position.set(x, 0.15, 0);
      bar.castShadow = true;
      bar.receiveShadow = true;
      this.boardGroup.add(bar);
    }

    // Brass inlay lines and corner pins.
    const trimLong = new THREE.BoxGeometry(7.95, 0.014, 0.026);
    const trimSide = new THREE.BoxGeometry(0.026, 0.014, 7.95);
    for (const z of [-4.01, 4.01]) {
      const trim = new THREE.Mesh(trimLong, this.materials.gold);
      trim.position.set(0, 0.243, z);
      this.boardGroup.add(trim);
    }
    for (const x of [-4.01, 4.01]) {
      const trim = new THREE.Mesh(trimSide, this.materials.gold);
      trim.position.set(x, 0.243, 0);
      this.boardGroup.add(trim);
    }
    for (const x of [-4.27, 4.27]) for (const z of [-4.27, 4.27]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 24), this.materials.gold);
      pin.position.set(x, 0.246, z);
      this.boardGroup.add(pin);
    }

    // Fine coordinate labels on the near and left frame.
    const labelGeo = new THREE.PlaneGeometry(0.3, 0.3);
    labelGeo.rotateX(-Math.PI / 2);
    for (let file = 0; file < 8; file++) {
      const mat = new THREE.MeshBasicMaterial({
        map: makeLabelTexture(FILES[file]), transparent: true, depthWrite: false, toneMapped: false,
      });
      const label = new THREE.Mesh(labelGeo, mat);
      label.position.set(file - 3.5, 0.244, 4.27);
      this.boardGroup.add(label);
    }
    for (let rank = 0; rank < 8; rank++) {
      const mat = new THREE.MeshBasicMaterial({
        map: makeLabelTexture(String(rank + 1)), transparent: true, depthWrite: false, toneMapped: false,
      });
      const label = new THREE.Mesh(labelGeo, mat);
      label.position.set(-4.27, 0.244, 3.5 - rank);
      this.boardGroup.add(label);
    }

    // Invisible ray targets: one per square, a little above the board surface.
    this.hitMeshes = [];
    const hitGeo = new THREE.PlaneGeometry(1, 1);
    hitGeo.rotateX(-Math.PI / 2);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0, depthWrite: false, colorWrite: false,
    });
    for (let sq = 0; sq < 64; sq++) {
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.set(fileOf(sq) - 3.5, BOARD_Y, 3.5 - rankOf(sq));
      hit.userData.square = sq;
      hit.renderOrder = -2;
      this.hitMeshes.push(hit);
      this.boardGroup.add(hit);
    }

    this.pieceGroup = new THREE.Group();
    this.scene.add(this.pieceGroup);
  }

  buildPieceGeometry() {
    this.pieceGeometry = {};
    for (const type of ['p', 'n', 'b', 'r', 'q', 'k']) {
      this.pieceGeometry[type] = buildPieceGeometry(type);
    }
  }

  buildAtmosphere() {
    const makeHalo = (map, x, y, z, scale, opacity) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map, color: 0xffffff, transparent: true, opacity,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
      }));
      sprite.position.set(x, y, z);
      sprite.scale.set(scale, scale, 1);
      sprite.renderOrder = -10;
      this.scene.add(sprite);
      return sprite;
    };
    this.warmHalo = makeHalo(this.textures.haloWarm, 3.45, 3.92, -7.4, 7.2, 0.94);
    this.coolHalo = makeHalo(this.textures.haloCool, -5.3, 2.2, -7.6, 5.4, 0.76);
    this.sideWarmHalo = makeHalo(this.textures.haloWarm, -5.1, 2.7, -5.9, 2.5, 0.34);

    // Floating dust, backlit by the warm halo.
    const count = 150;
    const positions = new Float32Array(count * 3);
    const rand = seededRandom(0xfeed);
    this.dustBase = new Float32Array(count * 3);
    this.dustPhase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 15;
      const y = 0.2 + rand() * 6.8;
      const z = -6.8 + rand() * 11.8;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.dustBase[i * 3] = x;
      this.dustBase[i * 3 + 1] = y;
      this.dustBase[i * 3 + 2] = z;
      this.dustPhase[i] = rand() * TAU;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      map: this.textures.glow, color: 0xffd6a0, size: 0.052, sizeAttenuation: true,
      transparent: true, opacity: 0.46, depthWrite: false, blending: THREE.AdditiveBlending,
      toneMapped: false, fog: false,
    }));
    this.dust.renderOrder = 1;
    this.scene.add(this.dust);
  }

  buildHighlights() {
    const mkMat = (map, color, opacity = 1, blending = THREE.NormalBlending) =>
      new THREE.MeshBasicMaterial({
        map, color, transparent: true, opacity, depthWrite: false,
        toneMapped: false, blending, fog: false,
      });
    const flatGeo = new THREE.PlaneGeometry(0.99, 0.99);
    flatGeo.rotateX(-Math.PI / 2);
    const targetGeo = new THREE.PlaneGeometry(0.82, 0.82);
    targetGeo.rotateX(-Math.PI / 2);
    const captureGeo = new THREE.PlaneGeometry(1.02, 1.02);
    captureGeo.rotateX(-Math.PI / 2);
    const checkGeo = new THREE.PlaneGeometry(1.3, 1.3);
    checkGeo.rotateX(-Math.PI / 2);

    this.lastMoveMeshes = [0, 1].map(() => {
      const mesh = new THREE.Mesh(flatGeo, mkMat(this.textures.last, 0x62ccd7, 0.8));
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      return mesh;
    });
    this.selectedMesh = new THREE.Mesh(flatGeo, mkMat(this.textures.selected, 0xffc05c, 1));
    this.selectedMesh.visible = false;
    this.selectedMesh.renderOrder = 4;
    this.scene.add(this.selectedMesh);
    this.hoverMesh = new THREE.Mesh(flatGeo, mkMat(this.textures.hover, 0xffe5b5, 0.48));
    this.hoverMesh.visible = false;
    this.hoverMesh.renderOrder = 3;
    this.scene.add(this.hoverMesh);
    this.checkMesh = new THREE.Mesh(checkGeo, mkMat(this.textures.check, 0xff4d3d, 0.56, THREE.AdditiveBlending));
    this.checkMesh.visible = false;
    this.checkMesh.renderOrder = 3;
    this.scene.add(this.checkMesh);

    this.dotPool = [];
    this.ringPool = [];
    for (let i = 0; i < 32; i++) {
      const dot = new THREE.Mesh(targetGeo, mkMat(this.textures.dot, 0xffffff, 1));
      dot.visible = false;
      dot.renderOrder = 5;
      this.scene.add(dot);
      this.dotPool.push(dot);
      const ring = new THREE.Mesh(captureGeo, mkMat(this.textures.capture, 0xffffff, 1));
      ring.visible = false;
      ring.renderOrder = 5;
      this.scene.add(ring);
      this.ringPool.push(ring);
    }
  }

  buildFitPoints() {
    const points = [];
    for (const x of [-4.58, 4.58]) for (const z of [-4.58, 4.58]) {
      points.push(new THREE.Vector3(x, 0.22, z));
    }
    // A little of the dais at the front so the board never floats.
    points.push(new THREE.Vector3(0, 0.0, 5.15));
    points.push(new THREE.Vector3(-5.0, 0.0, 3.8));
    this.baseFitPoints = points;
    this.fitPoints = points;
  }

  /** Recompute the camera-fit points to include Vex's current size/position. */
  updateFitPoints() {
    const points = [...(this.baseFitPoints || [])];
    if (this.character?.group) {
      const group = this.character.group;
      const s = group.scale.x || 1;
      const h = (Number(this.character.height) || 1.72) * s;
      const x = group.position.x;
      const y = group.position.y;
      const z = group.position.z;
      // Shoulders, elbows, head top and the forward rim of the face.
      // Shoulders, head and the visible upper body (her legs are intentionally
      // cropped at the bottom of the stage, so they don't force a tiny board).
      points.push(
        new THREE.Vector3(x - 0.5 * s, y + h * 0.64, z + 0.16),
        new THREE.Vector3(x + 0.5 * s, y + h * 0.64, z + 0.16),
        new THREE.Vector3(x - 0.28 * s, y + h * 0.84, z + 0.22),
        new THREE.Vector3(x + 0.28 * s, y + h * 0.84, z + 0.22),
        new THREE.Vector3(x, y + h + 0.07, z + 0.06),
        new THREE.Vector3(x, y + h * 0.38, z + 0.4 * s),
      );
    }
    this.fitPoints = points;
  }

  recomputeCameraFits() {
    if (!this.width || !this.height) return;
    this.cameraTargets.opening = this.computeCameraFit(this.openingTargetX(), 'opening');
    this.cameraTargets.game = this.computeCameraFit(this.gameTargetX(), 'game');
    if (!this.cameraReady) {
      const goal = this.cameraTargets[this.cameraMode] || this.cameraTargets.game;
      this.cameraReady = true;
      this.cameraNow.target.copy(goal.target);
      this.cameraNow.distance = goal.distance;
    }
  }

  /**
   * Attach the single rigged RGNM actor (Vex, the Lab Scientist preset).
   * She stands behind the far-right of the board, facing the player.
   */
  attachCharacter(actor) {
    if (!actor?.group) return false;
    if (this.character === actor) return true;
    if (this.character) this.scene.remove(this.character.group);
    this.character = actor;
    this.characterHeight = Number(actor.height) || 1.72;
    actor.group.visible = true;
    actor.group.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        object.frustumCulled = false;
      }
    });
    this.scene.add(actor.group);
    actor.setAmbient?.('idle');
    actor.perform?.('wave', 1900);

    // A soft key from the player's side and a cool rim keep her face readable
    // against the darker studio while the board stays the brightest object.
    if (!this.characterKey) {
      this.characterKey = new THREE.SpotLight(0xffd9b4, 46, 24, 0.56, 0.78, 1.5);
      this.scene.add(this.characterKey, this.characterKey.target);
    }
    if (!this.characterRim) {
      this.characterRim = new THREE.SpotLight(0x70c9e2, 38, 24, 0.58, 0.72, 1.5);
      this.scene.add(this.characterRim, this.characterRim.target);
    }
    this.characterPose = {
      neck: actor.bones?.find((bone) => bone.name === 'Neck') || null,
      head: actor.bones?.find((bone) => bone.name === 'Head') || null,
      axis: new THREE.Vector3(1, 0, 0),
      quat: new THREE.Quaternion(),
    };
    this._placeCharacter();
    return true;
  }

  _placeCharacter() {
    if (!this.character?.group) {
      this.updateFitPoints();
      this.recomputeCameraFits();
      return;
    }
    const group = this.character.group;
    const width = this.width || window.innerWidth;
    const aspect = this.width && this.height ? this.width / this.height : 1;
    const narrow = width < 700 || aspect < 0.86;
    const worldHeight = narrow ? 4.7 : 5.8;
    const scale = worldHeight / this.characterHeight;
    const x = narrow ? 4.82 : 5.25;
    const y = narrow ? -1.78 : -2.12;
    const z = narrow ? 1.0 : 1.3;
    const topY = y + worldHeight;
    group.scale.setScalar(scale);
    group.position.set(x, y, z);
    group.rotation.set(-0.18, narrow ? -0.1 : -0.18, 0);

    if (this.characterKey) {
      this.characterKey.position.set(x + 2.4, topY + 1.45, z + 2.7);
      this.characterKey.target.position.set(x - 0.08, y + worldHeight * 0.8, z);
      this.characterKey.target.updateMatrixWorld(true);
    }
    if (this.characterRim) {
      this.characterRim.position.set(x - 2.4, topY + 0.7, z - 4.0);
      this.characterRim.target.position.set(x - 0.05, y + worldHeight * 0.78, z);
      this.characterRim.target.updateMatrixWorld(true);
    }
    if (this.warmHalo) {
      this.warmHalo.position.set(x + 0.08, topY - 0.8, -7.45);
      this.warmHalo.scale.set(8.6, 8.6, 1);
    }
    this.updateFitPoints();
    this.recomputeCameraFits();
  }

  /* -------------------------- Public controls --------------------------- */

  get ready() { return this.readyPromise; }

  setPointerFromEvent(event) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
  }

  squareAtPointer() {
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    return hits.length ? hits[0].object.userData.square : null;
  }

  _onPointerMove(event) {
    this.setPointerFromEvent(event);
    const sq = this.squareAtPointer();
    if (sq !== this.hoverSq) {
      this.hoverSq = sq;
      this.canvas.style.cursor = sq === null ? 'default' : 'pointer';
      this.refreshHover();
    }
  }

  _onPointerLeave() {
    this.pointerNdc.set(0, 0);
    this.hoverSq = null;
    this.canvas.style.cursor = 'default';
  }

  _onClick(event) {
    if (event.button !== 0) return;
    this.setPointerFromEvent(event);
    const sq = this.squareAtPointer();
    if (sq !== null && typeof this.callbacks.onSquare === 'function') this.callbacks.onSquare(sq);
  }

  _onResize() {
    this.resize();
  }

  bindEvents() {
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('click', this._onClick);
    window.addEventListener('resize', this._onResize);
    if (window.ResizeObserver) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const width = Math.max(1, Math.round(parent.clientWidth));
    const height = Math.max(1, Math.round(parent.clientHeight));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this._placeCharacter();
  }

  openingTargetX() {
    if (window.innerWidth < 1000) return this.gameTargetX();
    return 0.18;
  }

  gameTargetX() {
    if (!this.character) return 0.12;
    const width = this.width || window.innerWidth;
    const aspect = this.width && this.height ? this.width / this.height : 1;
    return width < 700 || aspect < 0.86 ? 0.74 : 1.03;
  }

  computeCameraFit(targetX, mode) {
    const target = new THREE.Vector3(targetX, 0.46, 0.06);
    const aspect = this.width / this.height || 1;
    const scratch = new THREE.PerspectiveCamera(32, aspect, 0.1, 55);
    const marginX = mode === 'opening' ? 0.95 : 0.945;
    const marginY = mode === 'opening' ? 0.94 : 0.94;
    let low = 5;
    let high = 38;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      scratch.position.copy(target).addScaledVector(this.cameraDirection, mid);
      scratch.lookAt(target);
      scratch.updateProjectionMatrix();
      scratch.updateMatrixWorld();
      let fits = true;
      for (const point of this.fitPoints) {
        const p = point.clone().project(scratch);
        if (Math.abs(p.x) > marginX || Math.abs(p.y) > marginY) { fits = false; break; }
      }
      if (fits) high = mid; else low = mid;
    }
    return { target, distance: high + 0.35 };
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (!this.cameraTargets[mode]) return;
    if (this.reducedMotion) {
      this.cameraNow.target.copy(this.cameraTargets[mode].target);
      this.cameraNow.distance = this.cameraTargets[mode].distance;
    }
  }

  /** Viewport coordinates of a square's centre — useful for input tests. */
  squareToScreen(sq) {
    this.camera.updateMatrixWorld();
    const rect = this.canvas.getBoundingClientRect();
    const point = this.squarePosition(sq, BOARD_Y).project(this.camera);
    return {
      x: rect.left + (point.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-point.y * 0.5 + 0.5) * rect.height,
      visible: point.z > -1 && point.z < 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1,
    };
  }

  createPiece(type, color) {
    const root = new THREE.Group();
    const geometry = this.pieceGeometry[type];
    const body = new THREE.Mesh(geometry.body, color === WHITE ? this.materials.ivory : this.materials.obsidian);
    body.castShadow = true;
    body.receiveShadow = false;
    const accent = new THREE.Mesh(geometry.accent, this.materials.gold);
    accent.castShadow = false;
    root.add(body, accent);
    const baseScale = PIECE_SCALE[type] || 1;
    root.scale.setScalar(baseScale);
    root.userData.baseScale = baseScale;
    root.userData.pieceType = type;
    root.userData.pieceColor = color;
    return root;
  }

  squarePosition(sq, y = BOARD_Y) {
    return new THREE.Vector3(fileOf(sq) - 3.5, y, 3.5 - rankOf(sq));
  }

  setPosition(state) {
    this.cancelAnimations();
    for (const root of this.pieces.values()) {
      if (root.parent) root.parent.remove(root);
    }
    this.pieces.clear();
    for (let sq = 0; sq < 64; sq++) {
      const piece = state.board[sq];
      if (!piece) continue;
      const root = this.createPiece(piece.type, piece.color);
      root.position.copy(this.squarePosition(sq));
      this.pieceGroup.add(root);
      this.pieces.set(sq, root);
    }
  }

  cancelAnimations() {
    if (!this.animations.length) return;
    const active = this.animations;
    this.animations = [];
    for (const animation of active) {
      if (animation.cleanup) animation.cleanup();
      animation.resolve(false);
    }
  }

  addAnimation(duration, onUpdate, cleanup) {
    return new Promise((resolve) => {
      this.animations.push({
        start: performance.now(), duration, onUpdate, cleanup, resolve,
      });
    });
  }

  animateRootTo(root, target, duration, lift = 0.2) {
    const start = root.position.clone();
    const baseScale = root.userData.baseScale || 1;
    root.userData.animating = true;
    return this.addAnimation(duration, (raw, eased) => {
      root.position.x = lerp(start.x, target.x, eased);
      root.position.z = lerp(start.z, target.z, eased);
      root.position.y = lerp(start.y, target.y, eased) + Math.sin(Math.PI * raw) * lift;
      root.scale.setScalar(baseScale * (1 + Math.sin(Math.PI * raw) * 0.045));
    }, () => {
      root.position.copy(target);
      root.scale.setScalar(baseScale);
      root.userData.animating = false;
    });
  }

  animateCapture(root) {
    if (!root) return Promise.resolve(false);
    const baseScale = root.userData.baseScale || 1;
    const baseY = root.position.y;
    root.userData.animating = true;
    return this.addAnimation(290, (raw, eased) => {
      const s = Math.max(0.001, 1 - easeOutCubic(clamp(raw * 1.35, 0, 1)));
      root.scale.setScalar(baseScale * s);
      root.position.y = baseY + Math.sin(Math.PI * raw) * 0.22;
      root.rotation.y = raw * 0.85;
    }, () => {
      if (root.parent) root.parent.remove(root);
      root.userData.animating = false;
    });
  }

  animateMove(move, options = {}) {
    const duration = options.duration ?? 400;
    const lift = options.lift ?? 0.2;
    const moving = this.pieces.get(move.from);
    if (!moving) return Promise.resolve(false);
    const tasks = [];

    // Remove or animate whatever currently occupies the destination square.
    const capturedSq = move.flag === 'ep'
      ? move.to - (move.color === WHITE ? 8 : -8)
      : (move.captured ? move.to : -1);
    if (capturedSq >= 0) {
      const captured = this.pieces.get(capturedSq);
      if (captured) {
        this.pieces.delete(capturedSq);
        tasks.push(this.animateCapture(captured));
      }
    } else if (this.pieces.has(move.to)) {
      // Safety net: never leave two avatars on one square.
      const stray = this.pieces.get(move.to);
      this.pieces.delete(move.to);
      tasks.push(this.animateCapture(stray));
    }
    this.pieces.delete(move.from);
    this.pieces.set(move.to, moving);

    if (move.flag === 'castleK' || move.flag === 'castleQ') {
      const rookFrom = move.flag === 'castleK' ? move.from + 3 : move.from - 4;
      const rookTo = move.flag === 'castleK' ? move.from + 1 : move.from - 1;
      const rook = this.pieces.get(rookFrom);
      if (rook) {
        this.pieces.delete(rookFrom);
        this.pieces.set(rookTo, rook);
        tasks.push(this.animateRootTo(rook, this.squarePosition(rookTo), duration * 0.95, lift * 0.8));
      }
    }

    const arrival = this.animateRootTo(moving, this.squarePosition(move.to), duration, lift);
    if (move.promotion) {
      const replace = arrival.then((completed) => {
        if (!completed) return false;
        if (moving.parent) moving.parent.remove(moving);
        const promoted = this.createPiece(move.promotion, move.color);
        promoted.position.copy(this.squarePosition(move.to));
        promoted.scale.setScalar(0.001);
        this.pieceGroup.add(promoted);
        this.pieces.set(move.to, promoted);
        const baseScale = promoted.userData.baseScale || 1;
        return this.addAnimation(280, (raw) => {
          promoted.scale.setScalar(baseScale * Math.max(0.001, easeOutBack(clamp(raw, 0, 1))));
          promoted.rotation.y = (1 - raw) * -0.7;
        }, () => {
          promoted.scale.setScalar(baseScale);
          promoted.rotation.y = 0;
        });
      });
      tasks.push(replace);
    } else {
      tasks.push(arrival);
    }
    return Promise.all(tasks).then(() => true);
  }

  setHighlights(highlight = {}) {
    this.highlight = {
      selected: highlight.selected ?? null,
      targets: highlight.targets || [],
      lastMove: highlight.lastMove || null,
      check: highlight.check ?? null,
    };
    const h = this.highlight;
    if (h.selected !== null) {
      this.selectedMesh.position.copy(this.squarePosition(h.selected, MARK_Y + 0.0008));
      this.selectedMesh.visible = true;
    } else {
      this.selectedMesh.visible = false;
    }
    if (h.lastMove) {
      this.lastMoveMeshes[0].position.copy(this.squarePosition(h.lastMove.from, MARK_Y));
      this.lastMoveMeshes[1].position.copy(this.squarePosition(h.lastMove.to, MARK_Y));
      this.lastMoveMeshes[0].visible = true;
      this.lastMoveMeshes[1].visible = true;
    } else {
      this.lastMoveMeshes[0].visible = false;
      this.lastMoveMeshes[1].visible = false;
    }
    if (h.check !== null) {
      this.checkMesh.position.copy(this.squarePosition(h.check, MARK_Y - 0.0002));
      this.checkMesh.visible = true;
    } else {
      this.checkMesh.visible = false;
    }
    let dotIndex = 0;
    let ringIndex = 0;
    for (const target of h.targets) {
      if (target.capture) {
        if (ringIndex >= this.ringPool.length) continue;
        const mesh = this.ringPool[ringIndex++];
        mesh.position.copy(this.squarePosition(target.to, MARK_Y + 0.0005));
        mesh.visible = true;
      } else {
        if (dotIndex >= this.dotPool.length) continue;
        const mesh = this.dotPool[dotIndex++];
        mesh.position.copy(this.squarePosition(target.to, MARK_Y + 0.0005));
        mesh.visible = true;
      }
    }
    for (let i = dotIndex; i < this.dotPool.length; i++) this.dotPool[i].visible = false;
    for (let i = ringIndex; i < this.ringPool.length; i++) this.ringPool[i].visible = false;
    this.refreshHover();
  }

  refreshHover() {
    const sq = this.hoverSq;
    if (sq === null || sq === this.highlight.selected) {
      this.hoverMesh.visible = false;
      return;
    }
    this.hoverMesh.position.copy(this.squarePosition(sq, MARK_Y + 0.0009));
    this.hoverMesh.visible = true;
  }

  setThinking(value) {
    const next = Boolean(value);
    if (next && !this.thinking && this.character) {
      this.character.perform?.('point', 1600);
    }
    this.thinking = next;
  }

  setTalking(value) {
    const next = Boolean(value);
    if (next === this.talking) return;
    this.talking = next;
    if (this.character) {
      if (next) this.character.beginSpeech?.(this.mood === 'aiWin' ? 'playful' : 'smug');
      else this.character.endSpeech?.();
    }
    if (!this.talking) this.voiceLevel = null;
  }

  /** Feed the Piper audio meter (0..1) so Vex's lips follow the actual volume. */
  setVoiceLevel(value) {
    this.voiceLevel = Number.isFinite(value) ? clamp(value, 0, 1) : null;
    if (this.character) this.character.setSpeechLevel?.(this.voiceLevel ?? 0);
  }

  setMood(mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    this.moodSince = performance.now();
    if (!this.character) return;
    if (mood === 'aiWin') this.character.perform?.('laugh', 4200);
    else if (mood === 'playerWin') this.character.perform?.('bow', 2400);
    else if (mood === 'draw') this.character.perform?.('thumbs_up', 1400);
    else this.character.playNow?.('idle');
  }

  /**
   * The chess camera looks down at the board, so Vex leans back a touch and
   * lifts her neck/head to meet the player's eyes. This is applied on top of
   * the RGNM idle clip and lip-sync morphs on every rendered frame.
   */
  _applyCharacterPose(now) {
    const pose = this.characterPose;
    if (!pose) return;
    const t = now / 1000;
    const baseLift = this.thinking ? -0.37 : -0.33;
    const nod = this.talking ? Math.sin(t * 6.2) * 0.02 : Math.sin(t * 0.8) * 0.008;
    if (pose.neck) {
      pose.axis.set(1, 0, 0);
      pose.quat.setFromAxisAngle(pose.axis, baseLift + Math.sin(t * 0.7) * 0.01);
      pose.neck.quaternion.multiply(pose.quat);
    }
    if (pose.head) {
      pose.axis.set(1, 0, 0);
      pose.quat.setFromAxisAngle(pose.axis, baseLift + nod + (this.thinking ? 0.045 : 0));
      pose.head.quaternion.multiply(pose.quat);
    }
  }

  /* ------------------------------- Loop --------------------------------- */

  _frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.clockLast) / 1000) || 0.016;
    this.clockLast = now;

    // Ease the camera towards the mode's fitted pose. Opening = hero. Game = board.
    const goal = this.cameraTargets[this.cameraMode] || this.cameraTargets.game;
    if (goal) {
      const camBlend = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 4.6);
      this.cameraNow.target.lerp(goal.target, camBlend);
      this.cameraNow.distance = lerp(this.cameraNow.distance, goal.distance, camBlend);
    }
    const parallaxTarget = this.reducedMotion ? new THREE.Vector2(0, 0) : this.pointerNdc;
    this.pointerSmooth.lerp(parallaxTarget, 1 - Math.exp(-dt * 4.2));
    this.pointerParallax.copy(this.pointerSmooth);
    const px = this.pointerParallax.x * 0.16;
    const py = this.pointerParallax.y * 0.1;
    const look = this.cameraNow.target.clone();
    look.x += px;
    look.y += py;
    this.camera.position.copy(this.cameraNow.target)
      .addScaledVector(this.cameraDirection, this.cameraNow.distance);
    this.camera.position.x += px;
    this.camera.position.y += py;
    this.camera.lookAt(look);

    const t = now / 1000;
    // Hover and check highlights get a gentle pulse, not a strobe.
    if (this.hoverMesh.visible) this.hoverMesh.material.opacity = 0.38 + Math.sin(t * 4.2) * 0.1;
    if (this.checkMesh.visible) this.checkMesh.material.opacity = 0.53 + Math.sin(t * 4.8) * 0.14;
    if (this.selectedMesh.visible) this.selectedMesh.material.opacity = 0.9 + Math.sin(t * 3.2) * 0.08;

    // Dust drifts lazily.
    const positions = this.dust.geometry.attributes.position.array;
    const dustCount = this.dustPhase.length;
    for (let i = 0; i < dustCount; i++) {
      const phase = this.dustPhase[i];
      positions[i * 3] = this.dustBase[i * 3] + Math.sin(t * 0.13 + phase) * 0.22;
      positions[i * 3 + 1] = this.dustBase[i * 3 + 1] + Math.sin(t * 0.22 + phase * 1.7) * 0.16;
      positions[i * 3 + 2] = this.dustBase[i * 3 + 2] + Math.cos(t * 0.11 + phase) * 0.16;
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
    this.dust.material.opacity = 0.37 + Math.sin(t * 0.6) * 0.07;

    if (this.character) {
      // Real Piper amplitude arrives through setVoiceLevel(). When voice is
      // muted we still give the mouth a small synthetic cadence for captions.
      if (this.talking && (this.voiceLevel === null || this.voiceLevel < 0.015)) {
        const cadence = 0.18 + 0.24 * (0.5 + 0.5 * Math.sin(t * 13.4 + Math.sin(t * 3.9)));
        this.character.setSpeechLevel?.(cadence);
      }
      this.character.update(now / 1000);
      this._applyCharacterPose(now);
    }

    // Animations run in insertion order. Resolve finished promises only after
    // the frame's work, so .then() continuations start their own animations on
    // the next loop instead of mutating this array while it is being traversed.
    if (this.animations.length) {
      const active = this.animations;
      this.animations = [];
      for (const animation of active) {
        const raw = clamp((now - animation.start) / animation.duration, 0, 1);
        animation.onUpdate(raw, easeInOutCubic(raw));
        if (raw >= 1) {
          if (animation.cleanup) animation.cleanup();
          animation.resolve(true);
        } else {
          this.animations.push(animation);
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
    if (!this.readyResolved) {
      this.readyResolved = true;
      this.resolveReady();
    }
  }
}
