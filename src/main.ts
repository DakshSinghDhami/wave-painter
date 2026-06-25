import './style.css';

// ─── Types ────────────────────────────────────────────────────────────────────
type WaveType = 'sine' | 'square' | 'triangle' | 'sawtooth';
type QualityTier = 'low' | 'medium' | 'high';

interface StrokePoint {
  x: number;
  y: number;
  time: number;
}

interface Stroke {
  points: StrokePoint[];
  color: string;
  waveType: WaveType;
  hue: number;
}

// ─── DOM ──────────────────────────────────────────────────────────────────────
const $ = (id: string) => document.getElementById(id)!;

const landing = $('landing');
const canvasScreen = $('canvas-screen');
const paintCanvas = $('paint-canvas') as HTMLCanvasElement;
const previewCanvas = $('preview-canvas') as HTMLCanvasElement;
const fpsMonitor = $('fps-monitor');

const startBtn = $('start-btn');
const backBtn = $('back-btn');
const undoBtn = $('undo-btn');
const clearBtn = $('clear-btn');
const pauseBtn = $('pause-btn');
const speedSlider = $('speed-slider') as HTMLInputElement;
const densitySlider = $('density-slider') as HTMLInputElement;

// ─── Quality ──────────────────────────────────────────────────────────────────
function detectQuality(): QualityTier {
  const mem = (navigator as any).deviceMemory;
  const cores = navigator.hardwareConcurrency || 4;
  const isMobile = /Mobi|Android|iPhone/i.test(navigator.userAgent);
  if (isMobile || (mem && mem <= 2) || cores <= 2) return 'low';
  if ((mem && mem <= 4) || cores <= 4) return 'medium';
  return 'high';
}
const quality = detectQuality();
let lowPerfMode = quality === 'low';

// FPS
let frameCount = 0, lastFpsCheck = performance.now(), currentFps = 60, fpsLowCounter = 0;
function updateFps() {
  frameCount++;
  const now = performance.now();
  if (now - lastFpsCheck >= 1000) {
    currentFps = Math.round(frameCount * 1000 / (now - lastFpsCheck));
    fpsMonitor.textContent = `${currentFps} FPS`;
    frameCount = 0; lastFpsCheck = now;
    if (currentFps < 20) {
      fpsLowCounter++;
      if (fpsLowCounter >= 3 && !lowPerfMode) { lowPerfMode = true; }
    } else if (currentFps > 30) { fpsLowCounter = 0; }
  }
  requestAnimationFrame(updateFps);
}
requestAnimationFrame(updateFps);

// ─── State ────────────────────────────────────────────────────────────────────
let strokes: Stroke[] = [];
let currentStroke: Stroke | null = null;
let isDrawing = false;
let paused = false;
let time = 0;

let currentColor = '#6c5ce7';
let currentHue = 260;
let currentWave: WaveType = 'sine';
let animId: number | null = null;

// ─── Canvas Setup ────────────────────────────────────────────────────────────
let paintCtx: CanvasRenderingContext2D;
let previewCtx: CanvasRenderingContext2D;
let canvasW = 600, canvasH = 400;

function setupPaintCanvas() {
  const container = paintCanvas.parentElement!;
  const rect = container.getBoundingClientRect();
  const dpr = lowPerfMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvasW = Math.floor(rect.width * dpr);
  canvasH = Math.floor(rect.height * dpr);
  paintCanvas.width = canvasW;
  paintCanvas.height = canvasH;
  paintCanvas.style.width = rect.width + 'px';
  paintCanvas.style.height = rect.height + 'px';
  paintCtx = paintCanvas.getContext('2d')!;
  // Disable image smoothing for low perf
  paintCtx.imageSmoothingEnabled = !lowPerfMode;
}

