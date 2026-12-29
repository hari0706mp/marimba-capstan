(() => {
  const canvas = document.getElementById("gameCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const WIDTH = canvas.width; // 960
  const HEIGHT = canvas.height; // 600

  const TARGET_FPS = 60;
  const FIXED_DT = 1 / TARGET_FPS;
  const MAX_FRAME_DT = 0.1;
  const MAX_STEPS_PER_FRAME = 5;

  const STATES = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    WIN: "WIN",
    LOSE: "LOSE",
  });

  const PALETTE = {
    stoneDeep: "#121719",
    stoneDark: "#1a2226",
    stoneMid: "#242e33",
    stoneLine: "rgba(92, 230, 224, 0.08)",
    tealDim: "#1f6f70",
    tealMain: "#2db3b0",
    tealBright: "#5ce6e0",
    textLight: "#d7e4e4",
    textMuted: "#8ca6a7",
    winAccent: "#5ce6a8",
    loseAccent: "#e06c75",
    panelBg: "rgba(18, 23, 25, 0.78)",
    // Clockmaker attic palette
    wallDeep: "#1b1613",
    wallMid: "#2a211b",
    wallWarm: "#3a2c22",
    panelDark: "#201915",
    panelShadow: "rgba(9, 6, 4, 0.65)",
    panelHighlight: "rgba(214, 168, 118, 0.14)",
    beamDark: "#2d1d13",
    beamMid: "#4d311f",
    beamWarm: "#6c452b",
    beamEdge: "rgba(232, 184, 128, 0.22)",
    brassDeep: "#4e391b",
    brassMid: "#8c6b32",
    brassBright: "#caa45c",
    brassHighlight: "rgba(245, 219, 158, 0.35)",
  };

  // Continuous background animation timer (keeps gears smoothly turning across states)
  let bgTime = 0;

  // Subtle interlocking brass gears tucked into the recessed attic wall bays
  const ATTIC_GEARS = [
    // Left bay cluster
    { x: 162, y: 248, r: 66, teeth: 18, spokes: 6, speed: 0.09, phase: 0.1, alpha: 0.22, hub: 14 },
    { x: 244, y: 318, r: 42, teeth: 12, spokes: 5, speed: -0.135, phase: 0.35, alpha: 0.2, hub: 9 },
    { x: 126, y: 368, r: 34, teeth: 10, spokes: 4, speed: -0.16, phase: 0.0, alpha: 0.16, hub: 7 },
    // Right bay cluster
    { x: 798, y: 256, r: 72, teeth: 20, spokes: 6, speed: -0.08, phase: 0.2, alpha: 0.22, hub: 15 },
    { x: 708, y: 332, r: 46, teeth: 12, spokes: 5, speed: 0.133, phase: 0.42, alpha: 0.2, hub: 10 },
    { x: 836, y: 388, r: 30, teeth: 10, spokes: 4, speed: 0.19, phase: 0.15, alpha: 0.16, hub: 7 },
    // Upper gable clockwork (behind tie-beam)
    { x: 480, y: 132, r: 86, teeth: 24, spokes: 8, speed: 0.055, phase: 0.0, alpha: 0.14, hub: 18 },
    { x: 374, y: 150, r: 38, teeth: 12, spokes: 5, speed: -0.11, phase: 0.28, alpha: 0.13, hub: 8 },
    { x: 586, y: 150, r: 38, teeth: 12, spokes: 5, speed: -0.11, phase: 0.12, alpha: 0.13, hub: 8 },
    // Lower recessed corner accents
    { x: 250, y: 515, r: 48, teeth: 14, spokes: 6, speed: 0.075, phase: 0.2, alpha: 0.12, hub: 10 },
    { x: 710, y: 515, r: 48, teeth: 14, spokes: 6, speed: -0.075, phase: 0.05, alpha: 0.12, hub: 10 },
  ];

  // Offscreen static backdrop caches: recessed wall behind gears, timber beams in front
  const wallCanvas = document.createElement("canvas");
  wallCanvas.width = WIDTH;
  wallCanvas.height = HEIGHT;
  const wCtx = wallCanvas.getContext("2d");

  const beamsCanvas = document.createElement("canvas");
  beamsCanvas.width = WIDTH;
  beamsCanvas.height = HEIGHT;
  const bCtx = beamsCanvas.getContext("2d");

  function drawWoodGrain(target, x, y, w, h, horizontal, lines, seedOffset) {
    target.save();
    target.beginPath();
    target.rect(x, y, w, h);
    target.clip();

    for (let i = 0; i < lines; i++) {
      const t = (i + 0.5) / lines;
      const wobble = Math.sin((i + seedOffset) * 1.7) * 3.5;
      target.strokeStyle =
        i % 3 === 0 ? "rgba(18, 10, 5, 0.28)" : "rgba(218, 168, 114, 0.08)";
      target.lineWidth = i % 4 === 0 ? 1.5 : 0.9;
      target.beginPath();
      if (horizontal) {
        const py = y + t * h;
        target.moveTo(x, py);
        target.bezierCurveTo(
          x + w * 0.33,
          py + wobble,
          x + w * 0.66,
          py - wobble,
          x + w,
          py + wobble * 0.5
        );
      } else {
        const px = x + t * w;
        target.moveTo(px, y);
        target.bezierCurveTo(
          px + wobble,
          y + h * 0.33,
          px - wobble,
          y + h * 0.66,
          px + wobble * 0.5,
          y + h
        );
      }
      target.stroke();
    }

    target.restore();
  }

  function drawRecessedPanel(target, x, y, w, h, radius) {
    target.save();

    // Outer carved molding recess
    target.fillStyle = PALETTE.panelDark;
    target.beginPath();
    target.roundRect(x, y, w, h, radius);
    target.fill();

    // Inner depth gradient
    const innerGrad = target.createLinearGradient(x, y, x, y + h);
    innerGrad.addColorStop(0, "rgba(10, 7, 5, 0.55)");
    innerGrad.addColorStop(0.28, "rgba(42, 32, 24, 0.16)");
    innerGrad.addColorStop(0.85, "rgba(32, 24, 18, 0.18)");
    innerGrad.addColorStop(1, "rgba(12, 8, 6, 0.42)");
    target.fillStyle = innerGrad;
    target.beginPath();
    target.roundRect(x, y, w, h, radius);
    target.fill();

    // Subtle vertical wood grain inside the recessed bay
    drawWoodGrain(target, x + 6, y + 6, w - 12, h - 12, false, Math.max(5, Math.floor(w / 28)), x * 0.1);

    // Inner dark shadow bevel (top & left)
    target.strokeStyle = PALETTE.panelShadow;
    target.lineWidth = 3;
    target.beginPath();
    target.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, radius);
    target.stroke();

    // Outer warm bevel catchlight (bottom & right rim)
    target.strokeStyle = PALETTE.panelHighlight;
    target.lineWidth = 1.2;
    target.beginPath();
    target.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, radius);
    target.stroke();

    // Inner carved pinstripe molding
    const inset = 10;
    if (w > inset * 3 && h > inset * 3) {
      target.strokeStyle = "rgba(196, 152, 102, 0.12)";
      target.lineWidth = 1;
      target.beginPath();
      target.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(2, radius - 3));
      target.stroke();

      // Tiny carved corner pegs/rosettes
      const corners = [
        [x + inset + 5, y + inset + 5],
        [x + w - inset - 5, y + inset + 5],
        [x + inset + 5, y + h - inset - 5],
        [x + w - inset - 5, y + h - inset - 5],
      ];
      target.fillStyle = "rgba(202, 164, 92, 0.22)";
      for (const [cx, cy] of corners) {
        target.beginPath();
        target.arc(cx, cy, 2, 0, Math.PI * 2);
        target.fill();
      }
    }

    target.restore();
  }

  function drawWoodBeamRect(target, x, y, w, h, horizontal) {
    target.save();

    // Cast shadow onto wall
    target.fillStyle = "rgba(5, 3, 2, 0.45)";
    if (horizontal) {
      target.fillRect(x, y + h, w, 10);
    } else {
      target.fillRect(x + (x < WIDTH / 2 ? w : -10), y, 10, h);
    }

    const grad = horizontal
      ? target.createLinearGradient(x, y, x, y + h)
      : target.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, PALETTE.beamWarm);
    grad.addColorStop(0.22, PALETTE.beamMid);
    grad.addColorStop(0.82, PALETTE.beamDark);
    grad.addColorStop(1, "#1e120b");

    target.fillStyle = grad;
    target.fillRect(x, y, w, h);

    drawWoodGrain(target, x, y, w, h, horizontal, horizontal ? 8 : 7, x + y);

    // Subtle carved edge highlight
    target.strokeStyle = PALETTE.beamEdge;
    target.lineWidth = 1;
    target.beginPath();
    if (horizontal) {
      target.moveTo(x, y + 1);
      target.lineTo(x + w, y + 1);
    } else {
      const edgeX = x < WIDTH / 2 ? x + w - 1 : x + 1;
      target.moveTo(edgeX, y);
      target.lineTo(edgeX, y + h);
    }
    target.stroke();

    // Dark border line
    target.strokeStyle = "rgba(10, 6, 4, 0.65)";
    target.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    target.restore();
  }

  function drawAngledRafter(target, x1, y1, x2, y2, thickness) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    target.save();
    target.translate(x1, y1);
    target.rotate(angle);

    // Drop shadow
    target.fillStyle = "rgba(5, 3, 2, 0.42)";
    target.fillRect(0, thickness / 2, len, 12);

    const grad = target.createLinearGradient(0, -thickness / 2, 0, thickness / 2);
    grad.addColorStop(0, PALETTE.beamWarm);
    grad.addColorStop(0.28, PALETTE.beamMid);
    grad.addColorStop(0.85, PALETTE.beamDark);
    grad.addColorStop(1, "#1b100a");

    target.fillStyle = grad;
    target.fillRect(0, -thickness / 2, len, thickness);

    drawWoodGrain(target, 0, -thickness / 2, len, thickness, true, 7, x1 * 0.2);

    target.strokeStyle = PALETTE.beamEdge;
    target.lineWidth = 1.2;
    target.beginPath();
    target.moveTo(0, -thickness / 2 + 1.5);
    target.lineTo(len, -thickness / 2 + 1.5);
    target.stroke();

    target.strokeStyle = "rgba(10, 6, 4, 0.7)";
    target.lineWidth = 1;
    target.strokeRect(0, -thickness / 2, len, thickness);

    target.restore();
  }

  function drawIronBracket(target, x, y, w, h) {
    target.save();
    target.fillStyle = "#1d2224";
    target.strokeStyle = "rgba(202, 164, 92, 0.25)";
    target.lineWidth = 1;
    target.beginPath();
    target.roundRect(x, y, w, h, 3);
    target.fill();
    target.stroke();

    // Brass rivets
    const rivets = [
      [x + 6, y + 6],
      [x + w - 6, y + 6],
      [x + 6, y + h - 6],
      [x + w - 6, y + h - 6],
    ];
    for (const [rx, ry] of rivets) {
      target.fillStyle = PALETTE.brassBright;
      target.beginPath();
      target.arc(rx, ry, 2.2, 0, Math.PI * 2);
      target.fill();
    }
    target.restore();
  }

  function buildBackdropCache() {
    if (!wCtx || !bCtx) return;

    // --- Layer 1: Warm dark attic wall & carved recessed panels (behind gears) ---
    const wallGrad = wCtx.createRadialGradient(
      WIDTH * 0.5,
      HEIGHT * 0.24,
      30,
      WIDTH * 0.5,
      HEIGHT * 0.48,
      WIDTH * 0.68
    );
    wallGrad.addColorStop(0, PALETTE.wallWarm);
    wallGrad.addColorStop(0.5, PALETTE.wallMid);
    wallGrad.addColorStop(1, PALETTE.wallDeep);
    wCtx.fillStyle = wallGrad;
    wCtx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle vertical wainscoting boards behind panels
    wCtx.strokeStyle = "rgba(12, 8, 5, 0.28)";
    wCtx.lineWidth = 1;
    for (let x = 32; x < WIDTH; x += 32) {
      wCtx.beginPath();
      wCtx.moveTo(x + 0.5, 0);
      wCtx.lineTo(x + 0.5, HEIGHT);
      wCtx.stroke();
    }

    // Upper gable bay
    drawRecessedPanel(wCtx, 232, 34, 496, 134, 6);
    // Main tall wall bays (left, center, right)
    drawRecessedPanel(wCtx, 68, 198, 224, 240, 6);
    drawRecessedPanel(wCtx, 314, 198, 332, 240, 6);
    drawRecessedPanel(wCtx, 668, 198, 224, 240, 6);
    // Lower wainscoting dado panels
    drawRecessedPanel(wCtx, 68, 466, 224, 102, 5);
    drawRecessedPanel(wCtx, 314, 466, 332, 102, 5);
    drawRecessedPanel(wCtx, 668, 466, 224, 102, 5);

    // --- Layer 2: Warm carved wood beams & iron brackets (in front of gears) ---
    // Carved chair rail ledge separating upper bays from lower wainscoting
    drawWoodBeamRect(bCtx, 42, 444, WIDTH - 84, 16, true);

    // Vertical timber posts framing the room
    drawWoodBeamRect(bCtx, 18, 0, 34, HEIGHT, false);
    drawWoodBeamRect(bCtx, WIDTH - 52, 0, 34, HEIGHT, false);

    // Horizontal attic tie-beam across the upper section
    drawWoodBeamRect(bCtx, 0, 168, WIDTH, 26, true);

    // Angled attic roof rafters
    drawAngledRafter(bCtx, -20, 195, 290, -16, 40);
    drawAngledRafter(bCtx, WIDTH + 20, 195, WIDTH - 290, -16, 40);

    // Iron straps with brass rivets at key timber joints
    drawIronBracket(bCtx, 22, 164, 26, 34);
    drawIronBracket(bCtx, WIDTH - 48, 164, 26, 34);
    drawIronBracket(bCtx, 292, 164, 22, 34);
    drawIronBracket(bCtx, 646, 164, 22, 34);
    drawIronBracket(bCtx, 22, 439, 26, 26);
    drawIronBracket(bCtx, WIDTH - 48, 439, 26, 26);

    // Soft warm vignette around the edges for depth
    const vignette = bCtx.createRadialGradient(
      WIDTH * 0.5,
      HEIGHT * 0.48,
      HEIGHT * 0.3,
      WIDTH * 0.5,
      HEIGHT * 0.5,
      WIDTH * 0.62
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(8, 6, 5, 0.52)");
    bCtx.fillStyle = vignette;
    bCtx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawBrassGear(gear, angle) {
    const { x, y, r, teeth, spokes, alpha, hub } = gear;
    const outerR = r + Math.max(5, r * 0.11);
    const rootR = r - Math.max(2, r * 0.04);
    const rimInnerR = r * 0.72;
    const step = (Math.PI * 2) / teeth;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;

    // Metallic brass radial fill
    const brassGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.2, hub * 0.4, 0, 0, outerR);
    brassGrad.addColorStop(0, PALETTE.brassBright);
    brassGrad.addColorStop(0.55, PALETTE.brassMid);
    brassGrad.addColorStop(1, PALETTE.brassDeep);

    // Outer toothed rim with hollow interior via evenodd fill rule
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = i * step;
      const a1 = a0 + step * 0.18;
      const a2 = a0 + step * 0.32;
      const a3 = a0 + step * 0.62;
      const a4 = a0 + step * 0.76;

      if (i === 0) {
        ctx.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      } else {
        ctx.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      }
      ctx.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
      ctx.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
    }
    ctx.closePath();

    // Inner rim cutout
    ctx.moveTo(rimInnerR, 0);
    ctx.arc(0, 0, rimInnerR, 0, Math.PI * 2, true);

    ctx.fillStyle = brassGrad;
    ctx.fill("evenodd");

    ctx.strokeStyle = PALETTE.brassHighlight;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Spokes
    const spokeWidth = Math.max(4, r * 0.11);
    ctx.fillStyle = brassGrad;
    for (let s = 0; s < spokes; s++) {
      ctx.save();
      ctx.rotate((s * Math.PI * 2) / spokes);
      ctx.fillRect(hub * 0.6, -spokeWidth / 2, rimInnerR - hub * 0.5, spokeWidth);
      ctx.restore();
    }

    // Center hub ring
    ctx.beginPath();
    ctx.arc(0, 0, hub, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.brassMid;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassHighlight;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Hollow axle hole
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(3, hub * 0.4), 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.panelDark;
    ctx.fill();

    ctx.restore();
  }

  buildBackdropCache();

  const CAPSTAN_CONFIG = Object.freeze({
    x: WIDTH / 2,
    y: 356,
    radius: 74,
    hitRadius: 108,
    spokeCount: 6,
    keyAccel: 7.5,
    maxSpeed: 5.2,
    damping: 4.5,
    clickImpulse: 2.6,
  });

  function createInitialState() {
    return {
      score: 0,
      targetScore: 100,
      elapsed: 0,
      stateElapsed: 0,
      timeLeft: 60,
      lastResult: "",
      pulse: 0,
      capstan: {
        x: CAPSTAN_CONFIG.x,
        y: CAPSTAN_CONFIG.y,
        angle: 0,
        angularVelocity: 0,
        clicks: 0,
        lastDirection: 0, // -1 CCW (left), +1 CW (right)
        hoverSide: 0, // -1 left half, +1 right half, 0 outside
        flashLeft: 0,
        flashRight: 0,
        ripples: [],
      },
    };
  }

  let currentState = STATES.MENU;
  let game = createInitialState();

  // Timing state for 60 FPS fixed-timestep accumulator
  let lastTimestamp = 0;
  let accumulator = 0;
  let frameCount = 0;
  let fpsTimer = 0;
  let currentFps = TARGET_FPS;

  // Input state (cleared reliably on state transitions and resets)
  const keysDown = new Set();
  const pointer = {
    x: -1,
    y: -1,
    inside: false,
    overCapstan: false,
  };

  function getCanvasCoords(event) {
    const rect = canvas.getBoundingClientRect();
    const styles = window.getComputedStyle(canvas);
    const borderLeft = parseFloat(styles.borderLeftWidth) || 0;
    const borderTop = parseFloat(styles.borderTopWidth) || 0;
    const borderRight = parseFloat(styles.borderRightWidth) || 0;
    const borderBottom = parseFloat(styles.borderBottomWidth) || 0;

    const innerWidth = rect.width - borderLeft - borderRight;
    const innerHeight = rect.height - borderTop - borderBottom;
    if (innerWidth <= 0 || innerHeight <= 0) {
      return { x: -1, y: -1, inside: false };
    }

    const x = ((event.clientX - rect.left - borderLeft) / innerWidth) * WIDTH;
    const y = ((event.clientY - rect.top - borderTop) / innerHeight) * HEIGHT;
    return {
      x,
      y,
      inside: x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT,
    };
  }

  function getCapstanHit(x, y) {
    const cap = game.capstan;
    const dx = x - cap.x;
    const dy = y - cap.y;
    const dist = Math.hypot(dx, dy);
    if (dist > CAPSTAN_CONFIG.hitRadius) return 0;
    return dx < 0 ? -1 : 1;
  }

  function clearInput() {
    keysDown.clear();
    pointer.overCapstan = false;
    game.capstan.hoverSide = 0;
    canvas.style.cursor = "default";
  }

  function resetTiming() {
    accumulator = 0;
    lastTimestamp = 0;
  }

  function resetGameState() {
    game = createInitialState();
    clearInput();
    resetTiming();
  }

  function setState(nextState) {
    if (!Object.values(STATES).includes(nextState)) return;

    currentState = nextState;
    game.stateElapsed = 0;
    clearInput();
    resetTiming();

    if (nextState === STATES.WIN) {
      game.lastResult = "VICTORY";
    } else if (nextState === STATES.LOSE) {
      game.lastResult = "DEFEAT";
    } else if (nextState === STATES.MENU) {
      game.lastResult = "";
    }
  }

  function startNewGame() {
    resetGameState();
    setState(STATES.PLAYING);
  }

  function triggerCapstanClick(side, clickX, clickY) {
    const cap = game.capstan;
    cap.clicks += 1;
    cap.lastDirection = side;
    cap.angularVelocity = Math.max(
      -CAPSTAN_CONFIG.maxSpeed,
      Math.min(
        CAPSTAN_CONFIG.maxSpeed,
        cap.angularVelocity + side * CAPSTAN_CONFIG.clickImpulse
      )
    );
    if (side < 0) {
      cap.flashLeft = 1;
    } else {
      cap.flashRight = 1;
    }

    cap.ripples.push({
      x: clickX,
      y: clickY,
      radius: 8,
      alpha: 0.9,
      side,
    });

    game.score = Math.min(game.targetScore, game.score + 5);
  }

  function isLeftHeld() {
    return keysDown.has("KeyA") || keysDown.has("ArrowLeft");
  }

  function isRightHeld() {
    return keysDown.has("KeyD") || keysDown.has("ArrowRight");
  }

  // Keyboard controls (ignore auto-repeat to prevent accidental state skipping)
  window.addEventListener("keydown", (event) => {
    const code = event.code;

    if (
      code === "Space" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      event.preventDefault();
    }

    if (event.repeat) return;
    keysDown.add(code);

    // Instant R restart from ANY state
    if (code === "KeyR") {
      startNewGame();
      return;
    }

    if (currentState === STATES.MENU) {
      if (code === "Enter" || code === "Space") {
        startNewGame();
      }
      return;
    }

    if (currentState === STATES.PLAYING) {
      if (code === "KeyW") {
        setState(STATES.WIN);
      } else if (code === "KeyL") {
        setState(STATES.LOSE);
      } else if (code === "Escape" || code === "KeyM") {
        resetGameState();
        setState(STATES.MENU);
      }
      return;
    }

    if (currentState === STATES.WIN || currentState === STATES.LOSE) {
      if (code === "Enter" || code === "Space") {
        startNewGame();
      } else if (code === "Escape" || code === "KeyM") {
        resetGameState();
        setState(STATES.MENU);
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    keysDown.delete(event.code);
  });

  // Clear held keys when the tab loses focus to avoid stuck inputs
  window.addEventListener("blur", () => {
    clearInput();
  });

  // Reset frame timer when returning to the tab
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      resetTiming();
    }
  });

  // Accurate mouse tracking for capstan hover states
  canvas.addEventListener("mousemove", (event) => {
    const coords = getCanvasCoords(event);
    pointer.x = coords.x;
    pointer.y = coords.y;
    pointer.inside = coords.inside;

    if (currentState === STATES.PLAYING && coords.inside) {
      const side = getCapstanHit(coords.x, coords.y);
      game.capstan.hoverSide = side;
      pointer.overCapstan = side !== 0;
      canvas.style.cursor = side !== 0 ? "pointer" : "default";
    } else {
      game.capstan.hoverSide = 0;
      pointer.overCapstan = false;
      canvas.style.cursor =
        currentState !== STATES.PLAYING && coords.inside ? "pointer" : "default";
    }
  });

  canvas.addEventListener("mouseleave", () => {
    pointer.inside = false;
    pointer.overCapstan = false;
    game.capstan.hoverSide = 0;
    canvas.style.cursor = "default";
  });

  // Accurate mouse click handling for starting/restarting and clicking the capstan
  canvas.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;

    const coords = getCanvasCoords(event);
    if (!coords.inside) return;

    pointer.x = coords.x;
    pointer.y = coords.y;
    pointer.inside = true;

    if (
      currentState === STATES.MENU ||
      currentState === STATES.WIN ||
      currentState === STATES.LOSE
    ) {
      startNewGame();
      return;
    }

    if (currentState === STATES.PLAYING) {
      const side = getCapstanHit(coords.x, coords.y);
      if (side !== 0) {
        triggerCapstanClick(side, coords.x, coords.y);
      }
    }
  });

  function fixedUpdate(dt) {
    bgTime += dt;
    game.stateElapsed += dt;
    game.pulse = 0.5 + 0.5 * Math.sin(game.stateElapsed * 2.4);

    if (currentState === STATES.PLAYING) {
      game.elapsed += dt;
      game.timeLeft = Math.max(0, game.timeLeft - dt);

      const cap = game.capstan;
      const moveDir = (isRightHeld() ? 1 : 0) - (isLeftHeld() ? 1 : 0);

      if (moveDir !== 0) {
        cap.lastDirection = moveDir;
        cap.angularVelocity += moveDir * CAPSTAN_CONFIG.keyAccel * dt;
        cap.angularVelocity = Math.max(
          -CAPSTAN_CONFIG.maxSpeed,
          Math.min(CAPSTAN_CONFIG.maxSpeed, cap.angularVelocity)
        );
      } else {
        // Exponential damping when no directional key is held
        const decay = Math.exp(-CAPSTAN_CONFIG.damping * dt);
        cap.angularVelocity *= decay;
        if (Math.abs(cap.angularVelocity) < 0.01) {
          cap.angularVelocity = 0;
        }
      }

      cap.angle += cap.angularVelocity * dt;
      cap.flashLeft = Math.max(0, cap.flashLeft - dt * 4);
      cap.flashRight = Math.max(0, cap.flashRight - dt * 4);

      for (let i = cap.ripples.length - 1; i >= 0; i--) {
        const ripple = cap.ripples[i];
        ripple.radius += 110 * dt;
        ripple.alpha -= 2.4 * dt;
        if (ripple.alpha <= 0) {
          cap.ripples.splice(i, 1);
        }
      }

      if (game.timeLeft <= 0) {
        setState(STATES.LOSE);
      } else if (game.score >= game.targetScore) {
        setState(STATES.WIN);
      }
    }
  }

  function drawBackground() {
    // 1. Recessed carved wall panels & wainscoting (behind the gears)
    ctx.drawImage(wallCanvas, 0, 0);

    // 2. Subtle rotating brass gears nestled inside the recessed bays
    for (const gear of ATTIC_GEARS) {
      drawBrassGear(gear, gear.phase + bgTime * gear.speed);
    }

    // 3. Warm wood beams, rafters, iron brackets, and depth vignette (in front of gears)
    ctx.drawImage(beamsCanvas, 0, 0);

    // 4. Soft warm overhead lantern glow wash
    const lanternGlow = ctx.createRadialGradient(
      WIDTH * 0.5,
      82,
      10,
      WIDTH * 0.5,
      180,
      460
    );
    lanternGlow.addColorStop(0, "rgba(235, 185, 118, 0.11)");
    lanternGlow.addColorStop(0.6, "rgba(202, 148, 86, 0.04)");
    lanternGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lanternGlow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // 5. Crisp outer teal accent line framing the playfield
    ctx.strokeStyle = "rgba(45, 179, 176, 0.22)";
    ctx.lineWidth = 1.25;
    ctx.strokeRect(12.5, 12.5, WIDTH - 25, HEIGHT - 25);
  }

  function drawHud() {
    ctx.save();
    ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = "top";

    // Top-left state badge
    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.tealBright;
    ctx.fillText(`STATE: ${currentState}`, 32, 28);

    // Top-right FPS readout
    ctx.textAlign = "right";
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(`${currentFps} FPS (60 Hz step)`, WIDTH - 32, 28);

    if (currentState === STATES.PLAYING) {
      const cap = game.capstan;
      const angleDeg = Math.round(((cap.angle * 180) / Math.PI) % 360);
      const normDeg = ((angleDeg % 360) + 360) % 360;

      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textLight;
      ctx.fillText(`SCORE: ${game.score} / ${game.targetScore}`, 32, 50);

      ctx.textAlign = "right";
      ctx.fillText(`TIME: ${game.timeLeft.toFixed(1)}s`, WIDTH - 32, 50);

      // Capstan angle & click diagnostics
      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(`ANGLE: ${normDeg}°   |   CLICKS: ${cap.clicks}`, 32, HEIGHT - 38);

      // Mapped canvas pointer coordinates
      ctx.textAlign = "right";
      const ptrText = pointer.inside
        ? `PTR: (${Math.round(pointer.x)}, ${Math.round(pointer.y)})`
        : "PTR: (--, --)";
      ctx.fillText(ptrText, WIDTH - 32, HEIGHT - 38);
    }

    ctx.restore();
  }

  function drawCenterPanel(accentColor, title, subtitle, hint) {
    const panelW = 520;
    const panelH = 220;
    const panelX = (WIDTH - panelW) / 2;
    const panelY = (HEIGHT - panelH) / 2;

    ctx.save();

    ctx.fillStyle = PALETTE.panelBg;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(panelX, panelY, panelW, panelH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Divider bar
    ctx.fillStyle = accentColor;
    ctx.fillRect(WIDTH / 2 - 48, panelY + 46, 96, 2);

    // Title
    ctx.font = '700 36px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = accentColor;
    ctx.fillText(title, WIDTH / 2, HEIGHT / 2 - 18);

    // Subtitle
    ctx.font = '400 16px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.textLight;
    ctx.fillText(subtitle, WIDTH / 2, HEIGHT / 2 + 24);

    // Pulsing action hint
    const hintAlpha = 0.55 + game.pulse * 0.45;
    ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = `rgba(140, 166, 167, ${hintAlpha})`;
    ctx.fillText(hint, WIDTH / 2, panelY + panelH - 34);

    ctx.restore();
  }

  function renderMenu() {
    drawCenterPanel(
      PALETTE.tealBright,
      "MARIMBA CAPSTAN",
      "60 FPS Fixed-Timestep Loop Ready",
      "Press ENTER / SPACE or Click to Start"
    );
  }

  function drawCapstan() {
    const cap = game.capstan;
    const { x, y } = cap;
    const r = CAPSTAN_CONFIG.radius;
    const hitR = CAPSTAN_CONFIG.hitRadius;

    ctx.save();

    // Subtle left/right interactive zone arcs when hovering or clicking
    if (cap.hoverSide < 0 || cap.flashLeft > 0 || isLeftHeld()) {
      ctx.beginPath();
      ctx.arc(x, y, hitR, Math.PI * 0.5, Math.PI * 1.5);
      ctx.strokeStyle = `rgba(92, 230, 224, ${Math.min(
        0.75,
        0.22 + cap.flashLeft * 0.45 + (isLeftHeld() ? 0.25 : 0)
      )})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (cap.hoverSide > 0 || cap.flashRight > 0 || isRightHeld()) {
      ctx.beginPath();
      ctx.arc(x, y, hitR, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.strokeStyle = `rgba(92, 230, 224, ${Math.min(
        0.75,
        0.22 + cap.flashRight * 0.45 + (isRightHeld() ? 0.25 : 0)
      )})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Outer dashed hit-ring guide
    ctx.beginPath();
    ctx.setLineDash([5, 6]);
    ctx.arc(x, y, hitR, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(92, 230, 224, 0.2)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating capstan assembly
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(cap.angle);

    // Shadow under capstan drum
    ctx.beginPath();
    ctx.arc(0, 4, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6, 4, 3, 0.5)";
    ctx.fill();

    // Spokes with rounded handles extending out to hitRadius
    for (let i = 0; i < CAPSTAN_CONFIG.spokeCount; i++) {
      const a = (i * Math.PI * 2) / CAPSTAN_CONFIG.spokeCount;
      ctx.save();
      ctx.rotate(a);

      // Spoke bar
      const barGrad = ctx.createLinearGradient(0, -6, 0, 6);
      barGrad.addColorStop(0, PALETTE.beamWarm);
      barGrad.addColorStop(0.5, PALETTE.beamMid);
      barGrad.addColorStop(1, PALETTE.beamDark);
      ctx.fillStyle = barGrad;
      ctx.fillRect(14, -5, hitR - 26, 10);
      ctx.strokeStyle = "rgba(232, 184, 128, 0.25)";
      ctx.lineWidth = 1;
      ctx.strokeRect(14, -5, hitR - 26, 10);

      // Brass/teal knob grip
      ctx.beginPath();
      ctx.arc(hitR - 10, 0, 9, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.tealMain : PALETTE.brassMid;
      ctx.fill();
      ctx.strokeStyle = i % 2 === 0 ? PALETTE.tealBright : PALETTE.brassBright;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.restore();
    }

    // Outer wooden drum rim
    const drumGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 12, 0, 0, r);
    drumGrad.addColorStop(0, "#5c3b24");
    drumGrad.addColorStop(0.6, "#3a2416");
    drumGrad.addColorStop(1, "#1e130c");
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = drumGrad;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassMid;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner teal inlay ring
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(92, 230, 224, 0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Directional index notch so rotation is unmistakably readable
    ctx.fillStyle = PALETTE.tealBright;
    ctx.beginPath();
    ctx.moveTo(0, -r + 6);
    ctx.lineTo(-7, -r + 20);
    ctx.lineTo(7, -r + 20);
    ctx.closePath();
    ctx.fill();

    // Brass center hub
    const hubGrad = ctx.createRadialGradient(-6, -6, 2, 0, 0, 24);
    hubGrad.addColorStop(0, PALETTE.brassBright);
    hubGrad.addColorStop(0.7, PALETTE.brassMid);
    hubGrad.addColorStop(1, PALETTE.brassDeep);
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassHighlight;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Center axle pin
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.panelDark;
    ctx.fill();

    ctx.restore();

    // Click coordinate ripples (drawn at exact mapped canvas coordinates)
    for (const ripple of cap.ripples) {
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(92, 230, 224, ${Math.max(0, ripple.alpha)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  }

  function renderPlaying() {
    drawCapstan();

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Subtle timer progress bar above the capstan
    const barW = 280;
    const barH = 6;
    const barX = (WIDTH - barW) / 2;
    const barY = 212;
    const progress = 1 - game.timeLeft / 60;

    ctx.fillStyle = "rgba(45, 179, 176, 0.16)";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = PALETTE.tealMain;
    ctx.fillRect(barX, barY, barW * progress, barH);

    // Side hints for CCW / CW
    ctx.font = '600 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = isLeftHeld() ? PALETTE.tealBright : PALETTE.textMuted;
    ctx.fillText("⟲ A / ←  (Click Left)", CAPSTAN_CONFIG.x - 196, CAPSTAN_CONFIG.y);

    ctx.fillStyle = isRightHeld() ? PALETTE.tealBright : PALETTE.textMuted;
    ctx.fillText("(Click Right)  D / → ⟳", CAPSTAN_CONFIG.x + 196, CAPSTAN_CONFIG.y);

    // Bottom control legend
    ctx.font = '400 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(
      "A / D or ← / →: Turn   |   Click Capstan: Pulse (+5)   |   R: Instant Restart   |   W/L: Win/Lose   |   ESC/M: Menu",
      WIDTH / 2,
      516
    );

    ctx.restore();
  }

  function renderWin() {
    drawCenterPanel(
      PALETTE.winAccent,
      "YOU WIN",
      `Score: ${game.score}   •   Time: ${game.elapsed.toFixed(1)}s`,
      "ENTER / SPACE / R or Click to Play Again   •   ESC / M: Menu"
    );
  }

  function renderLose() {
    drawCenterPanel(
      PALETTE.loseAccent,
      "YOU LOSE",
      `Score: ${game.score}   •   Time: ${game.elapsed.toFixed(1)}s`,
      "ENTER / SPACE / R or Click to Retry   •   ESC / M: Menu"
    );
  }

  function render() {
    drawBackground();

    switch (currentState) {
      case STATES.MENU:
        renderMenu();
        break;
      case STATES.PLAYING:
        renderPlaying();
        break;
      case STATES.WIN:
        renderWin();
        break;
      case STATES.LOSE:
        renderLose();
        break;
    }

    drawHud();
  }

  function loop(timestamp) {
    if (lastTimestamp === 0) {
      lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;

    const frameDt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);
    accumulator += frameDt;

    // Track actual rendered FPS once per second
    frameCount += 1;
    fpsTimer += frameDt;
    if (fpsTimer >= 1) {
      currentFps = Math.round(frameCount / fpsTimer);
      frameCount = 0;
      fpsTimer = 0;
    }

    let steps = 0;
    while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      fixedUpdate(FIXED_DT);
      accumulator -= FIXED_DT;
      steps += 1;
    }

    // Drop excess backlog if the frame stalled beyond the step cap
    if (steps === MAX_STEPS_PER_FRAME) {
      accumulator = 0;
    }

    render();
    requestAnimationFrame(loop);
  }

  // Expose minimal read/control hooks for future game modules or debugging
  window.GameLoop = Object.freeze({
    STATES,
    getState: () => currentState,
    setState,
    reset: resetGameState,
    start: startNewGame,
  });

  requestAnimationFrame(loop);
})();