// ─── Preview (Landing animation) ─────────────────────────────────────────────
function drawPreview() {
  const c = previewCanvas;
  const w = c.width, h = c.height;
  const ctx = previewCtx;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#050508';
  ctx.fillRect(0, 0, w, h);

  const t = performance.now() / 1000;
  const colors = ['#6c5ce7', '#00d2a0', '#fdcb6e', '#e17055'];

  for (let i = 0; i < 3; i++) {
    const offset = i * 40 + 30;
    const freq = 2 + i * 0.5;
    const amp = 15 + i * 3;
    const speed = 1.5 + i * 0.3;

    ctx.beginPath();
    ctx.strokeStyle = colors[i];
    ctx.lineWidth = 2.5 - i * 0.3;
    ctx.globalAlpha = 0.7;

    for (let x = 0; x <= w; x += 2) {
      const y = h / 2 + offset - 50 + Math.sin(x * 0.03 * freq + t * speed) * amp
        + Math.sin(x * 0.01 * freq + t * speed * 0.7) * amp * 0.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  requestAnimationFrame(drawPreview);
}

// ─── Wave Functions ──────────────────────────────────────────────────────────
function waveFn(type: WaveType, x: number, t: number): number {
  switch (type) {
    case 'sine':
      return Math.sin(x + t);
    case 'square':
      return Math.sin(x + t) >= 0 ? 1 : -1;
    case 'triangle':
      return 2 * Math.abs(2 * ((x + t) / (Math.PI * 2) - Math.floor((x + t) / (Math.PI * 2) + 0.5))) - 1;
    case 'sawtooth':
      return 2 * (((x + t) / (Math.PI * 2)) - Math.floor((x + t) / (Math.PI * 2) + 0.5));
  }
}

// ─── Rendering ───────────────────────────────────────────────────────────────
let particleTrails: Array<{x: number; y: number; life: number; color: string}> = [];
let trailTimer = 0;

function renderStrokes(ctx: CanvasRenderingContext2D, t: number) {
  const w = canvasW, h = canvasH;
  ctx.clearRect(0, 0, w, h);

  // Background
  ctx.fillStyle = '#050508';
  ctx.fillRect(0, 0, w, h);

  if (strokes.length === 0) {
    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 30) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 30) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    return;
  }

  const speed = parseFloat(speedSlider.value);
  const density = parseFloat(densitySlider.value);

  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;

    const pts = stroke.points;
    const hue = stroke.hue;

    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];

      // Calculate wave parameters
      const segLen = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
      const steps = Math.max(2, Math.floor(segLen * density * 0.3));

      for (let s = 0; s < steps; s++) {
        const frac = s / steps;
        const x = p1.x + (p2.x - p1.x) * frac;
        const y_base = p1.y + (p2.y - p1.y) * frac;

        // Wave displacement
        const phase = x * 0.03 + p1.time * 0.5;
        const amp = 8 + segLen * 0.05;
        const waveOffset = waveFn(stroke.waveType, phase, t * speed) * amp;

        const y = y_base + waveOffset;

        // Color gradient along stroke
        const hueShift = (i / pts.length) * 60 + t * 20;
        const sat = 70 + Math.sin(t * 0.5 + i * 0.1) * 20;
        const lit = 50 + Math.sin(t * 0.3 + i * 0.15) * 10;
        ctx.fillStyle = `hsl(${(hue + hueShift) % 360}, ${sat}%, ${lit}%)`;

        const size = 2 + Math.abs(waveOffset) * 0.15;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1, size), 0, Math.PI * 2);
        ctx.fill();

        // Particle trail (reduced on low perf)
        if (!lowPerfMode && Math.random() < 0.03) {
          particleTrails.push({
            x: x + (Math.random() - 0.5) * 4,
            y: y + (Math.random() - 0.5) * 4,
            life: 1,
            color: `hsl(${(hue + hueShift) % 360}, 80%, 60%)`,
          });
        }
      }
    }

    // Draw connecting lines for wave feel
    ctx.beginPath();
    ctx.strokeStyle = `hsla(${hue}, 80%, 60%, 0.15)`;
    ctx.lineWidth = 1;

    let first = true;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const phase = p.x * 0.03 + p.time * 0.5;
      const amp = 8;
      const wy = p.y + waveFn(stroke.waveType, phase, t * speed) * amp;
      if (first) { ctx.moveTo(p.x, wy); first = false; }
      else ctx.lineTo(p.x, wy);
    }
    ctx.stroke();
  }

  // Particle trails
  if (!lowPerfMode) {
    for (let i = particleTrails.length - 1; i >= 0; i--) {
      const pt = particleTrails[i];
      pt.life -= 0.02;
      pt.y += Math.sin(t * 2 + pt.x * 0.1) * 0.3;
      if (pt.life <= 0) { particleTrails.splice(i, 1); continue; }
      ctx.globalAlpha = pt.life * 0.5;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.5 * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Trail cap
  if (particleTrails.length > (lowPerfMode ? 30 : 200)) {
    particleTrails.splice(0, particleTrails.length - (lowPerfMode ? 30 : 200));
  }
}

function animate() {
  if (paused) {
    animId = requestAnimationFrame(animate);
    return;
  }
  time += 0.016; // ~60fps step
  renderStrokes(paintCtx, time);
  animId = requestAnimationFrame(animate);
}

// ─── Drawing ──────────────────────────────────────────────────────────────────
function getCanvasPos(e: MouseEvent | Touch): { x: number; y: number } {
  const rect = paintCanvas.getBoundingClientRect();
  const scaleX = canvasW / rect.width;
  const scaleY = canvasH / rect.height;
  let clientX: number, clientY: number;
  if ('touches' in e) {
    clientX = e.clientX;
    clientY = e.clientY;
  } else {
    clientX = e.clientX;
    clientY = e.clientY;
  }
  return {
    x: Math.max(0, Math.min(canvasW, (clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(canvasH, (clientY - rect.top) * scaleY)),
  };
}

function startStroke(pos: { x: number; y: number }) {
  isDrawing = true;
  currentStroke = {
    points: [{ x: pos.x, y: pos.y, time: time }],
    color: currentColor,
    waveType: currentWave,
    hue: currentHue,
  };
}

function continueStroke(pos: { x: number; y: number }) {
  if (!isDrawing || !currentStroke) return;
  const last = currentStroke.points[currentStroke.points.length - 1];
  const dist = Math.sqrt((pos.x - last.x) ** 2 + (pos.y - last.y) ** 2);
  if (dist < 3) return; // skip tiny movements
  currentStroke.points.push({ x: pos.x, y: pos.y, time: time });
}

function endStroke() {
  if (isDrawing && currentStroke && currentStroke.points.length >= 2) {
    strokes.push(currentStroke);
    currentStroke = null;
  }
  isDrawing = false;
}

// ─── Event Handlers ──────────────────────────────────────────────────────────
function handlePointerDown(e: MouseEvent | TouchEvent) {
  e.preventDefault();
  const event = 'touches' in e ? e.touches[0] || (e as any).changedTouches[0] : e as MouseEvent;
  if (!event) return;
  startStroke(getCanvasPos(event));
}

function handlePointerMove(e: MouseEvent | TouchEvent) {
  e.preventDefault();
  const event = 'touches' in e ? e.touches[0] || (e as any).changedTouches[0] : e as MouseEvent;
  if (!event) return;
  if (isDrawing) {
    continueStroke(getCanvasPos(event));
  }
}

function handlePointerUp(e: Event) {
  e.preventDefault();
  endStroke();
}

// Mouse
paintCanvas.addEventListener('mousedown', handlePointerDown);
paintCanvas.addEventListener('mousemove', handlePointerMove);
paintCanvas.addEventListener('mouseup', handlePointerUp);
paintCanvas.addEventListener('mouseleave', handlePointerUp);

// Touch
paintCanvas.addEventListener('touchstart', handlePointerDown, { passive: false });
paintCanvas.addEventListener('touchmove', handlePointerMove, { passive: false });
paintCanvas.addEventListener('touchend', handlePointerUp, { passive: false });

// ─── Toolbar Actions ─────────────────────────────────────────────────────────
document.querySelectorAll('[data-wave]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-wave]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentWave = (btn as HTMLElement).dataset.wave as WaveType;
    // Update hue based on wave type
    switch (currentWave) {
      case 'sine': currentHue = 260; break;
      case 'square': currentHue = 180; break;
      case 'triangle': currentHue = 120; break;
      case 'sawtooth': currentHue = 0; break;
    }
  });
});

undoBtn.addEventListener('click', () => {
  strokes.pop();
  particleTrails = [];
});

clearBtn.addEventListener('click', () => {
  strokes = [];
  particleTrails = [];
});

pauseBtn.addEventListener('click', () => {
  paused = !paused;
  pauseBtn.textContent = paused ? '▶' : '⏸';
});

// ─── Screen Transitions ──────────────────────────────────────────────────────
startBtn.addEventListener('click', () => {
  landing.classList.remove('active');
  canvasScreen.classList.add('active');
  setupPaintCanvas();
  if (!animId) animate();
});

backBtn.addEventListener('click', () => {
  landing.classList.add('active');
  canvasScreen.classList.remove('active');
});

window.addEventListener('resize', () => {
  if (canvasScreen.classList.contains('active')) {
    setupPaintCanvas();
  }
});

// ─── Init ────────────────────────────────────────────────────────────────────
previewCtx = previewCanvas.getContext('2d')!;
drawPreview();
