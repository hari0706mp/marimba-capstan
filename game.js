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

  // Procedural Web Audio API sound engine (activated on first user gesture)
  const MUTE_BTN_RECT = Object.freeze({ x: WIDTH - 122, y: 72, w: 90, h: 24 });
  let hoverMuteBtn = false;

  const SoundEngine = (() => {
    let audioCtx = null;
    let masterGain = null;
    let noiseBuffer = null;
    let waterSource = null;
    let waterFilter = null;
    let waterGain = null;
    let muted = false;
    let unlocked = false;

    function createNoiseBuffer(context) {
      const length = context.sampleRate * 2;
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      // Soft pink-ish filtered noise for natural water & mallet attack
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.12) * 1.4));
      }
      return buffer;
    }

    function ensureWaterLoop() {
      if (!audioCtx || !noiseBuffer || waterSource) return;

      waterSource = audioCtx.createBufferSource();
      waterSource.buffer = noiseBuffer;
      waterSource.loop = true;

      waterFilter = audioCtx.createBiquadFilter();
      waterFilter.type = "bandpass";
      waterFilter.frequency.value = 340;
      waterFilter.Q.value = 1.1;

      waterGain = audioCtx.createGain();
      waterGain.gain.value = 0;

      waterSource.connect(waterFilter);
      waterFilter.connect(waterGain);
      waterGain.connect(masterGain);
      waterSource.start();
    }

    function unlock() {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        audioCtx = new AudioCtor();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = muted ? 0 : 0.72;
        masterGain.connect(audioCtx.destination);
        noiseBuffer = createNoiseBuffer(audioCtx);
      }

      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }

      ensureWaterLoop();
      unlocked = true;
    }

    function toggleMute() {
      if (!unlocked) unlock();
      muted = !muted;
      if (audioCtx && masterGain) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, audioCtx.currentTime, 0.025);
      }
      return muted;
    }

    // Wooden marimba mallet strike (harmonic rosewood tone + short wood attack transient)
    function playMallet(side, effectiveness, streak, isOffBeat) {
      if (!audioCtx || !unlocked || muted || audioCtx.state !== "running") return;

      const now = audioCtx.currentTime;
      const baseFreq = side < 0 ? 293.66 : 369.99; // D4 (left) / F#4 (right)
      const pentatonicBoost = Math.min(streak, 6) * 0.5;
      const pitch = baseFreq * Math.pow(2, pentatonicBoost / 12) * (isOffBeat ? 0.92 : 1);
      const gainLevel = Math.max(0.06, Math.min(0.32, 0.24 * effectiveness));

      // Fundamental warm woody tone
      const osc = audioCtx.createOscillator();
      const oscGain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.985, now + 0.26);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(gainLevel, now + 0.006);
      oscGain.gain.exponentialRampToValueAtTime(0.0008, now + (isOffBeat ? 0.14 : 0.34));

      osc.connect(oscGain);
      oscGain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.36);

      // 4th harmonic wooden overtone (subtle marimba shimmer)
      const overOsc = audioCtx.createOscillator();
      const overGain = audioCtx.createGain();
      overOsc.type = "sine";
      overOsc.frequency.setValueAtTime(pitch * 4, now);
      overGain.gain.setValueAtTime(0.001, now);
      overGain.gain.linearRampToValueAtTime(gainLevel * (isOffBeat ? 0.08 : 0.22), now + 0.004);
      overGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);
      overOsc.connect(overGain);
      overGain.connect(masterGain);
      overOsc.start(now);
      overOsc.stop(now + 0.1);

      // Mallet head noise transient
      if (noiseBuffer) {
        const nSrc = audioCtx.createBufferSource();
        nSrc.buffer = noiseBuffer;
        const nFilter = audioCtx.createBiquadFilter();
        nFilter.type = "bandpass";
        nFilter.frequency.value = isOffBeat ? 620 : 1280;
        nFilter.Q.value = 3.2;
        const nGain = audioCtx.createGain();
        nGain.gain.setValueAtTime(gainLevel * 0.42, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
        nSrc.connect(nFilter);
        nFilter.connect(nGain);
        nGain.connect(masterGain);
        nSrc.start(now);
        nSrc.stop(now + 0.04);
      }
    }

    // Metallic brass ratchet pawl click
    function playRatchet(side, intensity = 0.5) {
      if (!audioCtx || !unlocked || muted || audioCtx.state !== "running") return;

      const now = audioCtx.currentTime;
      const vol = Math.max(0.03, Math.min(0.18, 0.12 * intensity));

      const osc = audioCtx.createOscillator();
      const oscGain = audioCtx.createGain();
      osc.type = "square";
      const startFreq = side < 0 ? 1720 : 1980;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.028);

      const bp = audioCtx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2100;
      bp.Q.value = 3.5;

      oscGain.gain.setValueAtTime(vol, now);
      oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);

      osc.connect(bp);
      bp.connect(oscGain);
      oscGain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.04);
    }

    // Heavy muffled acoustic dampener collision thud
    function playMuffledCollision() {
      if (!audioCtx || !unlocked || muted || audioCtx.state !== "running") return;

      const now = audioCtx.currentTime;

      const thud = audioCtx.createOscillator();
      const lp = audioCtx.createBiquadFilter();
      const g = audioCtx.createGain();

      thud.type = "sine";
      thud.frequency.setValueAtTime(145, now);
      thud.frequency.exponentialRampToValueAtTime(52, now + 0.22);

      lp.type = "lowpass";
      lp.frequency.value = 240;

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      thud.connect(lp);
      lp.connect(g);
      g.connect(masterGain);
      thud.start(now);
      thud.stop(now + 0.26);

      if (noiseBuffer) {
        const nSrc = audioCtx.createBufferSource();
        nSrc.buffer = noiseBuffer;
        const nLp = audioCtx.createBiquadFilter();
        nLp.type = "lowpass";
        nLp.frequency.value = 300;
        const nGain = audioCtx.createGain();
        nGain.gain.setValueAtTime(0.18, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        nSrc.connect(nLp);
        nLp.connect(nGain);
        nGain.connect(masterGain);
        nSrc.start(now);
        nSrc.stop(now + 0.16);
      }
    }

    // Continuous water current ambient bed modulated by flood/ebb phase & barge speed
    function updateWaterAmbience(isPlaying, phase, forceMag, bargeSpeed) {
      if (!audioCtx || !waterGain || !waterFilter) return;
      const now = audioCtx.currentTime;

      if (!isPlaying || muted || audioCtx.state !== "running") {
        waterGain.gain.setTargetAtTime(0, now, 0.18);
        return;
      }

      const isFlood = phase === "FLOOD";
      const targetFreq = (isFlood ? 440 : 210) + Math.min(260, forceMag * 2.1 + bargeSpeed * 1.1);
      const targetGain = 0.032 + Math.min(0.068, forceMag * 0.0005 + bargeSpeed * 0.0003);

      waterFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
      waterGain.gain.setTargetAtTime(targetGain, now, 0.12);
    }

    // Simple warm chord on victory or low descending tone on defeat
    function playStateChime(nextState) {
      if (!audioCtx || !unlocked || muted || audioCtx.state !== "running") return;
      const now = audioCtx.currentTime;

      if (nextState === STATES.WIN) {
        const notes = [293.66, 369.99, 440.0, 587.33]; // D major arpeggio
        notes.forEach((freq, idx) => {
          const osc = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now + idx * 0.08);
          g.gain.setValueAtTime(0.001, now + idx * 0.08);
          g.gain.linearRampToValueAtTime(0.14, now + idx * 0.08 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.55);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now + idx * 0.08);
          osc.stop(now + idx * 0.08 + 0.6);
        });
      } else if (nextState === STATES.LOSE) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.48);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.55);
      }
    }

    return {
      unlock,
      toggleMute,
      isMuted: () => muted,
      isUnlocked: () => unlocked,
      playMallet,
      playRatchet,
      playMuffledCollision,
      playStateChime,
      updateWaterAmbience,
    };
  })();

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

  const CHANNEL_LAYOUT = Object.freeze({
    x: 396,
    y: 204,
    w: 168,
    h: 256,
    cx: WIDTH / 2,
    anchorY: 334,
    maxShift: 36,
  });

  const CAPSTAN_CONFIG = Object.freeze({
    leftX: 244,
    rightX: 716,
    y: 334,
    radius: 62,
    drumRadius: 48,
    hitRadius: 94,
    spokeCount: 6,
    ratchetTeeth: 16,
    keyAccel: 8.5,
    maxSpeed: 5.5,
    damping: 4.5,
    clickImpulse: 2.9,
    chainLinkSpacing: 14,
  });

  const MODES = Object.freeze({
    ARCADE: Object.freeze({
      id: "ARCADE",
      label: "ARCADE",
      timeLeft: 60,
      targetScore: 100,
      accent: "#5ce6e0",
      bg: "rgba(45, 179, 176, 0.24)",
      desc: "60s Timer  •  Target 100",
    }),
    HARD: Object.freeze({
      id: "HARD",
      label: "HARD",
      timeLeft: 42,
      targetScore: 150,
      accent: "#e8a85c",
      bg: "rgba(232, 168, 92, 0.24)",
      desc: "42s Timer  •  Target 150",
    }),
  });

  const LEVELS = Object.freeze([
    Object.freeze({
      id: 1,
      name: "The Millrace",
      acousticDampeners: false, // Level 1: no active off-beat acoustic dampeners
      timeBonus: 0,
      floodScale: 1.0,
      ebbScale: 1.0,
      impulseScale: 1.0,
      linearDragScale: 1.0,
      quadDragScale: 1.0,
      floodDurationScale: 1.0,
      ebbDurationScale: 1.0,
      rampRateScale: 1.0,
      goalYOffset: 0, // relative to CHANNEL_LAYOUT.y + 38
      failYOffset: 0, // relative to CHANNEL_LAYOUT.y + CHANNEL_LAYOUT.h - 14
      maxOffset: 30,
      gearSpeedScale: 1.0,
    }),
    Object.freeze({
      id: 2,
      name: "Abyssal Finale",
      acousticDampeners: true,
      timeBonus: -10,
      floodScale: 0.95,
      ebbScale: 1.6,
      impulseScale: 0.96,
      linearDragScale: 1.55, // stronger viscous water resistance
      quadDragScale: 1.85, // heavier turbulent hydrodynamic drag
      floodDurationScale: 0.48, // fast tide reversals between flood & ebb
      ebbDurationScale: 0.62,
      rampRateScale: 1.85, // sharper current snap during reversals
      goalYOffset: -8, // higher dock gate (longer climb)
      failYOffset: -18, // raised fail boundary (tighter rear margin)
      maxOffset: 20, // tighter lateral channel walls
      gearSpeedScale: 1.75, // faster stressed clockwork gears
    }),
  ]);

  // Subtle celebratory particles for the dedicated Level 2 final victory screen
  const VICTORY_SPARKS = Array.from({ length: 28 }, (_, i) => ({
    x: 160 + ((i * 97) % 640),
    y: 80 + ((i * 73) % 440),
    r: 1.5 + (i % 3) * 0.9,
    speedY: 16 + (i % 5) * 7,
    phase: i * 0.85,
    isTeal: i % 2 === 0,
  }));

  function getLevelBounds() {
    const lv = getActiveLevel();
    return {
      goalY: BARGE_CONFIG.goalY + lv.goalYOffset,
      failY: BARGE_CONFIG.failY + lv.failYOffset,
      maxOffset: lv.maxOffset,
    };
  }

  let currentLevelIndex = 0;

  function getActiveLevel() {
    return LEVELS[currentLevelIndex] || LEVELS[0];
  }

  const OVERLAY_LAYOUT = Object.freeze({
    panel: { x: 200, y: 120, w: 560, h: 360 },
    winNextBtn: { x: 256, y: 362, w: 212, h: 48 },
    winRestartBtn: { x: 492, y: 362, w: 212, h: 48 },
    loseRestartBtn: { x: 344, y: 362, w: 272, h: 48 },
    menuBtn: { x: 410, y: 422, w: 140, h: 32 },
  });

  const overlayUi = {
    hoverBtn: "", // "", "next", "restart", "menu"
  };

  function startLevel(index) {
    currentLevelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    resetGameState();
    setState(STATES.PLAYING);
  }

  function startNextLevel() {
    if (currentLevelIndex + 1 < LEVELS.length) {
      startLevel(currentLevelIndex + 1);
    } else {
      startLevel(0);
    }
  }

  const MENU_LAYOUT = Object.freeze({
    panel: { x: 160, y: 84, w: 640, h: 432 },
    badge: { x: 344, y: 258, w: 272, h: 40 },
    startBtn: { x: 350, y: 408, w: 260, h: 54 },
  });

  // Gentle drifting dust motes in the warm attic lantern glow
  const DUST_MOTES = Array.from({ length: 18 }, (_, i) => ({
    x: ((i * 197 + 80) % (WIDTH - 120)) + 60,
    y: ((i * 131 + 40) % (HEIGHT - 100)) + 50,
    r: 1.2 + (i % 3) * 0.7,
    speedY: 5 + (i % 4) * 2.5,
    driftAmp: 12 + (i % 5) * 4,
    driftFreq: 0.35 + (i % 4) * 0.12,
    phase: i * 1.13,
    alpha: 0.16 + (i % 4) * 0.06,
  }));

  let selectedMode = MODES.ARCADE.id;
  const menuUi = {
    hoverBadge: "", // "", "ARCADE", "HARD"
    hoverStart: false,
    pressStart: false,
    modeSlider: 0, // smoothly eases 0 (ARCADE) -> 1 (HARD)
  };

  function getActiveMode() {
    return MODES[selectedMode] || MODES.ARCADE;
  }

  function pointInRect(x, y, rect) {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }

  function getMenuBadgeHit(x, y) {
    const b = MENU_LAYOUT.badge;
    if (!pointInRect(x, y, b)) return "";
    return x < b.x + b.w / 2 ? MODES.ARCADE.id : MODES.HARD.id;
  }

  function setMode(modeId) {
    if (!MODES[modeId]) return;
    selectedMode = modeId;
  }

  function createCapstanNode(side, x, y) {
    return {
      side, // -1 left, +1 right
      x,
      y,
      angle: side < 0 ? -0.2 : 0.2,
      angularVelocity: 0,
      chainOffset: 0,
      clicks: 0,
      hover: false,
      flash: 0,
      tension: 0.25,
      pawlBounce: 0,
      tautTimer: 0,
      tautStrength: 0,
      twangPhase: 0,
      damped: false,
      stallTimer: 0,
    };
  }

  // Exact 2D sprite collision helpers
  function circleSpritesOverlap(ax, ay, ar, bx, by, br) {
    const dx = ax - bx;
    const dy = ay - by;
    const rSum = ar + br;
    return dx * dx + dy * dy <= rSum * rSum;
  }

  function aabbSpritesOverlap(ax, ay, aHalfW, aHalfH, bx, by, bHalfW, bHalfH) {
    return (
      Math.abs(ax - bx) <= aHalfW + bHalfW &&
      Math.abs(ay - by) <= aHalfH + bHalfH
    );
  }

  const BARGE_CONFIG = Object.freeze({
    length: 96,
    beam: 46,
    mass: 2.8,
    pullForce: 290,
    forwardImpulse: 185, // strong alternating strike impulse in N·s-like units
    springCenter: 22,
    waterDrag: 3.4, // lateral linear water drag
    linearWaterDrag: 2.1, // forward viscous drag
    quadWaterDrag: 0.014, // hydrodynamic drag ~ v * |v|
    maxSpeed: 135,
    maxForwardSpeed: 160,
    maxOffset: 30,
    startY: CHANNEL_LAYOUT.y + CHANNEL_LAYOUT.h - 54,
    failY: CHANNEL_LAYOUT.y + CHANNEL_LAYOUT.h - 14,
    goalY: CHANNEL_LAYOUT.y + 38,
    weakMultipliers: Object.freeze([0.42, 0.25, 0.14]),
  });

  function createBargeState() {
    return {
      progress: 0, // 0 at start dock -> 1 at upper goal gate
      targetProgress: 0,
      position: {
        x: CHANNEL_LAYOUT.cx,
        y: BARGE_CONFIG.startY,
      },
      velocity: {
        x: 0,
        y: 0,
      },
      chainTension: {
        left: 0.25,
        right: 0.25,
      },
      ratchetRotation: {
        left: -0.2,
        right: 0.2,
      },
      movement: {
        direction: 0, // -1 left, 0 idle, +1 right
        speed: 0,
        tilt: 0,
        bobPhase: 0,
        bobOffset: 0,
        isMoving: false,
      },
    };
  }

  const CURRENT_CONFIG = Object.freeze({
    ARCADE: Object.freeze({
      floodDuration: 6.5,
      ebbDuration: 5.5,
      floodStrength: 58,
      ebbStrength: 54,
    }),
    HARD: Object.freeze({
      floodDuration: 5.0,
      ebbDuration: 6.2,
      floodStrength: 62,
      ebbStrength: 74,
    }),
    rampRate: 2.8,
  });

  function createCurrentState(modeId, level) {
    const cfg = CURRENT_CONFIG[modeId] || CURRENT_CONFIG.ARCADE;
    const lv = level || getActiveLevel();
    const floodStrength = cfg.floodStrength * lv.floodScale;
    const ebbStrength = cfg.ebbStrength * lv.ebbScale;
    const floodDuration = cfg.floodDuration * lv.floodDurationScale;
    const ebbDuration = cfg.ebbDuration * lv.ebbDurationScale;
    return {
      phase: "FLOOD", // "FLOOD" assists forward (-Y), "EBB" pushes backward (+Y)
      direction: -1, // -1 up/forward, +1 down/backward
      duration: floodDuration,
      timeLeft: floodDuration,
      floodDuration,
      ebbDuration,
      floodStrength,
      ebbStrength,
      targetStrength: floodStrength,
      force: -floodStrength * 0.4,
      flowOffset: 0,
      reverseFlash: 0,
      cycles: 0,
    };
  }

  function createRhythmState(modeId) {
    const isHard = modeId === MODES.HARD.id;
    return {
      beatInterval: isHard ? 0.68 : 0.78,
      tolerance: isHard ? 0.23 : 0.26, // normalized distance to nearest beat (0..0.5)
      phase: 0, // 0..1 repeating beat cycle
      beatFlash: 0,
      lastQuality: "", // "ON-BEAT", "OFF-BEAT", "REPEAT"
    };
  }

  function createDampeners() {
    return {
      capstan: {
        x: WIDTH / 2,
        y: CAPSTAN_CONFIG.y,
        minX: CAPSTAN_CONFIG.leftX,
        maxX: CAPSTAN_CONFIG.rightX,
        radius: 66,
        speed: 1.15, // rad/s predictable sinusoidal sweep
        phase: 0.4,
      },
      lane: {
        x: CHANNEL_LAYOUT.cx,
        y: 314,
        minX: CHANNEL_LAYOUT.x + 24,
        maxX: CHANNEL_LAYOUT.x + CHANNEL_LAYOUT.w - 24,
        halfW: 24,
        halfH: 14,
        speed: 1.85,
        phase: 1.2,
      },
      bargeOverlap: false,
    };
  }

  function createInitialState() {
    const mode = getActiveMode();
    const level = getActiveLevel();
    const totalTime = Math.max(20, mode.timeLeft + level.timeBonus);
    return {
      mode: mode.id,
      level: level.id,
      levelName: level.name,
      acousticDampeners: level.acousticDampeners,
      score: 0,
      targetScore: mode.targetScore,
      elapsed: 0,
      stateElapsed: 0,
      timeLeft: totalTime,
      maxTime: totalTime,
      lastResult: "",
      endReason: "",
      pulse: 0,
      lastStrikeSide: 0, // -1 left, +1 right, 0 none yet
      sameSideCount: 0,
      strikeStreak: 0,
      bestStreak: 0,
      channelOffset: 0, // synced with barge horizontal offset from center
      current: createCurrentState(mode.id, level),
      rhythm: createRhythmState(mode.id),
      dampeners: createDampeners(),
      barge: createBargeState(),
      leftCapstan: createCapstanNode(-1, CAPSTAN_CONFIG.leftX, CAPSTAN_CONFIG.y),
      rightCapstan: createCapstanNode(1, CAPSTAN_CONFIG.rightX, CAPSTAN_CONFIG.y),
      ripples: [],
      acousticRipples: [],
      callouts: [],
      wake: [],
    };
  }

  let currentState = STATES.MENU;
  let game = createInitialState();
  let screenFade = 0; // smooth transition overlay (1 -> 0) on state changes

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

  function getCapstanNode(side) {
    return side < 0 ? game.leftCapstan : game.rightCapstan;
  }

  function getCapstanHit(x, y) {
    const leftDist = Math.hypot(x - game.leftCapstan.x, y - game.leftCapstan.y);
    if (leftDist <= CAPSTAN_CONFIG.hitRadius) return -1;
    const rightDist = Math.hypot(x - game.rightCapstan.x, y - game.rightCapstan.y);
    if (rightDist <= CAPSTAN_CONFIG.hitRadius) return 1;
    return 0;
  }

  function getOverlayButtonHit(x, y) {
    if (pointInRect(x, y, OVERLAY_LAYOUT.menuBtn)) return "menu";
    if (currentState === STATES.WIN) {
      if (pointInRect(x, y, OVERLAY_LAYOUT.winNextBtn)) return "next";
      if (pointInRect(x, y, OVERLAY_LAYOUT.winRestartBtn)) return "restart";
    } else if (currentState === STATES.LOSE) {
      if (pointInRect(x, y, OVERLAY_LAYOUT.loseRestartBtn)) return "restart";
    }
    return "";
  }

  function clearInput() {
    keysDown.clear();
    pointer.overCapstan = false;
    game.leftCapstan.hover = false;
    game.rightCapstan.hover = false;
    menuUi.hoverBadge = "";
    menuUi.hoverStart = false;
    menuUi.pressStart = false;
    overlayUi.hoverBtn = "";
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
    screenFade = 0.72;
    clearInput();
    resetTiming();

    if (nextState === STATES.WIN) {
      game.lastResult = "VICTORY";
      SoundEngine.playStateChime(STATES.WIN);
    } else if (nextState === STATES.LOSE) {
      game.lastResult = "DEFEAT";
      SoundEngine.playStateChime(STATES.LOSE);
    } else if (nextState === STATES.MENU) {
      game.lastResult = "";
    }
  }

  function startNewGame() {
    resetGameState();
    setState(STATES.PLAYING);
  }

  function performRatchetStrike(side, strikeX, strikeY) {
    const node = getCapstanNode(side);
    const rx = typeof strikeX === "number" ? strikeX : node.x;
    const ry = typeof strikeY === "number" ? strikeY : node.y;

    const isAlternating = game.lastStrikeSide === 0 || game.lastStrikeSide !== side;
    const isFirstStrike = game.lastStrikeSide === 0;
    let effectiveness = 1.0;
    let isOffBeat = false;

    if (isAlternating) {
      game.sameSideCount = 0;

      // Level 2 requires accurately timed alternating strikes inside the beat window
      if (game.acousticDampeners && !isFirstStrike) {
        const beatDist = Math.min(game.rhythm.phase, 1 - game.rhythm.phase);
        if (beatDist <= game.rhythm.tolerance) {
          effectiveness = 1.12;
          game.rhythm.lastQuality = "ON-BEAT";
          game.strikeStreak += 1;
          game.bestStreak = Math.max(game.bestStreak, game.strikeStreak);
        } else {
          isOffBeat = true;
          effectiveness = 0.38;
          game.rhythm.lastQuality = "OFF-BEAT";
          game.strikeStreak = 0;
        }
      } else {
        game.rhythm.lastQuality = "ON-BEAT";
        game.strikeStreak += 1;
        game.bestStreak = Math.max(game.bestStreak, game.strikeStreak);
      }
    } else {
      const idx = Math.min(
        game.sameSideCount,
        BARGE_CONFIG.weakMultipliers.length - 1
      );
      effectiveness = BARGE_CONFIG.weakMultipliers[idx];
      game.sameSideCount += 1;
      game.strikeStreak = 0;
      game.rhythm.lastQuality = "REPEAT";
    }

    game.lastStrikeSide = side;

    // Moving acoustic dampener sprite collision over the struck capstan node
    let hitDampener = false;
    if (game.acousticDampeners && (node.damped || node.stallTimer > 0)) {
      hitDampener = true;
      effectiveness = Math.min(effectiveness, 0.16);
      game.strikeStreak = 0;
      node.stallTimer = 0.65;
    }

    const strongStrike = isAlternating && !isOffBeat && !hitDampener;

    // Ratchet drum & chain tension impulse scaled by strike effectiveness
    node.clicks += 1;
    node.flash = strongStrike ? 1 : 0.35;
    if (hitDampener) {
      // Muffled strike stalls chain pulling and collapses chain tension to slack
      node.tension = 0.12;
      node.pawlBounce = 0.25;
      node.tautTimer = 0;
      node.tautStrength = 0;
      node.angularVelocity *= 0.2;
    } else {
      node.tension = Math.min(
        1,
        node.tension + (strongStrike ? 0.68 : 0.26 * effectiveness)
      );
      node.pawlBounce = strongStrike ? 1 : 0.55;
      node.tautTimer = strongStrike ? 0.52 : 0.18;
      node.tautStrength = strongStrike ? 1.0 : 0.34;
      node.twangPhase = 0;
      node.angularVelocity = Math.max(
        -CAPSTAN_CONFIG.maxSpeed,
        Math.min(
          CAPSTAN_CONFIG.maxSpeed,
          node.angularVelocity +
            side * CAPSTAN_CONFIG.clickImpulse * (0.45 + 0.95 * effectiveness)
        )
      );
    }

    // Real heavy-barge forward velocity impulse (mass resists sudden motion)
    const modeScale = game.mode === MODES.HARD.id ? 0.86 : 1.0;
    const levelScale = getActiveLevel().impulseScale;
    const barge = game.barge;
    if (hitDampener) {
      // Stall chain pulling & allow opposing current to push the barge backward
      barge.velocity.y = Math.max(barge.velocity.y * 0.25, 16);
    } else {
      const impulse =
        BARGE_CONFIG.forwardImpulse * modeScale * levelScale * effectiveness;
      barge.velocity.y = Math.max(
        -BARGE_CONFIG.maxForwardSpeed,
        barge.velocity.y - impulse / BARGE_CONFIG.mass
      );
      // Subtle lateral tug toward the struck capstan side
      barge.velocity.x += (side * impulse * 0.28) / BARGE_CONFIG.mass;
    }

    // Slight coupling tension on the opposite chain during a strong alternating pull
    if (strongStrike) {
      const otherNode = getCapstanNode(-side);
      otherNode.tension = Math.min(0.85, otherNode.tension + 0.14);
    }

    // Award score scaled by alternating + timing accuracy
    const basePoints = strongStrike ? 10 : Math.max(1, Math.round(6 * effectiveness));
    game.score = Math.min(game.targetScore, game.score + basePoints);

    if (hitDampener) {
      SoundEngine.playMuffledCollision();
    } else {
      SoundEngine.playMallet(side, effectiveness, game.strikeStreak, isOffBeat);
      SoundEngine.playRatchet(side, strongStrike ? 0.95 : 0.45);
    }

    // Visual ripple at exact mapped strike coordinates
    game.ripples.push({
      x: rx,
      y: ry,
      radius: 8,
      alpha: strongStrike ? 0.95 : 0.55,
      color: strongStrike ? "92, 230, 224" : "232, 168, 92",
      side,
    });

    // Concentric acoustic ripple rings radiating from the barge's marimba resonator bay
    game.acousticRipples.push({
      x: barge.position.x,
      y: barge.position.y,
      radius: 14,
      maxRadius: strongStrike ? 116 : hitDampener ? 42 : 68,
      speed: strongStrike ? 155 : 92,
      alpha: strongStrike ? 0.75 : 0.45,
      color: hitDampener
        ? "224, 108, 117"
        : strongStrike
          ? "92, 230, 224"
          : "232, 168, 92",
      doubleRing: strongStrike,
    });

    // Floating callout communicating strong on-beat vs muffled stall vs off-beat vs weak repeat
    const label = hitDampener
      ? "MUFFLED! STALL"
      : !isAlternating
        ? `WEAK ${Math.round(effectiveness * 100)}%`
        : isOffBeat
          ? "OFF-BEAT 38%"
          : game.acousticDampeners
            ? game.strikeStreak >= 2
              ? `ON-BEAT ×${game.strikeStreak}`
              : "ON-BEAT!"
            : game.strikeStreak >= 2
              ? `ALT ×${game.strikeStreak}`
              : "PULL!";
    game.callouts.push({
      x: node.x,
      y: node.y - CAPSTAN_CONFIG.radius - 26,
      vy: strongStrike ? -42 : -26,
      text: label,
      color: strongStrike ? PALETTE.tealBright : "#e8a85c",
      alpha: 1,
    });
  }

  function triggerCapstanClick(side, clickX, clickY) {
    performRatchetStrike(side, clickX, clickY);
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

    // Activate Web Audio API on first user keydown gesture
    SoundEngine.unlock();

    if (event.repeat) return;
    keysDown.add(code);

    // Toggle audio mute with V from any state
    if (code === "KeyV") {
      SoundEngine.toggleMute();
      return;
    }

    // Instant R restart from ANY state
    if (code === "KeyR") {
      startNewGame();
      return;
    }

    if (currentState === STATES.MENU) {
      if (code === "Enter" || code === "Space") {
        startNewGame();
      } else if (code === "Digit1" || code === "KeyA" || code === "ArrowLeft") {
        setMode(MODES.ARCADE.id);
      } else if (code === "Digit2" || code === "KeyD" || code === "ArrowRight") {
        setMode(MODES.HARD.id);
      } else if (code === "Tab") {
        event.preventDefault();
        setMode(selectedMode === MODES.ARCADE.id ? MODES.HARD.id : MODES.ARCADE.id);
      }
      return;
    }

    if (currentState === STATES.PLAYING) {
      if (code === "KeyA" || code === "ArrowLeft") {
        performRatchetStrike(-1);
      } else if (code === "KeyD" || code === "ArrowRight") {
        performRatchetStrike(1);
      } else if (code === "KeyW") {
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
        if (currentState === STATES.WIN) {
          startNextLevel();
        } else {
          startNewGame();
        }
      } else if (code === "Escape" || code === "KeyM") {
        currentLevelIndex = 0;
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

  // Reset hover states cleanly on viewport resize (responsive canvas scaling)
  window.addEventListener("resize", () => {
    pointer.inside = false;
    pointer.overCapstan = false;
    hoverMuteBtn = false;
    game.leftCapstan.hover = false;
    game.rightCapstan.hover = false;
    menuUi.hoverBadge = "";
    menuUi.hoverStart = false;
    overlayUi.hoverBtn = "";
    canvas.style.cursor = "default";
  });

  // Reset frame timer when returning to the tab
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      resetTiming();
    }
  });

  // Accurate mouse tracking for menu UI and capstan hover states
  canvas.addEventListener("mousemove", (event) => {
    const coords = getCanvasCoords(event);
    pointer.x = coords.x;
    pointer.y = coords.y;
    pointer.inside = coords.inside;
    hoverMuteBtn = coords.inside && pointInRect(coords.x, coords.y, MUTE_BTN_RECT);

    if (hoverMuteBtn) {
      game.leftCapstan.hover = false;
      game.rightCapstan.hover = false;
      menuUi.hoverBadge = "";
      menuUi.hoverStart = false;
      overlayUi.hoverBtn = "";
      canvas.style.cursor = "pointer";
      return;
    }

    if (currentState === STATES.MENU && coords.inside) {
      menuUi.hoverBadge = getMenuBadgeHit(coords.x, coords.y);
      menuUi.hoverStart = pointInRect(coords.x, coords.y, MENU_LAYOUT.startBtn);
      game.leftCapstan.hover = false;
      game.rightCapstan.hover = false;
      pointer.overCapstan = false;
      canvas.style.cursor =
        menuUi.hoverBadge || menuUi.hoverStart ? "pointer" : "default";
      return;
    }

    menuUi.hoverBadge = "";
    menuUi.hoverStart = false;
    menuUi.pressStart = false;

    if (currentState === STATES.PLAYING && coords.inside) {
      overlayUi.hoverBtn = "";
      const side = getCapstanHit(coords.x, coords.y);
      game.leftCapstan.hover = side < 0;
      game.rightCapstan.hover = side > 0;
      pointer.overCapstan = side !== 0;
      canvas.style.cursor = side !== 0 ? "pointer" : "default";
    } else if (
      (currentState === STATES.WIN || currentState === STATES.LOSE) &&
      coords.inside
    ) {
      game.leftCapstan.hover = false;
      game.rightCapstan.hover = false;
      pointer.overCapstan = false;
      overlayUi.hoverBtn = getOverlayButtonHit(coords.x, coords.y);
      canvas.style.cursor = overlayUi.hoverBtn ? "pointer" : "default";
    } else {
      game.leftCapstan.hover = false;
      game.rightCapstan.hover = false;
      pointer.overCapstan = false;
      overlayUi.hoverBtn = "";
      canvas.style.cursor = "default";
    }
  });

  canvas.addEventListener("mouseleave", () => {
    pointer.inside = false;
    pointer.overCapstan = false;
    game.leftCapstan.hover = false;
    game.rightCapstan.hover = false;
    menuUi.hoverBadge = "";
    menuUi.hoverStart = false;
    menuUi.pressStart = false;
    overlayUi.hoverBtn = "";
    canvas.style.cursor = "default";
  });

  // Accurate mouse click handling for menu controls, capstan clicks, and win/lose buttons
  canvas.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;

    // Activate Web Audio API on first pointer gesture
    SoundEngine.unlock();

    const coords = getCanvasCoords(event);
    if (!coords.inside) return;

    pointer.x = coords.x;
    pointer.y = coords.y;
    pointer.inside = true;

    // Clickable mute toggle pill in top-right corner across all states
    if (pointInRect(coords.x, coords.y, MUTE_BTN_RECT)) {
      SoundEngine.toggleMute();
      return;
    }

    if (currentState === STATES.MENU) {
      const badgeHit = getMenuBadgeHit(coords.x, coords.y);
      if (badgeHit) {
        setMode(badgeHit);
        return;
      }
      if (pointInRect(coords.x, coords.y, MENU_LAYOUT.startBtn)) {
        menuUi.pressStart = true;
      }
      return;
    }

    if (currentState === STATES.WIN || currentState === STATES.LOSE) {
      const hit = getOverlayButtonHit(coords.x, coords.y);
      if (hit === "next") {
        startNextLevel();
      } else if (hit === "restart") {
        startNewGame();
      } else if (hit === "menu") {
        currentLevelIndex = 0;
        resetGameState();
        setState(STATES.MENU);
      }
      return;
    }

    if (currentState === STATES.PLAYING) {
      const side = getCapstanHit(coords.x, coords.y);
      if (side !== 0) {
        triggerCapstanClick(side, coords.x, coords.y);
      }
    }
  });

  window.addEventListener("mouseup", (event) => {
    if (event.button !== 0) return;
    if (currentState === STATES.MENU && menuUi.pressStart) {
      const coords = getCanvasCoords(event);
      const releasedOnBtn =
        coords.inside && pointInRect(coords.x, coords.y, MENU_LAYOUT.startBtn);
      menuUi.pressStart = false;
      if (releasedOnBtn) {
        startLevel(0);
      }
    }
  });

  function updateCapstanNode(node, activeHeld, forwardPullDelta, dt) {
    const prevAngle = node.angle;

    if (activeHeld) {
      node.angularVelocity += node.side * CAPSTAN_CONFIG.keyAccel * dt;
      node.angularVelocity = Math.max(
        -CAPSTAN_CONFIG.maxSpeed,
        Math.min(CAPSTAN_CONFIG.maxSpeed, node.angularVelocity)
      );
      node.tension = Math.min(1, node.tension + dt * 2.2);
    } else {
      const decay = Math.exp(-CAPSTAN_CONFIG.damping * dt);
      node.angularVelocity *= decay;
      if (Math.abs(node.angularVelocity) < 0.01) {
        node.angularVelocity = 0;
      }
      const tensionDecay = node.tautTimer > 0 ? 0.45 : 1.05;
      node.tension = Math.max(0.18, node.tension - dt * tensionDecay);
    }

    if (node.stallTimer > 0) {
      node.stallTimer = Math.max(0, node.stallTimer - dt);
      node.angularVelocity *= Math.exp(-10 * dt);
      node.tension = Math.max(0.1, node.tension - dt * 1.4);
    }

    // Synchronize drum rotation with both angular velocity AND actual barge chain travel
    // (stalled nodes slip/freeze chain pulling until stallTimer expires)
    const syncAngle =
      node.stallTimer > 0
        ? 0
        : (forwardPullDelta / Math.max(1, CAPSTAN_CONFIG.drumRadius)) *
          (0.35 + 0.65 * node.tension) *
          node.side;
    node.angle += node.angularVelocity * dt + syncAngle;

    // Advance chain link animation in lockstep with drum rotation
    const deltaAngle = node.angle - prevAngle;
    node.chainOffset += deltaAngle * CAPSTAN_CONFIG.drumRadius * 0.95;

    // Trigger subtle ratchet pawl bounce as each tooth crosses top-dead-center
    const toothStep = (Math.PI * 2) / CAPSTAN_CONFIG.ratchetTeeth;
    const prevTooth = Math.floor(prevAngle / toothStep);
    const currTooth = Math.floor(node.angle / toothStep);
    if (prevTooth !== currTooth) {
      node.pawlBounce = 1;
      if (Math.abs(node.angularVelocity) > 0.7 && node.stallTimer <= 0) {
        SoundEngine.playRatchet(node.side, Math.min(0.6, Math.abs(node.angularVelocity) / 6));
      }
    }

    // Decay taut chain feedback & animate high-frequency snap twang
    if (node.tautTimer > 0) {
      node.tautTimer = Math.max(0, node.tautTimer - dt);
      node.twangPhase += dt * 42;
      if (node.tautTimer === 0) {
        node.tautStrength = 0;
      }
    }

    node.pawlBounce = Math.max(0, node.pawlBounce - dt * 10);
    node.flash = Math.max(0, node.flash - dt * 3.8);
  }

  function updateCurrent(dt) {
    const cur = game.current;
    const cfg = CURRENT_CONFIG[game.mode] || CURRENT_CONFIG.ARCADE;

    cur.timeLeft -= dt;
    if (cur.timeLeft <= 0) {
      const nextIsFlood = cur.phase !== "FLOOD";
      cur.phase = nextIsFlood ? "FLOOD" : "EBB";
      cur.direction = nextIsFlood ? -1 : 1;
      cur.duration = nextIsFlood ? cur.floodDuration : cur.ebbDuration;
      cur.timeLeft = cur.duration;
      cur.targetStrength = nextIsFlood ? cur.floodStrength : cur.ebbStrength;
      cur.reverseFlash = 1;
      cur.cycles += 1;

      game.callouts.push({
        x: CHANNEL_LAYOUT.cx,
        y: CHANNEL_LAYOUT.y + 18,
        vy: nextIsFlood ? -28 : 22,
        text: nextIsFlood ? "▲ FLOOD ASSIST" : "▼ EBB PUSHBACK",
        color: nextIsFlood ? PALETTE.tealBright : "#e8a85c",
        alpha: 1,
      });
    }

    // Smoothly ramp water force (faster snap on Level 2)
    const lv = getActiveLevel();
    const desiredForce = cur.direction * cur.targetStrength;
    const ramp = CURRENT_CONFIG.rampRate * (lv.rampRateScale || 1);
    cur.force += (desiredForce - cur.force) * Math.min(1, dt * ramp);

    // Advance animated water current streamlines in the flow direction
    cur.flowOffset += cur.force * 1.15 * dt;
    cur.reverseFlash = Math.max(0, cur.reverseFlash - dt * 2.2);
  }

  function updateRhythm(dt) {
    if (!game.acousticDampeners) return;
    const r = game.rhythm;
    const prevPhase = r.phase;
    r.phase = (r.phase + dt / r.beatInterval) % 1;
    if (r.phase < prevPhase) {
      r.beatFlash = 1;
    }
    r.beatFlash = Math.max(0, r.beatFlash - dt * 4.5);
  }

  function updateDampeners(dt) {
    game.leftCapstan.damped = false;
    game.rightCapstan.damped = false;
    game.dampeners.bargeOverlap = false;

    if (!game.acousticDampeners) return;

    const capDamp = game.dampeners.capstan;
    const laneDamp = game.dampeners.lane;
    const speedScale = game.mode === MODES.HARD.id ? 1.2 : 1.0;

    // Predictable sinusoidal horizontal sweeps
    capDamp.phase += dt * capDamp.speed * speedScale;
    const capT = 0.5 + 0.5 * Math.sin(capDamp.phase);
    capDamp.x = capDamp.minX + capT * (capDamp.maxX - capDamp.minX);

    laneDamp.phase += dt * laneDamp.speed * speedScale;
    const laneT = 0.5 + 0.5 * Math.sin(laneDamp.phase);
    laneDamp.x = laneDamp.minX + laneT * (laneDamp.maxX - laneDamp.minX);

    // Exact 2D circle-vs-circle sprite collision: capstan damper puck vs left/right capstan drums
    const puckCollisionR = 44;
    game.leftCapstan.damped = circleSpritesOverlap(
      capDamp.x,
      capDamp.y,
      puckCollisionR,
      game.leftCapstan.x,
      game.leftCapstan.y,
      CAPSTAN_CONFIG.radius * 0.85
    );
    game.rightCapstan.damped = circleSpritesOverlap(
      capDamp.x,
      capDamp.y,
      puckCollisionR,
      game.rightCapstan.x,
      game.rightCapstan.y,
      CAPSTAN_CONFIG.radius * 0.85
    );

    // Exact 2D AABB-vs-AABB sprite collision: barge-lane DAMP sweeper vs wooden barge hull
    const b = game.barge;
    game.dampeners.bargeOverlap = aabbSpritesOverlap(
      laneDamp.x,
      laneDamp.y,
      laneDamp.halfW,
      laneDamp.halfH,
      b.position.x,
      b.position.y,
      BARGE_CONFIG.length * 0.44,
      BARGE_CONFIG.beam * 0.46
    );
  }

  function updateBarge(dt) {
    const barge = game.barge;
    const leftNode = game.leftCapstan;
    const rightNode = game.rightCapstan;

    // Sync chain tension & ratchet rotation directly from both capstan nodes
    barge.chainTension.left = leftNode.tension;
    barge.chainTension.right = rightNode.tension;
    barge.ratchetRotation.left = leftNode.angle;
    barge.ratchetRotation.right = rightNode.angle;

    // Heavy wooden barge lateral sway from net chain tension + water drag
    const netTension = barge.chainTension.right - barge.chainTension.left;
    const offsetFromCenter = barge.position.x - CHANNEL_LAYOUT.cx;
    const accelX =
      (netTension * BARGE_CONFIG.pullForce -
        offsetFromCenter * BARGE_CONFIG.springCenter) /
      BARGE_CONFIG.mass;

    barge.velocity.x += accelX * dt;
    barge.velocity.x *= Math.exp(-BARGE_CONFIG.waterDrag * dt);
    barge.velocity.x = Math.max(
      -BARGE_CONFIG.maxSpeed,
      Math.min(BARGE_CONFIG.maxSpeed, barge.velocity.x)
    );
    barge.position.x += barge.velocity.x * dt;

    // Clamp cleanly inside the level's channel boundaries (tighter on Level 2)
    const lv = getActiveLevel();
    const bounds = getLevelBounds();
    const minX = CHANNEL_LAYOUT.cx - bounds.maxOffset;
    const maxX = CHANNEL_LAYOUT.cx + bounds.maxOffset;
    if (barge.position.x < minX) {
      barge.position.x = minX;
      barge.velocity.x = Math.max(0, barge.velocity.x * -0.2);
    } else if (barge.position.x > maxX) {
      barge.position.x = maxX;
      barge.velocity.x = Math.min(0, barge.velocity.x * -0.2);
    }

    // Extra acoustic drag & amplified opposing current pushback when dampener collides or stalls
    const anyStalled = leftNode.stallTimer > 0 || rightNode.stallTimer > 0;
    const dampOverlap = game.acousticDampeners && game.dampeners.bargeOverlap;
    const dampDragMult = dampOverlap ? 1.9 : 1.0;
    const currentPushMult =
      game.current.phase === "EBB" && (dampOverlap || anyStalled) ? 1.55 : 1.0;

    // Heavy barge forward inertia with timed ebb/flood current + stronger Level 2 water resistance
    const vy = barge.velocity.y;
    const currentAccelY = (game.current.force * currentPushMult) / BARGE_CONFIG.mass;
    const waterDragForce =
      (BARGE_CONFIG.linearWaterDrag * lv.linearDragScale * vy +
        BARGE_CONFIG.quadWaterDrag * lv.quadDragScale * vy * Math.abs(vy)) *
      dampDragMult;
    const dragAccelY = -waterDragForce / BARGE_CONFIG.mass;

    barge.velocity.y += (currentAccelY + dragAccelY) * dt;
    barge.velocity.y = Math.max(
      -BARGE_CONFIG.maxForwardSpeed,
      Math.min(BARGE_CONFIG.maxForwardSpeed * 0.78, barge.velocity.y)
    );
    if (Math.abs(barge.velocity.y) < 0.25 && Math.abs(game.current.force) < 1) {
      barge.velocity.y = 0;
    }

    const prevBaseY = barge.position.y - barge.movement.bobOffset;
    let nextBaseY = prevBaseY + barge.velocity.y * dt;

    // Dock-based victory at bounds.goalY & fail-boundary defeat at bounds.failY
    if (nextBaseY < bounds.goalY) {
      nextBaseY = bounds.goalY;
      barge.velocity.y = 0;
    } else if (nextBaseY > bounds.failY + 6) {
      nextBaseY = bounds.failY + 6;
      barge.velocity.y = 0;
    }

    const forwardPullDelta = Math.max(0, prevBaseY - nextBaseY);
    const travelDist = BARGE_CONFIG.startY - bounds.goalY;
    barge.progress = Math.max(
      0,
      Math.min(1, (BARGE_CONFIG.startY - nextBaseY) / travelDist)
    );
    barge.targetProgress = barge.progress;

    // Subtle vertical buoyant bobbing in the resonance channel
    barge.movement.bobPhase +=
      dt * (1.8 + Math.abs(barge.velocity.x) * 0.02 + Math.abs(barge.velocity.y) * 0.03);
    barge.movement.bobOffset = Math.sin(barge.movement.bobPhase) * 2.0;
    barge.position.y = nextBaseY + barge.movement.bobOffset;

    // Spawn layered V-shaped foam wake particles & droplets behind the barge stern
    const speedMag = Math.hypot(barge.velocity.x, barge.velocity.y);
    if (speedMag > 10 && Math.random() < Math.min(0.75, 0.25 + speedMag * 0.008)) {
      const sternY = barge.position.y + BARGE_CONFIG.beam / 2 + 2;
      const sideSign = Math.random() < 0.5 ? -1 : 1;
      const isDroplet = Math.random() < 0.45;
      game.wake.push({
        x: barge.position.x + sideSign * (10 + Math.random() * 18),
        y: sternY + Math.random() * 4,
        vx: sideSign * (14 + Math.random() * 20),
        vy: game.current.direction * 14 + (barge.velocity.y < 0 ? 22 : -10),
        w: 8 + Math.random() * 14,
        r: isDroplet ? 1.6 + Math.random() * 1.8 : 0,
        alpha: isDroplet ? 0.48 : 0.36,
      });
    }

    // Derived movement state
    barge.movement.speed = Math.hypot(barge.velocity.x, barge.velocity.y);
    barge.movement.isMoving = barge.movement.speed > 1.5;
    barge.movement.direction =
      Math.abs(barge.velocity.x) > 1.5 ? Math.sign(barge.velocity.x) : 0;

    const targetTilt = (barge.velocity.x / BARGE_CONFIG.maxSpeed) * 0.085;
    barge.movement.tilt += (targetTilt - barge.movement.tilt) * Math.min(1, dt * 8);

    // Keep legacy channelOffset synced with the barge
    game.channelOffset = barge.position.x - CHANNEL_LAYOUT.cx;

    return forwardPullDelta;
  }

  function fixedUpdate(dt) {
    bgTime += dt;
    game.stateElapsed += dt;
    game.pulse = 0.5 + 0.5 * Math.sin(game.stateElapsed * 2.4);
    screenFade = Math.max(0, screenFade - dt * 2.8);

    // Smoothly animate the ARCADE | HARD slider pill
    const targetSlider = selectedMode === MODES.HARD.id ? 1 : 0;
    menuUi.modeSlider += (targetSlider - menuUi.modeSlider) * Math.min(1, dt * 12);

    // Dynamically modulate ambient water current sound
    SoundEngine.updateWaterAmbience(
      currentState === STATES.PLAYING,
      game.current.phase,
      Math.abs(game.current.force),
      game.barge.movement.speed
    );

    if (currentState === STATES.PLAYING) {
      game.elapsed += dt;
      game.timeLeft = Math.max(0, game.timeLeft - dt);

      updateCurrent(dt);
      updateRhythm(dt);
      updateDampeners(dt);
      const forwardPullDelta = updateBarge(dt);
      updateCapstanNode(game.leftCapstan, false, forwardPullDelta, dt);
      updateCapstanNode(game.rightCapstan, false, forwardPullDelta, dt);

      for (let i = game.ripples.length - 1; i >= 0; i--) {
        const ripple = game.ripples[i];
        ripple.radius += 110 * dt;
        ripple.alpha -= 2.4 * dt;
        if (ripple.alpha <= 0) {
          game.ripples.splice(i, 1);
        }
      }

      for (let i = game.callouts.length - 1; i >= 0; i--) {
        const c = game.callouts[i];
        c.y += c.vy * dt;
        c.alpha -= 1.55 * dt;
        if (c.alpha <= 0) {
          game.callouts.splice(i, 1);
        }
      }

      for (let i = game.wake.length - 1; i >= 0; i--) {
        const w = game.wake[i];
        w.x += (w.vx || 0) * dt;
        w.y += (w.vy !== undefined ? w.vy : 18) * dt;
        w.w += 18 * dt;
        w.alpha -= 0.72 * dt;
        if (w.alpha <= 0) {
          game.wake.splice(i, 1);
        }
      }

      for (let i = game.acousticRipples.length - 1; i >= 0; i--) {
        const ar = game.acousticRipples[i];
        ar.radius += ar.speed * dt;
        ar.alpha = Math.max(0, (1 - ar.radius / ar.maxRadius) * 0.72);
        if (ar.radius >= ar.maxRadius) {
          game.acousticRipples.splice(i, 1);
        }
      }

      const bounds = getLevelBounds();
      const bargeBaseY = game.barge.position.y - game.barge.movement.bobOffset;
      if (bargeBaseY <= bounds.goalY + 2) {
        game.endReason =
          game.level === LEVELS.length
            ? "FINALE DOCK CLEARED"
            : "DOCKED AT GATE";
        game.score = Math.max(game.score, game.targetScore);
        setState(STATES.WIN);
      } else if (bargeBaseY >= bounds.failY) {
        game.endReason = "FAIL BOUNDARY BREACHED";
        setState(STATES.LOSE);
      } else if (game.timeLeft <= 0) {
        game.endReason = "TIME EXPIRED";
        setState(STATES.LOSE);
      }
    }
  }

  function drawBackground() {
    const isFinale = currentState !== STATES.MENU && game.level === 2;
    const gearMult = isFinale ? 1.75 : 1.0;

    // 1. Recessed carved wall panels & wainscoting (behind the gears)
    ctx.drawImage(wallCanvas, 0, 0);

    // 2. Subtle rotating brass gears nestled inside the recessed bays (faster in Level 2)
    for (const gear of ATTIC_GEARS) {
      drawBrassGear(gear, gear.phase + bgTime * gear.speed * gearMult);
    }

    // 3. Warm wood beams, rafters, iron brackets, and depth vignette (in front of gears)
    ctx.drawImage(beamsCanvas, 0, 0);

    // 4. Updated Level 2 high-pressure storm/copper attic scenery vs warm Level 1 lantern
    if (isFinale) {
      // Cool storm-slate high-pressure tint wash
      ctx.fillStyle = "rgba(10, 18, 28, 0.34)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Pulsing copper/crimson pressure lantern glow from upper rafters
      const alarmPulse = 0.5 + 0.5 * Math.sin(bgTime * 4.5);
      const stormGlow = ctx.createRadialGradient(
        WIDTH * 0.5,
        88,
        14,
        WIDTH * 0.5,
        210,
        520
      );
      stormGlow.addColorStop(0, `rgba(232, 128, 72, ${0.14 + alarmPulse * 0.08})`);
      stormGlow.addColorStop(0.5, "rgba(45, 118, 138, 0.08)");
      stormGlow.addColorStop(1, "rgba(6, 8, 14, 0.38)");
      ctx.fillStyle = stormGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Diagonal copper warning beams from left/right attic rafters
      ctx.save();
      ctx.fillStyle = `rgba(224, 108, 117, ${0.03 + alarmPulse * 0.035})`;
      ctx.beginPath();
      ctx.moveTo(140, 168);
      ctx.lineTo(310, HEIGHT);
      ctx.lineTo(220, HEIGHT);
      ctx.lineTo(90, 168);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(WIDTH - 140, 168);
      ctx.lineTo(WIDTH - 310, HEIGHT);
      ctx.lineTo(WIDTH - 220, HEIGHT);
      ctx.lineTo(WIDTH - 90, 168);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Overhead brass pressure gauge dial mounted on the attic tie-beam above the channel
      const gx = WIDTH / 2;
      const gy = 114;
      ctx.save();
      ctx.beginPath();
      ctx.arc(gx, gy, 28, 0, Math.PI * 2);
      ctx.fillStyle = "#14181b";
      ctx.fill();
      ctx.strokeStyle = PALETTE.brassBright;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Red overpressure zone arc
      ctx.beginPath();
      ctx.arc(gx, gy, 22, -Math.PI * 0.15, Math.PI * 0.25);
      ctx.strokeStyle = "rgba(224, 108, 117, 0.8)";
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Vibrating pressure needle driven by current phase
      const baseNeedle = game.current.phase === "EBB" ? 0.18 : -0.35;
      const jitter = Math.sin(bgTime * 16) * 0.06;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(baseNeedle + jitter);
      ctx.strokeStyle = "#e8a85c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(19, 0);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(gx, gy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.brassBright;
      ctx.fill();

      ctx.font = '700 8px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = "#e8a85c";
      ctx.fillText("PSI", gx, gy + 16);
      ctx.restore();

      // Rising warm copper storm embers / steam motes
      for (const mote of DUST_MOTES) {
        const my = ((mote.y - bgTime * mote.speedY * 2.4) % HEIGHT + HEIGHT) % HEIGHT;
        const mx = mote.x + Math.sin(bgTime * mote.driftFreq * 1.8 + mote.phase) * mote.driftAmp;
        ctx.beginPath();
        ctx.arc(mx, my, mote.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(232, 152, 92, ${mote.alpha * 1.25})`;
        ctx.fill();
      }
    } else {
      // Level 1 / Menu: soft warm overhead lantern glow wash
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
    }

    // 5. Crisp outer accent line framing the playfield
    ctx.strokeStyle = isFinale
      ? "rgba(232, 138, 82, 0.35)"
      : "rgba(45, 179, 176, 0.22)";
    ctx.lineWidth = isFinale ? 1.6 : 1.25;
    ctx.strokeRect(12.5, 12.5, WIDTH - 25, HEIGHT - 25);
  }

  function drawHud() {
    ctx.save();
    ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = "top";

    // Top-left state badge
    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.tealBright;
    const modeTag =
      currentState === STATES.PLAYING
        ? `  •  LVL ${game.level} (${game.mode})  •  DAMPENERS: ${game.acousticDampeners ? "ON" : "OFF"}`
        : "";
    ctx.fillText(`STATE: ${currentState}${modeTag}`, 32, 28);

    // Top-right FPS readout
    ctx.textAlign = "right";
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(`${currentFps} FPS (60 Hz step)`, WIDTH - 32, 28);

    // Clickable Web Audio mute toggle pill (top-right across all states)
    const mb = MUTE_BTN_RECT;
    const isMuted = SoundEngine.isMuted();
    ctx.fillStyle = hoverMuteBtn
      ? "rgba(45, 179, 176, 0.24)"
      : "rgba(12, 16, 18, 0.78)";
    ctx.strokeStyle = isMuted
      ? "rgba(224, 108, 117, 0.65)"
      : hoverMuteBtn
        ? PALETTE.tealBright
        : "rgba(92, 230, 224, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(mb.x, mb.y, mb.w, mb.h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isMuted ? "#e06c75" : PALETTE.tealBright;
    ctx.fillText(isMuted ? "🔇 MUTED (V)" : "🔊 SFX ON (V)", mb.x + mb.w / 2, mb.y + mb.h / 2 + 0.5);
    ctx.textBaseline = "top";
    ctx.font = '500 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

    if (currentState === STATES.PLAYING) {
      const leftDeg = (((Math.round((game.leftCapstan.angle * 180) / Math.PI) % 360) + 360) % 360);
      const rightDeg = (((Math.round((game.rightCapstan.angle * 180) / Math.PI) % 360) + 360) % 360);
      const totalClicks = game.leftCapstan.clicks + game.rightCapstan.clicks;

      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textLight;
      ctx.fillText(`SCORE: ${game.score} / ${game.targetScore}`, 32, 50);

      ctx.textAlign = "right";
      ctx.fillText(`TIME: ${game.timeLeft.toFixed(1)}s`, WIDTH - 32, 50);

      // Dual Left / Right Chain-Tension HUD Bar (top-left under SCORE)
      const tBarW = 78;
      const tBarH = 6;
      const tY = 76;
      const sides = [
        { label: "L", x: 32, val: game.barge.chainTension.left, stalled: game.leftCapstan.stallTimer > 0 },
        { label: "R", x: 162, val: game.barge.chainTension.right, stalled: game.rightCapstan.stallTimer > 0 },
      ];
      ctx.font = '700 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText("CHAIN TENSION", 32, tY - 12);

      for (const s of sides) {
        const pct = Math.round(Math.min(1, s.val) * 100);
        ctx.fillStyle = "rgba(10, 14, 16, 0.84)";
        ctx.strokeStyle = s.stalled ? "rgba(224, 108, 117, 0.78)" : "rgba(92, 230, 224, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(s.x + 12, tY, tBarW, tBarH, 3);
        ctx.fill();
        ctx.stroke();

        const fillColor = s.stalled
          ? "#e06c75"
          : s.val > 0.72
            ? PALETTE.brassBright
            : PALETTE.tealBright;
        ctx.fillStyle = fillColor;
        ctx.beginPath();
        ctx.roundRect(s.x + 12, tY, Math.max(2, tBarW * Math.min(1, s.val)), tBarH, 3);
        ctx.fill();

        ctx.fillStyle = s.stalled ? "#e06c75" : PALETTE.textLight;
        ctx.fillText(s.label, s.x, tY - 1);
        ctx.fillStyle = s.stalled ? "#e06c75" : PALETTE.textMuted;
        ctx.fillText(s.stalled ? "STL" : `${pct}%`, s.x + 12 + tBarW + 5, tY - 1);
      }

      // Left / right capstan & barge state diagnostics
      const b = game.barge;
      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(
        `PULL: ${Math.round(b.progress * 100)}%   STREAK: ×${game.strikeStreak}   |   L/R: ${game.leftCapstan.clicks}/${game.rightCapstan.clicks}   VEL: ${b.velocity.x.toFixed(1)}`,
        32,
        HEIGHT - 38
      );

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

  function drawKeyChip(x, y, keyText, descText) {
    ctx.save();
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const keyW = Math.max(28, ctx.measureText(keyText).width + 14);
    const chipH = 22;

    // Keycap body
    ctx.fillStyle = "rgba(45, 179, 176, 0.14)";
    ctx.strokeStyle = "rgba(92, 230, 224, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y - chipH / 2, keyW, chipH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = PALETTE.tealBright;
    ctx.fillText(keyText, x + keyW / 2, y + 0.5);

    // Label next to keycap
    ctx.font = '500 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.textLight;
    ctx.fillText(descText, x + keyW + 8, y + 0.5);
    const totalW = keyW + 8 + ctx.measureText(descText).width;

    ctx.restore();
    return totalW;
  }

  function renderMenu() {
    const p = MENU_LAYOUT.panel;
    const b = MENU_LAYOUT.badge;
    const btn = MENU_LAYOUT.startBtn;
    const activeMode = getActiveMode();

    // Smooth entrance animation
    const introT = Math.min(1, game.stateElapsed / 0.45);
    const easeOut = 1 - Math.pow(1 - introT, 3);
    const offsetY = (1 - easeOut) * 18;

    ctx.save();

    // Soft floating attic dust motes behind the menu plaque
    for (const mote of DUST_MOTES) {
      const my = ((mote.y - bgTime * mote.speedY) % HEIGHT + HEIGHT) % HEIGHT;
      const mx = mote.x + Math.sin(bgTime * mote.driftFreq + mote.phase) * mote.driftAmp;
      ctx.beginPath();
      ctx.arc(mx, my, mote.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 210, 148, ${mote.alpha * (0.65 + 0.35 * Math.sin(bgTime + mote.phase))})`;
      ctx.fill();
    }

    ctx.globalAlpha = easeOut;
    ctx.translate(0, offsetY);

    // Outer drop shadow
    ctx.fillStyle = "rgba(5, 3, 2, 0.58)";
    ctx.beginPath();
    ctx.roundRect(p.x + 6, p.y + 10, p.w, p.h, 14);
    ctx.fill();

    // Main carved dark stone & warm walnut menu panel
    const panelGrad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    panelGrad.addColorStop(0, "rgba(26, 32, 34, 0.93)");
    panelGrad.addColorStop(0.55, "rgba(20, 24, 26, 0.94)");
    panelGrad.addColorStop(1, "rgba(18, 16, 15, 0.96)");
    ctx.fillStyle = panelGrad;
    ctx.beginPath();
    ctx.roundRect(p.x, p.y, p.w, p.h, 12);
    ctx.fill();

    // Subtle animated teal border glow
    ctx.strokeStyle = `rgba(92, 230, 224, ${0.32 + game.pulse * 0.22})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner brass pinstripe border
    ctx.strokeStyle = "rgba(202, 164, 92, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(p.x + 10, p.y + 10, p.w - 20, p.h - 20, 8);
    ctx.stroke();

    // Corner brass rivets
    const rivets = [
      [p.x + 22, p.y + 22],
      [p.x + p.w - 22, p.y + 22],
      [p.x + 22, p.y + p.h - 22],
      [p.x + p.w - 22, p.y + p.h - 22],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.brassBright;
      ctx.fill();
      ctx.strokeStyle = PALETTE.brassDeep;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Animated mini capstan emblem above the title
    const emblemX = WIDTH / 2;
    const emblemY = p.y + 52;
    ctx.save();
    ctx.translate(emblemX, emblemY);
    ctx.rotate(bgTime * 0.45);
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 6);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.tealMain : PALETTE.brassMid;
      ctx.fillRect(10, -2, 12, 4);
      ctx.beginPath();
      ctx.arc(23, 0, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.tealBright : PALETTE.brassBright;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.beamMid;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassBright;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.tealBright;
    ctx.fill();
    ctx.restore();

    // Title: MARIMBA CAPSTAN with warm brass-to-teal sheen
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const titleGrad = ctx.createLinearGradient(WIDTH / 2 - 210, 0, WIDTH / 2 + 210, 0);
    titleGrad.addColorStop(0, PALETTE.tealBright);
    titleGrad.addColorStop(0.5, "#e6f5f2");
    titleGrad.addColorStop(1, PALETTE.brassBright);

    ctx.font = '800 44px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillText("MARIMBA CAPSTAN", WIDTH / 2, p.y + 118);
    ctx.fillStyle = titleGrad;
    ctx.fillText("MARIMBA CAPSTAN", WIDTH / 2, p.y + 115);

    // Subtle divider under title
    ctx.fillStyle = "rgba(92, 230, 224, 0.3)";
    ctx.fillRect(WIDTH / 2 - 110, p.y + 150, 220, 1.5);

    // Interactive ARCADE | HARD segmented badge
    ctx.fillStyle = "rgba(10, 14, 16, 0.9)";
    ctx.strokeStyle = "rgba(202, 164, 92, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 20);
    ctx.fill();
    ctx.stroke();

    // Sliding active mode pill
    const halfW = b.w / 2;
    const pillPad = 4;
    const pillX = b.x + pillPad + menuUi.modeSlider * (halfW - pillPad);
    const pillW = halfW - pillPad;
    ctx.fillStyle = activeMode.bg;
    ctx.strokeStyle = activeMode.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(pillX, b.y + pillPad, pillW, b.h - pillPad * 2, 16);
    ctx.fill();
    ctx.stroke();

    // Vertical separator glyph
    ctx.font = '400 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = "rgba(215, 228, 228, 0.25)";
    ctx.fillText("|", b.x + halfW, b.y + b.h / 2 + 0.5);

    // ARCADE label
    ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const isArcade = selectedMode === MODES.ARCADE.id;
    ctx.fillStyle = isArcade
      ? MODES.ARCADE.accent
      : menuUi.hoverBadge === MODES.ARCADE.id
        ? PALETTE.textLight
        : PALETTE.textMuted;
    ctx.fillText("ARCADE", b.x + halfW * 0.5, b.y + b.h / 2 + 1);

    // HARD label
    const isHard = selectedMode === MODES.HARD.id;
    ctx.fillStyle = isHard
      ? MODES.HARD.accent
      : menuUi.hoverBadge === MODES.HARD.id
        ? PALETTE.textLight
        : PALETTE.textMuted;
    ctx.fillText("HARD", b.x + halfW * 1.5, b.y + b.h / 2 + 1);

    // Active mode summary text
    ctx.font = '500 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = activeMode.accent;
    ctx.fillText(activeMode.desc, WIDTH / 2, b.y + b.h + 18);

    // Control instructions tray
    const trayX = p.x + 44;
    const trayY = p.y + 258;
    const trayW = p.w - 88;
    const trayH = 48;
    ctx.fillStyle = "rgba(12, 16, 18, 0.65)";
    ctx.strokeStyle = "rgba(92, 230, 224, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(trayX, trayY, trayW, trayH, 8);
    ctx.fill();
    ctx.stroke();

    const chipY = trayY + trayH / 2;
    let cx = trayX + 20;
    cx += drawKeyChip(cx, chipY, "A / D  ← / →", "Turn Capstan") + 22;
    cx += drawKeyChip(cx, chipY, "CLICK", "Pulse Side") + 22;
    drawKeyChip(cx, chipY, "R", "Instant Restart");

    // Functional START GAME button
    const btnLift = menuUi.pressStart ? 2 : menuUi.hoverStart ? -2 : 0;
    const bx = btn.x;
    const by = btn.y + btnLift;

    ctx.save();
    // Button glow shadow
    if (menuUi.hoverStart) {
      ctx.shadowColor = "rgba(92, 230, 224, 0.55)";
      ctx.shadowBlur = 18;
    } else {
      ctx.shadowColor = "rgba(45, 179, 176, 0.25)";
      ctx.shadowBlur = 10 + game.pulse * 6;
    }

    const btnGrad = ctx.createLinearGradient(bx, by, bx, by + btn.h);
    if (menuUi.hoverStart) {
      btnGrad.addColorStop(0, "#3ad0cb");
      btnGrad.addColorStop(1, "#228c8b");
    } else {
      btnGrad.addColorStop(0, "#2db3b0");
      btnGrad.addColorStop(1, "#1c6e70");
    }
    ctx.fillStyle = btnGrad;
    ctx.beginPath();
    ctx.roundRect(bx, by, btn.w, btn.h, 10);
    ctx.fill();
    ctx.restore();

    // Animated diagonal sheen sweep across the button
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(bx, by, btn.w, btn.h, 10);
    ctx.clip();
    const sheenX = bx - 80 + ((bgTime * 110) % (btn.w + 180));
    const sheenGrad = ctx.createLinearGradient(sheenX, by, sheenX + 46, by + btn.h);
    sheenGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    sheenGrad.addColorStop(0.5, menuUi.hoverStart ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.14)");
    sheenGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(sheenX, by, 50, btn.h);
    ctx.restore();

    // Button rim border
    ctx.strokeStyle = menuUi.hoverStart ? "#a8fffb" : PALETTE.tealBright;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.roundRect(bx, by, btn.w, btn.h, 10);
    ctx.stroke();

    // Button label
    ctx.font = '800 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = "#0a1516";
    ctx.fillText("START GAME", bx + btn.w / 2, by + btn.h / 2 + 1);

    // Subtle footer hint
    ctx.font = '500 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = `rgba(140, 166, 167, ${0.55 + game.pulse * 0.3})`;
    ctx.fillText(
      "ENTER / SPACE to Start  •  TAB or 1/2 to Switch Mode",
      WIDTH / 2,
      p.y + p.h - 22
    );

    ctx.restore();
  }

  function drawAnchorPoint(x, y, tension, tautTimer = 0) {
    ctx.save();
    ctx.translate(x, y);

    if (tautTimer > 0) {
      const tautAlpha = Math.min(0.65, tautTimer * 1.4);
      ctx.beginPath();
      ctx.arc(0, 0, 14 + (1 - Math.min(1, tautTimer * 2)) * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(92, 230, 224, ${tautAlpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Iron mounting plate
    ctx.fillStyle = "#1c2123";
    ctx.strokeStyle = "rgba(202, 164, 92, 0.45)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(-9, -15, 18, 30, 4);
    ctx.fill();
    ctx.stroke();

    // Mounting bolts
    ctx.fillStyle = PALETTE.brassBright;
    ctx.beginPath();
    ctx.arc(0, -9, 2, 0, Math.PI * 2);
    ctx.arc(0, 9, 2, 0, Math.PI * 2);
    ctx.fill();

    // Brass fairlead anchor ring
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.panelDark;
    ctx.fill();
    ctx.strokeStyle = tension > 0.55 || tautTimer > 0 ? PALETTE.tealBright : PALETTE.brassBright;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.restore();
  }

  function drawAnchorChain(x1, y1, x2, y2, offset, tension, tautTimer = 0, tautStrength = 0, twangPhase = 0) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;

    const tautNorm = Math.min(1, tautTimer * 2.2) * tautStrength;
    const twangOffset =
      tautNorm > 0 ? Math.sin(twangPhase) * 2.8 * tautNorm : 0;
    // Snap straight when taut after a successful strike; sag naturally when slack
    const sag = (1 - Math.max(tension, tautNorm)) * 16 + twangOffset;
    const spacing = CAPSTAN_CONFIG.chainLinkSpacing;
    const normalizedOffset = ((offset % spacing) + spacing) % spacing;
    const linkCount = Math.ceil(dist / spacing) + 1;

    ctx.save();

    // Subtle chain shadow cast onto the attic wall
    ctx.strokeStyle = "rgba(5, 3, 2, 0.45)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + 4);
    ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + sag + 6, x2, y2 + 4);
    ctx.stroke();

    // Glowing taut tension core line after a successful strike
    if (tautNorm > 0.05) {
      ctx.strokeStyle =
        tautStrength > 0.6
          ? `rgba(92, 230, 224, ${0.55 * tautNorm})`
          : `rgba(232, 168, 92, ${0.35 * tautNorm})`;
      ctx.lineWidth = tautStrength > 0.6 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + sag, x2, y2);
      ctx.stroke();
    }

    // Alternating flat & edge-on oval metallic links animated along the chain curve
    for (let i = -1; i <= linkCount; i++) {
      const distAlong = i * spacing + normalizedOffset;
      const t = distAlong / dist;
      if (t < 0 || t > 1) continue;

      // Quadratic Bezier point
      const mt = 1 - t;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 + sag;
      const px = mt * mt * x1 + 2 * mt * t * mx + t * t * x2;
      const py = mt * mt * y1 + 2 * mt * t * my + t * t * y2;

      // Tangent angle
      const tx = 2 * mt * (mx - x1) + 2 * t * (x2 - mx);
      const ty = 2 * mt * (my - y1) + 2 * t * (y2 - my);
      const angle = Math.atan2(ty, tx);

      const isFlatLink = (i + Math.floor(offset / spacing)) % 2 === 0;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);

      if (isFlatLink) {
        ctx.fillStyle = PALETTE.panelDark;
        ctx.strokeStyle =
          tautNorm > 0.25 && tautStrength > 0.6
            ? "#96fffb"
            : tension > 0.65
              ? "#d8bd80"
              : PALETTE.brassMid;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(-7, -4.5, 14, 9, 4.5);
        ctx.stroke();

        // Top metallic specular glint
        ctx.strokeStyle =
          tautNorm > 0.25 || tension > 0.65
            ? "rgba(92, 230, 224, 0.75)"
            : PALETTE.brassHighlight;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(-4, -3.5);
        ctx.lineTo(4, -3.5);
        ctx.stroke();
      } else {
        // Edge-on connecting link
        ctx.fillStyle =
          tautNorm > 0.25 && tautStrength > 0.6
            ? PALETTE.tealBright
            : PALETTE.brassBright;
        ctx.strokeStyle = PALETTE.brassDeep;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(-5.5, -2.2, 11, 4.4, 2.2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  // Deterministic translucent directional water streaks flowing inside the channel
  const WATER_STREAKS = Array.from({ length: 16 }, (_, i) => ({
    laneX: 16 + ((i * 37) % (CHANNEL_LAYOUT.w - 32)),
    offsetY: (i * 53) % CHANNEL_LAYOUT.h,
    len: 20 + (i % 4) * 12,
    speed: 0.72 + (i % 5) * 0.18,
    width: i % 3 === 0 ? 2.2 : 1.3,
    alpha: 0.18 + (i % 4) * 0.08,
  }));

  function drawChannel() {
    const ch = CHANNEL_LAYOUT;
    const cur = game.current;
    const isFlood = cur.phase === "FLOOD";
    const nextPhase = isFlood ? "EBB" : "FLOOD";
    const isWarning = cur.timeLeft <= 2.0;
    const warningPulse = isWarning ? 0.5 + 0.5 * Math.sin(bgTime * 14) : 0;
    const nextColorRgb = isFlood ? "232, 168, 92" : "92, 230, 224";
    const activeColorRgb = isFlood ? "92, 230, 224" : "232, 168, 92";
    const carriageY = ch.anchorY;

    ctx.save();

    // Outer carved channel housing shadow
    ctx.fillStyle = "rgba(5, 3, 2, 0.55)";
    ctx.beginPath();
    ctx.roundRect(ch.x - 10, ch.y - 4, ch.w + 20, ch.h + 12, 8);
    ctx.fill();

    // Outer stone/wood channel frame (pulses with upcoming phase color during reversal warning)
    ctx.fillStyle = "#1d1a18";
    ctx.strokeStyle = isWarning
      ? `rgba(${nextColorRgb}, ${0.42 + warningPulse * 0.5})`
      : "rgba(202, 164, 92, 0.35)";
    ctx.lineWidth = isWarning ? 2.8 : 2;
    ctx.beginPath();
    ctx.roundRect(ch.x - 8, ch.y, ch.w + 16, ch.h, 8);
    ctx.fill();
    ctx.stroke();

    // Recessed inner channel trough
    const troughGrad = ctx.createLinearGradient(ch.x, ch.y, ch.x + ch.w, ch.y);
    troughGrad.addColorStop(0, "#0b1012");
    troughGrad.addColorStop(0.5, isFlood ? "#12262a" : "#221a14");
    troughGrad.addColorStop(1, "#0b1012");
    ctx.fillStyle = troughGrad;
    ctx.beginPath();
    ctx.roundRect(ch.x, ch.y + 6, ch.w, ch.h - 12, 5);
    ctx.fill();

    // Clipped animated directional water streaks, chevrons, & reversal warning strobes
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(ch.x + 6, ch.y + 8, ch.w - 12, ch.h - 16, 4);
    ctx.clip();

    // Subtle directional chevrons
    const stepY = 38;
    const scroll = ((cur.flowOffset % stepY) + stepY) % stepY;
    const chevAlpha = 0.14 + cur.reverseFlash * 0.22;
    ctx.strokeStyle = `rgba(${activeColorRgb}, ${chevAlpha})`;
    ctx.lineWidth = 1.8;

    for (let y = ch.y - stepY + scroll; y < ch.y + ch.h + stepY; y += stepY) {
      const tipY = isFlood ? y - 7 : y + 7;
      ctx.beginPath();
      ctx.moveTo(ch.x + 30, y);
      ctx.lineTo(ch.cx, tipY);
      ctx.lineTo(ch.x + ch.w - 30, y);
      ctx.stroke();
    }

    // Animated directional water streaks flowing with the active current
    const streakSpan = ch.h + 40;
    for (const s of WATER_STREAKS) {
      const sy =
        ch.y -
        20 +
        (((s.offsetY + cur.flowOffset * s.speed) % streakSpan) + streakSpan) %
          streakSpan;
      const sx = ch.x + s.laneX;
      const tailY = isFlood ? sy + s.len : sy - s.len;

      const sGrad = ctx.createLinearGradient(sx, sy, sx, tailY);
      const peakAlpha = Math.min(0.65, s.alpha + cur.reverseFlash * 0.2);
      sGrad.addColorStop(0, `rgba(${activeColorRgb}, ${peakAlpha})`);
      sGrad.addColorStop(1, `rgba(${activeColorRgb}, 0)`);

      ctx.strokeStyle = sGrad;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, tailY);
      ctx.stroke();

      // Tiny leading crest dot on each water streak
      ctx.fillStyle = `rgba(${activeColorRgb}, ${peakAlpha * 0.85})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.width * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pre-reversal edge warning strobes inside channel walls
    if (isWarning) {
      const edgeAlpha = 0.08 + warningPulse * 0.22;
      const leftEdge = ctx.createLinearGradient(ch.x, 0, ch.x + 28, 0);
      leftEdge.addColorStop(0, `rgba(${nextColorRgb}, ${edgeAlpha})`);
      leftEdge.addColorStop(1, `rgba(${nextColorRgb}, 0)`);
      ctx.fillStyle = leftEdge;
      ctx.fillRect(ch.x, ch.y, 28, ch.h);

      const rightEdge = ctx.createLinearGradient(ch.x + ch.w, 0, ch.x + ch.w - 28, 0);
      rightEdge.addColorStop(0, `rgba(${nextColorRgb}, ${edgeAlpha})`);
      rightEdge.addColorStop(1, `rgba(${nextColorRgb}, 0)`);
      ctx.fillStyle = rightEdge;
      ctx.fillRect(ch.x + ch.w - 28, ch.y, 28, ch.h);
    }

    // Crisp full-trough shimmer flash right when the tide reverses
    if (cur.reverseFlash > 0.02) {
      ctx.fillStyle = `rgba(${activeColorRgb}, ${cur.reverseFlash * 0.22})`;
      ctx.fillRect(ch.x, ch.y, ch.w, ch.h);
    }
    ctx.restore();

    // Subtle inlaid marimba-style horizontal soundbar ribs inside the channel
    const ribCount = 7;
    const ribSpacing = (ch.h - 36) / (ribCount - 1);
    for (let i = 0; i < ribCount; i++) {
      const ry = ch.y + 18 + i * ribSpacing;
      ctx.fillStyle = "rgba(45, 179, 176, 0.12)";
      ctx.fillRect(ch.x + 14, ry - 2, ch.w - 28, 4);
      ctx.strokeStyle = "rgba(92, 230, 224, 0.18)";
      ctx.lineWidth = 0.75;
      ctx.strokeRect(ch.x + 14, ry - 2, ch.w - 28, 4);
    }

    // Center vertical brass guide track
    ctx.fillStyle = "rgba(202, 164, 92, 0.25)";
    ctx.fillRect(ch.cx - 2, ch.y + 12, 4, ch.h - 24);

    // Left and right inner brass rail edges
    ctx.strokeStyle = "rgba(202, 164, 92, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ch.x + 4, ch.y + 8);
    ctx.lineTo(ch.x + 4, ch.y + ch.h - 8);
    ctx.moveTo(ch.x + ch.w - 4, ch.y + 8);
    ctx.lineTo(ch.x + ch.w - 4, ch.y + ch.h - 8);
    ctx.stroke();

    // Horizontal steel guide rod supporting the sliding anchor carriage
    ctx.fillStyle = "#3a4549";
    ctx.fillRect(ch.x + 6, carriageY - 4, ch.w - 12, 8);
    ctx.fillStyle = "rgba(215, 228, 228, 0.25)";
    ctx.fillRect(ch.x + 6, carriageY - 4, ch.w - 12, 2);

    // Goal dock finish line at top of channel, start marker, & fail boundary at bottom (tighter on Level 2)
    const bounds = getLevelBounds();
    ctx.save();
    // Subtle tighter lateral bumper rails on Level 2 showing reduced sway margin
    if (game.level === 2) {
      const bumperW = (ch.w - bounds.maxOffset * 2 - BARGE_CONFIG.length) / 2;
      if (bumperW > 2) {
        ctx.fillStyle = "rgba(224, 108, 117, 0.14)";
        ctx.fillRect(ch.x + 6, ch.y + 8, bumperW, ch.h - 16);
        ctx.fillRect(ch.x + ch.w - 6 - bumperW, ch.y + 8, bumperW, ch.h - 16);
      }
    }

    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = PALETTE.tealBright;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ch.x + 8, bounds.goalY);
    ctx.lineTo(ch.x + ch.w - 8, bounds.goalY);
    ctx.stroke();

    ctx.strokeStyle = "rgba(202, 164, 92, 0.35)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(ch.x + 12, BARGE_CONFIG.startY);
    ctx.lineTo(ch.x + ch.w - 12, BARGE_CONFIG.startY);
    ctx.stroke();

    // Fail boundary hazard strip & dashed coral line
    const failDist = bounds.failY - (game.barge.position.y - game.barge.movement.bobOffset);
    const dangerPulse = failDist < 36 ? 0.55 + 0.45 * Math.sin(bgTime * 14) : 0.72;
    ctx.fillStyle = `rgba(224, 108, 117, ${failDist < 36 ? 0.2 * dangerPulse : 0.1})`;
    ctx.fillRect(ch.x + 6, bounds.failY, ch.w - 12, ch.y + ch.h - 6 - bounds.failY);

    ctx.strokeStyle = `rgba(224, 108, 117, ${dangerPulse})`;
    ctx.lineWidth = failDist < 36 ? 2.6 : 1.9;
    ctx.beginPath();
    ctx.moveTo(ch.x + 8, bounds.failY);
    ctx.lineTo(ch.x + ch.w - 8, bounds.failY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = PALETTE.tealBright;
    ctx.fillText("DOCK GATE", ch.cx, bounds.goalY - 4);

    ctx.textBaseline = "top";
    ctx.fillStyle = `rgba(224, 108, 117, ${Math.min(1, dangerPulse + 0.15)})`;
    ctx.fillText("FAIL BOUNDARY", ch.cx, bounds.failY + 2);
    ctx.restore();

    // Channel label etched on top header bar
    ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fillText("RESONANCE CHANNEL", ch.cx, ch.y - 12);

    // Tide direction gauge, bi-directional force needle, & reversal countdown below channel
    const curRatio = Math.max(0, Math.min(1, cur.timeLeft / Math.max(0.1, cur.duration)));
    const curColor = isFlood ? PALETTE.tealBright : "#e8a85c";
    const warnColor = isFlood ? "#e8a85c" : PALETTE.tealBright;
    const panelW = 248;
    const panelH = 42;
    const panelX = ch.cx - panelW / 2;
    const panelY = ch.y + ch.h + 10;

    ctx.fillStyle = "rgba(12, 16, 18, 0.88)";
    ctx.strokeStyle = isWarning
      ? `rgba(${nextColorRgb}, ${0.55 + warningPulse * 0.45})`
      : isFlood
        ? "rgba(92, 230, 224, 0.4)"
        : "rgba(232, 168, 92, 0.45)";
    ctx.lineWidth = isWarning ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.roundRect(panelX, panelY, panelW, panelH, 7);
    ctx.fill();
    ctx.stroke();

    // Top row: active tide & reversal countdown / warning banner
    ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isWarning
      ? warningPulse > 0.45
        ? warnColor
        : PALETTE.textLight
      : curColor;
    const headerText = isWarning
      ? `⚠ REVERSING → ${nextPhase}  ${cur.timeLeft.toFixed(1)}s`
      : `${isFlood ? "▲ FLOOD ASSIST" : "▼ EBB PUSHBACK"}  •  REV IN ${cur.timeLeft.toFixed(1)}s`;
    ctx.fillText(headerText, ch.cx, panelY + 11);

    // Middle row: bi-directional tide direction gauge (EBB left <-> FLOOD right)
    const gaugeW = 140;
    const gaugeH = 6;
    const gaugeX = ch.cx - gaugeW / 2;
    const gaugeY = panelY + 22;
    const maxRefForce = Math.max(86, cur.targetStrength);
    const forceNorm = Math.max(-1, Math.min(1, -cur.force / maxRefForce)); // +1 FLOOD (right), -1 EBB (left)

    ctx.font = '700 8px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "right";
    ctx.fillStyle = !isFlood ? "#e8a85c" : PALETTE.textMuted;
    ctx.fillText("EBB ▼", gaugeX - 7, gaugeY + 3);

    ctx.textAlign = "left";
    ctx.fillStyle = isFlood ? PALETTE.tealBright : PALETTE.textMuted;
    ctx.fillText("▲ FLOOD", gaugeX + gaugeW + 7, gaugeY + 3);

    // Gauge track
    ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
    ctx.beginPath();
    ctx.roundRect(gaugeX, gaugeY, gaugeW, gaugeH, 3);
    ctx.fill();

    // Active directional fill from center
    const barHalf = gaugeW / 2;
    const fillW = Math.abs(forceNorm) * barHalf;
    const fillX = forceNorm >= 0 ? ch.cx : ch.cx - fillW;
    ctx.fillStyle = forceNorm >= 0 ? PALETTE.tealBright : "#e8a85c";
    ctx.beginPath();
    ctx.roundRect(fillX, gaugeY, Math.max(2, fillW), gaugeH, 3);
    ctx.fill();

    // Center tick mark
    ctx.fillStyle = "rgba(215, 228, 228, 0.65)";
    ctx.fillRect(ch.cx - 0.75, gaugeY - 2, 1.5, gaugeH + 4);

    // Bottom edge: depleting reversal countdown bar
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(panelX + 10, panelY + panelH - 7, panelW - 20, 3);
    ctx.fillStyle = isWarning ? warnColor : curColor;
    ctx.fillRect(
      panelX + 10,
      panelY + panelH - 7,
      (panelW - 20) * curRatio,
      3
    );

    ctx.restore();
  }

  function drawWoodenBarge() {
    const barge = game.barge;
    const { x, y } = barge.position;
    const halfL = BARGE_CONFIG.length / 2;
    const halfB = BARGE_CONFIG.beam / 2;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(barge.movement.tilt);

    // 1. Deep hull shadow inside the channel trough
    ctx.fillStyle = "rgba(4, 3, 2, 0.62)";
    ctx.beginPath();
    ctx.moveTo(-halfL + 10, -halfB + 6);
    ctx.lineTo(halfL - 10, -halfB + 6);
    ctx.quadraticCurveTo(halfL + 8, 6, halfL - 10, halfB + 8);
    ctx.lineTo(-halfL + 10, halfB + 8);
    ctx.quadraticCurveTo(-halfL - 8, 6, -halfL + 10, -halfB + 6);
    ctx.closePath();
    ctx.fill();

    // 2. Heavy curved outer timber hull
    const hullGrad = ctx.createLinearGradient(0, -halfB, 0, halfB);
    hullGrad.addColorStop(0, "#754c2e");
    hullGrad.addColorStop(0.25, "#593720");
    hullGrad.addColorStop(0.75, "#3a2314");
    hullGrad.addColorStop(1, "#22130b");

    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = "#1a0f08";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-halfL + 12, -halfB);
    ctx.lineTo(halfL - 12, -halfB);
    ctx.quadraticCurveTo(halfL + 4, 0, halfL - 12, halfB);
    ctx.lineTo(-halfL + 12, halfB);
    ctx.quadraticCurveTo(-halfL - 4, 0, -halfL + 12, -halfB);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Recessed planked deck surface
    const deckL = halfL - 13;
    const deckB = halfB - 6;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-deckL + 8, -deckB);
    ctx.lineTo(deckL - 8, -deckB);
    ctx.quadraticCurveTo(deckL + 5, 0, deckL - 8, deckB);
    ctx.lineTo(-deckL + 8, deckB);
    ctx.quadraticCurveTo(-deckL - 5, 0, -deckL + 8, -deckB);
    ctx.closePath();
    ctx.fillStyle = "#482d1b";
    ctx.fill();
    ctx.clip();

    // Lengthwise deck plank seams & iron nails
    const plankRows = 5;
    for (let i = 1; i < plankRows; i++) {
      const py = -deckB + (i / plankRows) * deckB * 2;
      ctx.strokeStyle = "rgba(18, 10, 5, 0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-deckL - 6, py);
      ctx.lineTo(deckL + 6, py);
      ctx.stroke();

      // Subtle warm plank rim highlight
      ctx.strokeStyle = "rgba(218, 168, 114, 0.14)";
      ctx.beginPath();
      ctx.moveTo(-deckL - 6, py + 1.2);
      ctx.lineTo(deckL + 6, py + 1.2);
      ctx.stroke();
    }

    // Iron nails at deck plank ends
    ctx.fillStyle = "rgba(20, 18, 16, 0.7)";
    for (let i = 0; i < plankRows; i++) {
      const py = -deckB + ((i + 0.5) / plankRows) * deckB * 2;
      ctx.fillRect(-deckL + 6, py - 1, 2, 2);
      ctx.fillRect(deckL - 8, py - 1, 2, 2);
    }

    // Crosswise heavy timber thwart ribs
    const ribs = [-22, 0, 22];
    for (const rx of ribs) {
      ctx.fillStyle = "#331e11";
      ctx.fillRect(rx - 2, -deckB, 4, deckB * 2);
      ctx.fillStyle = "rgba(218, 168, 114, 0.16)";
      ctx.fillRect(rx - 2, -deckB, 1, deckB * 2);
    }

    ctx.restore();

    // Gunwale inner brass molding rim
    ctx.strokeStyle = "rgba(202, 164, 92, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-deckL + 8, -deckB);
    ctx.lineTo(deckL - 8, -deckB);
    ctx.quadraticCurveTo(deckL + 5, 0, deckL - 8, deckB);
    ctx.lineTo(-deckL + 8, deckB);
    ctx.quadraticCurveTo(-deckL - 5, 0, -deckL + 8, -deckB);
    ctx.closePath();
    ctx.stroke();

    // 4. Center cargo cradle with stacked marimba resonator bars & iron strap
    ctx.fillStyle = "#22140b";
    ctx.strokeStyle = "rgba(202, 164, 92, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-20, -13, 40, 26, 3);
    ctx.fill();
    ctx.stroke();

    // Tuned teal/brass marimba bars carried aboard the barge
    const barColors = [PALETTE.brassMid, PALETTE.tealMain, PALETTE.brassBright, PALETTE.tealBright];
    for (let i = 0; i < 4; i++) {
      const by = -9 + i * 5.6;
      const bw = 32 - i * 2.5;
      ctx.fillStyle = barColors[i];
      ctx.fillRect(-bw / 2, by, bw, 3.6);
    }

    // Iron cargo tie-down strap with brass rivets
    ctx.fillStyle = "#202628";
    ctx.fillRect(-2, -14, 4, 28);
    ctx.fillStyle = PALETTE.brassBright;
    ctx.beginPath();
    ctx.arc(0, -11, 1.5, 0, Math.PI * 2);
    ctx.arc(0, 11, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // 5. Left & right bow/stern brass mooring bollards (where anchor chains tie in)
    const bollardX = halfL - 10;
    for (const dir of [-1, 1]) {
      const bx = dir * bollardX;
      const sideTension = dir < 0 ? barge.chainTension.left : barge.chainTension.right;

      // Brass bumper band
      ctx.fillStyle = sideTension > 0.6 ? PALETTE.tealBright : PALETTE.brassBright;
      ctx.beginPath();
      ctx.arc(bx, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.brassDeep;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Bollard center cap
      ctx.fillStyle = "#231a12";
      ctx.beginPath();
      ctx.arc(bx, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Soft teal deck lantern indicator centered on the cargo strap
    const glowGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, 16);
    glowGrad.addColorStop(0, "rgba(92, 230, 224, 0.45)");
    glowGrad.addColorStop(1, "rgba(92, 230, 224, 0)");
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawDampeners() {
    const capDamp = game.dampeners.capstan;
    const laneDamp = game.dampeners.lane;
    const ch = CHANNEL_LAYOUT;
    const pulse = 0.5 + 0.5 * Math.sin(bgTime * 7);

    ctx.save();

    // --- 1. Barge-lane horizontal sweeper rail & felt-brass dampener block ---
    ctx.strokeStyle = "rgba(224, 108, 117, 0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ch.x + 8, laneDamp.y);
    ctx.lineTo(ch.x + ch.w - 8, laneDamp.y);
    ctx.stroke();

    // Acoustic muting zone aura behind the barge lane sweeper
    ctx.fillStyle = game.dampeners.bargeOverlap
      ? `rgba(224, 108, 117, ${0.24 + pulse * 0.14})`
      : `rgba(232, 168, 92, ${0.12 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.roundRect(
      laneDamp.x - laneDamp.halfW - 6,
      laneDamp.y - laneDamp.halfH - 5,
      (laneDamp.halfW + 6) * 2,
      (laneDamp.halfH + 5) * 2,
      7
    );
    ctx.fill();

    // Heavy brass & dark felt sweeper block
    ctx.fillStyle = "#2b1c18";
    ctx.strokeStyle = game.dampeners.bargeOverlap ? "#e06c75" : "#e8a85c";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(
      laneDamp.x - laneDamp.halfW,
      laneDamp.y - laneDamp.halfH,
      laneDamp.halfW * 2,
      laneDamp.halfH * 2,
      5
    );
    ctx.fill();
    ctx.stroke();

    // Muted wave slash icon on sweeper block
    ctx.font = '700 8px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = game.dampeners.bargeOverlap ? "#ffb3b8" : "#f0c98d";
    ctx.fillText("DAMP", laneDamp.x, laneDamp.y + 0.5);

    // --- 2. Overhead capstan-node sweeper wire & pendulum dampener ---
    ctx.strokeStyle = "rgba(232, 168, 92, 0.24)";
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(capDamp.minX, capDamp.y);
    ctx.lineTo(capDamp.maxX, capDamp.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compute exact instantaneous velocity for predictive movement telegraphs
    const speedScale = game.mode === MODES.HARD.id ? 1.2 : 1.0;
    const capAmp = (capDamp.maxX - capDamp.minX) * 0.5;
    const capOmega = capDamp.speed * speedScale;
    const capVx = capAmp * Math.cos(capDamp.phase) * capOmega;
    const capDir = capVx >= 0 ? 1 : -1;

    // Predictive ghost rings projecting future dampener positions along the sine sweep
    const leadTimes = [0.35, 0.7];
    for (let i = 0; i < leadTimes.length; i++) {
      const futurePhase = capDamp.phase + capOmega * leadTimes[i];
      const futureX = capDamp.minX + (0.5 + 0.5 * Math.sin(futurePhase)) * (capDamp.maxX - capDamp.minX);
      const ghostAlpha = i === 0 ? 0.34 : 0.18;

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(futureX, capDamp.y, 26 - i * 4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 168, 92, ${ghostAlpha})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Subtle directional velocity chevron arrow showing which way MUTE puck is heading
    ctx.save();
    ctx.strokeStyle = "rgba(232, 168, 92, 0.78)";
    ctx.lineWidth = 2.2;
    const arrowX = capDamp.x + capDir * 28;
    ctx.beginPath();
    ctx.moveTo(arrowX - capDir * 6, capDamp.y - 6);
    ctx.lineTo(arrowX, capDamp.y);
    ctx.lineTo(arrowX - capDir * 6, capDamp.y + 6);
    ctx.stroke();
    ctx.restore();

    // Animated danger rings, proximity bars, & warning indicators around capstans BEFORE dampener arrives
    for (const node of [game.leftCapstan, game.rightCapstan]) {
      const dist = Math.abs(node.x - capDamp.x);
      const approaching = (node.x - capDamp.x) * capVx > 0;
      const warnRange = 260;
      const isIncoming = !node.damped && approaching && dist < warnRange;
      const isThreatened = node.damped || node.stallTimer > 0 || isIncoming;

      if (!isThreatened) continue;

      const urgency = node.damped || node.stallTimer > 0
        ? 1
        : Math.max(0, Math.min(1, 1 - dist / warnRange));
      const fastPulse = 0.5 + 0.5 * Math.sin(bgTime * (6 + urgency * 12));
      const ringRgb = urgency > 0.62 || node.damped || node.stallTimer > 0
        ? "224, 108, 117"
        : "232, 168, 92";

      // Rotating dashed danger ring tightening toward the capstan as dampener closes in
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(bgTime * (1.2 + urgency * 2.4) * (node.side < 0 ? -1 : 1));
      ctx.setLineDash([10, 8]);
      const dangerR = CAPSTAN_CONFIG.hitRadius + 16 - urgency * 14 + fastPulse * 3;
      ctx.beginPath();
      ctx.arc(0, 0, dangerR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${ringRgb}, ${0.32 + urgency * 0.48 + fastPulse * 0.16})`;
      ctx.lineWidth = 1.6 + urgency * 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Secondary inner danger fill halo during imminent / active threat
      if (urgency > 0.45) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, CAPSTAN_CONFIG.radius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ringRgb}, ${(urgency - 0.35) * (0.45 + fastPulse * 0.35)})`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // Warning indicator label & compact proximity fill bar
      ctx.font = '800 10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = `rgba(${ringRgb}, ${0.78 + fastPulse * 0.22})`;
      const badge = node.stallTimer > 0
        ? "⚠ STALLED"
        : node.damped
          ? "⚠ DAMPED"
          : node.side < 0
            ? "INCOMING ◄"
            : "► INCOMING";
      const badgeY = node.y + CAPSTAN_CONFIG.hitRadius + 10;
      ctx.fillText(badge, node.x, badgeY);

      if (isIncoming) {
        const barW = 74;
        const barX = node.x - barW / 2;
        const barY = badgeY + 6;
        ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
        ctx.fillRect(barX, barY, barW, 2.5);
        ctx.fillStyle = `rgb(${ringRgb})`;
        ctx.fillRect(barX, barY, barW * urgency, 2.5);
      }
    }

    // Moving acoustic muting field centered on capDamp.x
    const capOverlap = game.leftCapstan.damped || game.rightCapstan.damped;
    ctx.beginPath();
    ctx.arc(capDamp.x, capDamp.y, 44 + pulse * 6, 0, Math.PI * 2);
    ctx.fillStyle = capOverlap
      ? `rgba(224, 108, 117, ${0.18 + pulse * 0.1})`
      : `rgba(232, 168, 92, ${0.09 + pulse * 0.05})`;
    ctx.fill();
    ctx.strokeStyle = capOverlap
      ? `rgba(224, 108, 117, ${0.65 + pulse * 0.25})`
      : "rgba(232, 168, 92, 0.45)";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Inner felt damper puck
    ctx.beginPath();
    ctx.arc(capDamp.x, capDamp.y, 16, 0, Math.PI * 2);
    ctx.fillStyle = "#2b1c18";
    ctx.fill();
    ctx.strokeStyle = capOverlap ? "#e06c75" : PALETTE.brassBright;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '800 8px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = capOverlap ? "#ffb3b8" : PALETTE.brassBright;
    ctx.fillText("MUTE", capDamp.x, capDamp.y + 0.5);

    ctx.restore();
  }

  function drawCapstanNode(node, isHeld, labelText) {
    const { x, y, angle, side, hover, flash, tension, pawlBounce } = node;
    const outerR = CAPSTAN_CONFIG.radius;
    const drumR = CAPSTAN_CONFIG.drumRadius;
    const hitR = CAPSTAN_CONFIG.hitRadius;

    ctx.save();

    // Fixed iron mounting baseplate behind the capstan drum
    ctx.fillStyle = "rgba(6, 4, 3, 0.52)";
    ctx.beginPath();
    ctx.arc(x, y + 6, outerR + 14, 0, Math.PI * 2);
    ctx.fill();

    const plateGrad = ctx.createRadialGradient(x - 16, y - 16, 10, x, y, outerR + 12);
    plateGrad.addColorStop(0, "#2f3335");
    plateGrad.addColorStop(1, "#171a1c");
    ctx.fillStyle = plateGrad;
    ctx.strokeStyle = "rgba(202, 164, 92, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, outerR + 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4 bolted brass rivets on the stationary baseplate
    for (let b = 0; b < 4; b++) {
      const ba = b * (Math.PI / 2) + Math.PI / 4;
      const bx = x + Math.cos(ba) * (outerR + 4);
      const by = y + Math.sin(ba) * (outerR + 4);
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.brassBright;
      ctx.fill();
      ctx.strokeStyle = PALETTE.brassDeep;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Subtle tension gauge arc around the hit ring
    const gaugeStart = side < 0 ? Math.PI * 0.7 : -Math.PI * 0.3;
    const gaugeSpan = Math.PI * 0.6 * tension;
    ctx.beginPath();
    ctx.arc(x, y, hitR + 6, gaugeStart, gaugeStart + Math.PI * 0.6);
    ctx.strokeStyle = "rgba(92, 230, 224, 0.14)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, hitR + 6, gaugeStart, gaugeStart + gaugeSpan);
    ctx.strokeStyle = tension > 0.7 ? PALETTE.brassBright : PALETTE.tealBright;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Interactive hover / active glow ring
    ctx.beginPath();
    ctx.setLineDash([5, 6]);
    ctx.arc(x, y, hitR, 0, Math.PI * 2);
    ctx.strokeStyle =
      hover || isHeld || flash > 0
        ? `rgba(92, 230, 224, ${Math.min(0.85, 0.38 + flash * 0.45 + (isHeld ? 0.25 : 0))})`
        : "rgba(92, 230, 224, 0.2)";
    ctx.lineWidth = hover || isHeld || flash > 0 ? 2.2 : 1.25;
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating ratchet wheel + wooden winding drum + spoked handles
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Outer toothed ratchet ring
    const teeth = CAPSTAN_CONFIG.ratchetTeeth;
    const step = (Math.PI * 2) / teeth;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = i * step;
      const a1 = a0 + step * 0.35;
      const a2 = a0 + step * 0.65;
      const rIn = outerR - 5;
      const rOut = outerR + 3;
      if (i === 0) {
        ctx.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      } else {
        ctx.lineTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      }
      ctx.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
      ctx.lineTo(Math.cos(a2) * rIn, Math.sin(a2) * rIn);
    }
    ctx.closePath();
    ctx.fillStyle = "#5c4422";
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassBright;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 6 spoked capstan handles
    for (let i = 0; i < CAPSTAN_CONFIG.spokeCount; i++) {
      const a = (i * Math.PI * 2) / CAPSTAN_CONFIG.spokeCount;
      ctx.save();
      ctx.rotate(a);

      const barGrad = ctx.createLinearGradient(0, -5, 0, 5);
      barGrad.addColorStop(0, PALETTE.beamWarm);
      barGrad.addColorStop(0.5, PALETTE.beamMid);
      barGrad.addColorStop(1, PALETTE.beamDark);
      ctx.fillStyle = barGrad;
      ctx.fillRect(14, -4.5, hitR - 26, 9);
      ctx.strokeStyle = "rgba(232, 184, 128, 0.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(14, -4.5, hitR - 26, 9);

      // Brass/teal knob grip
      ctx.beginPath();
      ctx.arc(hitR - 10, 0, 8, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.tealMain : PALETTE.brassMid;
      ctx.fill();
      ctx.strokeStyle = i % 2 === 0 ? PALETTE.tealBright : PALETTE.brassBright;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.restore();
    }

    // Inner grooved wooden winding drum
    const drumGrad = ctx.createRadialGradient(-drumR * 0.25, -drumR * 0.25, 8, 0, 0, drumR);
    drumGrad.addColorStop(0, "#634027");
    drumGrad.addColorStop(0.65, "#3b2517");
    drumGrad.addColorStop(1, "#1e120b");
    ctx.beginPath();
    ctx.arc(0, 0, drumR, 0, Math.PI * 2);
    ctx.fillStyle = drumGrad;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassMid;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Subtle concentric drum coil grooves
    ctx.strokeStyle = "rgba(18, 10, 6, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, drumR * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, drumR * 0.64, 0, Math.PI * 2);
    ctx.stroke();

    // Directional teal index notch
    ctx.fillStyle = PALETTE.tealBright;
    ctx.beginPath();
    ctx.moveTo(0, -drumR + 5);
    ctx.lineTo(-6, -drumR + 17);
    ctx.lineTo(6, -drumR + 17);
    ctx.closePath();
    ctx.fill();

    // Bolted brass center hub
    const hubGrad = ctx.createRadialGradient(-5, -5, 2, 0, 0, 20);
    hubGrad.addColorStop(0, PALETTE.brassBright);
    hubGrad.addColorStop(0.7, PALETTE.brassMid);
    hubGrad.addColorStop(1, PALETTE.brassDeep);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassHighlight;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Hub bolts
    for (let h = 0; h < 6; h++) {
      const ha = (h * Math.PI * 2) / 6;
      ctx.beginPath();
      ctx.arc(Math.cos(ha) * 13, Math.sin(ha) * 13, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.brassDeep;
      ctx.fill();
    }

    // Center axle pin
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.panelDark;
    ctx.fill();

    ctx.restore();

    // Fixed mechanical ratchet pawl mounted at top of drum (kicks on each tooth)
    ctx.save();
    ctx.translate(x, y - outerR - 8);
    ctx.rotate(side * (-0.18 - pawlBounce * 0.2));
    ctx.fillStyle = "#2b3033";
    ctx.strokeStyle = PALETTE.brassBright;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.lineTo(6, -4);
    ctx.lineTo(side * -2, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fill();
    ctx.restore();

    // Node label below capstan
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isHeld || hover ? PALETTE.tealBright : PALETTE.textMuted;
    ctx.fillText(labelText, x, y + hitR + 24);

    ctx.restore();
  }

  function renderPlaying() {
    const ch = CHANNEL_LAYOUT;
    const leftNode = game.leftCapstan;
    const rightNode = game.rightCapstan;
    const barge = game.barge;
    const bollardOffset = BARGE_CONFIG.length / 2 - 10;

    // 1. Central recessed channel trough
    drawChannel();

    // 2. Animated anchor chains from each capstan drum tangent -> channel wall anchor -> barge bollard
    const leftAnchorX = ch.x;
    const rightAnchorX = ch.x + ch.w;
    const chainY = ch.anchorY;

    drawAnchorChain(
      leftNode.x + CAPSTAN_CONFIG.drumRadius - 6,
      leftNode.y,
      leftAnchorX,
      chainY,
      leftNode.chainOffset,
      barge.chainTension.left,
      leftNode.tautTimer,
      leftNode.tautStrength,
      leftNode.twangPhase
    );
    drawAnchorChain(
      leftAnchorX,
      chainY,
      barge.position.x - bollardOffset,
      barge.position.y,
      leftNode.chainOffset,
      barge.chainTension.left,
      leftNode.tautTimer,
      leftNode.tautStrength,
      leftNode.twangPhase
    );

    drawAnchorChain(
      rightAnchorX,
      chainY,
      rightNode.x - CAPSTAN_CONFIG.drumRadius + 6,
      rightNode.y,
      rightNode.chainOffset,
      barge.chainTension.right,
      rightNode.tautTimer,
      rightNode.tautStrength,
      rightNode.twangPhase
    );
    drawAnchorChain(
      barge.position.x + bollardOffset,
      barge.position.y,
      rightAnchorX,
      chainY,
      rightNode.chainOffset,
      barge.chainTension.right,
      rightNode.tautTimer,
      rightNode.tautStrength,
      rightNode.twangPhase
    );

    // Layered barge wake foam streaks & trailing droplets behind the stern
    ctx.save();
    for (const w of game.wake) {
      const a = Math.max(0, w.alpha);
      if (w.r > 0) {
        ctx.fillStyle = `rgba(180, 245, 242, ${a})`;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(92, 230, 224, ${a})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(w.x - w.w / 2, w.y);
        ctx.lineTo(w.x + w.w / 2, w.y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Expanding concentric acoustic ripple rings from the marimba barge cargo bay
    ctx.save();
    for (const ar of game.acousticRipples) {
      const a = Math.max(0, ar.alpha);
      ctx.strokeStyle = `rgba(${ar.color}, ${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ar.x, ar.y, ar.radius, 0, Math.PI * 2);
      ctx.stroke();
      if (ar.doubleRing && ar.radius > 16) {
        ctx.strokeStyle = `rgba(202, 164, 92, ${a * 0.65})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(ar.x, ar.y, ar.radius - 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 3. Detailed heavy wooden barge floating inside the channel
    drawWoodenBarge();

    // 3b. Level 2 moving off-beat acoustic dampeners & predictable sweep rails
    if (game.acousticDampeners) {
      drawDampeners();
    }

    // 4. Channel wall fairlead anchor points
    drawAnchorPoint(leftAnchorX, chainY, barge.chainTension.left, leftNode.tautTimer);
    drawAnchorPoint(rightAnchorX, chainY, barge.chainTension.right, rightNode.tautTimer);

    // 4. Interactive left and right capstan nodes
    const nextSide = game.lastStrikeSide === 0 ? 0 : -game.lastStrikeSide;
    drawCapstanNode(leftNode, isLeftHeld(), "⟲ LEFT  (A / ←  or Click)");
    drawCapstanNode(rightNode, isRightHeld(), "(Click or  D / →)  RIGHT ⟳");

    // Subtle pulsing NEXT guide ring showing which side gives a full alternating pull
    if (nextSide !== 0) {
      const targetNode = getCapstanNode(nextSide);
      ctx.save();

      // Level 2 rhythm timing ring converging onto the hitRadius ring
      if (game.acousticDampeners) {
        const r = game.rhythm;
        const beatDist = Math.min(r.phase, 1 - r.phase);
        const inWindow = beatDist <= r.tolerance;
        const ringRadius = CAPSTAN_CONFIG.hitRadius + (1 - r.phase) * 34;

        ctx.beginPath();
        ctx.arc(targetNode.x, targetNode.y, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = inWindow
          ? "rgba(92, 230, 224, 0.92)"
          : "rgba(232, 168, 92, 0.52)";
        ctx.lineWidth = inWindow ? 3 : 1.75;
        ctx.stroke();

        // Compact beat pulse pip above the NEXT label
        ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = inWindow ? PALETTE.tealBright : "#e8a85c";
        ctx.fillText(
          inWindow ? "STRIKE NOW!" : "WAIT BEAT...",
          targetNode.x,
          targetNode.y - CAPSTAN_CONFIG.radius - 30
        );
      }

      ctx.beginPath();
      ctx.arc(
        targetNode.x,
        targetNode.y,
        CAPSTAN_CONFIG.hitRadius + 12,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = `rgba(92, 230, 224, ${0.22 + game.pulse * 0.35})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = `rgba(92, 230, 224, ${0.65 + game.pulse * 0.35})`;
      ctx.fillText("NEXT", targetNode.x, targetNode.y - CAPSTAN_CONFIG.radius - 16);
      ctx.restore();
    }

    // 5. Click coordinate ripples (exact mapped canvas coordinates)
    ctx.save();
    for (const ripple of game.ripples) {
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
      const rgb = ripple.color || "92, 230, 224";
      ctx.strokeStyle = `rgba(${rgb}, ${Math.max(0, ripple.alpha)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    // 6. Floating strike feedback callouts (ALT! / WEAK%)
    ctx.save();
    ctx.font = '800 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const c of game.callouts) {
      ctx.globalAlpha = Math.max(0, c.alpha);
      ctx.fillStyle = "rgba(8, 10, 12, 0.7)";
      ctx.fillText(c.text, c.x + 1, c.y + 1);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
    }
    ctx.restore();

    // 7. Timer progress bar above the channel & bottom legend
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const barW = 280;
    const barH = 6;
    const barX = (WIDTH - barW) / 2;
    const barY = 178;
    const progress = 1 - game.timeLeft / game.maxTime;

    ctx.fillStyle = "rgba(45, 179, 176, 0.18)";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = PALETTE.tealMain;
    ctx.fillRect(barX, barY, barW * progress, barH);

    // Styled, pixel-centered bottom control-hint strip with keycap pills
    const hintItems = [
      ["A / ←", "Left"],
      ["D / →", "Right"],
      ["CLICK", "Pulse"],
      ["R", "Restart"],
      ["V", "Mute"],
      ["ESC", "Menu"],
    ];
    const chipGap = 16;
    let totalChipsW = 0;
    for (let i = 0; i < hintItems.length; i++) {
      ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const keyW = Math.max(28, ctx.measureText(hintItems[i][0]).width + 14);
      ctx.font = '500 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const descW = ctx.measureText(hintItems[i][1]).width;
      totalChipsW += keyW + 8 + descW + (i < hintItems.length - 1 ? chipGap : 0);
    }

    const stripW = Math.ceil(totalChipsW + 36);
    const stripH = 34;
    const stripX = Math.round((WIDTH - stripW) / 2);
    const stripY = 507;
    ctx.fillStyle = "rgba(10, 14, 16, 0.78)";
    ctx.strokeStyle = "rgba(92, 230, 224, 0.24)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stripX, stripY, stripW, stripH, 8);
    ctx.fill();
    ctx.stroke();

    let hx = stripX + 18;
    const hy = stripY + stripH / 2;
    for (let i = 0; i < hintItems.length; i++) {
      hx += drawKeyChip(hx, hy, hintItems[i][0], hintItems[i][1]);
      if (i < hintItems.length - 1) hx += chipGap;
    }

    ctx.restore();
  }

  function drawOverlayButton(rect, label, accent, filled, hovered) {
    ctx.save();
    const lift = hovered ? -1.5 : 0;
    const x = rect.x;
    const y = rect.y + lift;

    if (hovered) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 14;
    }

    if (filled) {
      ctx.fillStyle = hovered ? "#6df0ca" : accent;
    } else {
      ctx.fillStyle = hovered ? "rgba(255, 255, 255, 0.1)" : "rgba(18, 23, 25, 0.9)";
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x, y, rect.w, rect.h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = '800 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = filled ? "#0a1516" : hovered ? "#ffffff" : accent;
    ctx.fillText(label, x + rect.w / 2, y + rect.h / 2 + 0.5);
    ctx.restore();
  }

  function drawResultOverlay(isWin) {
    // Render the final playing scene dimmed behind the overlay for continuity
    renderPlaying();

    const p = OVERLAY_LAYOUT.panel;
    const accent = isWin ? PALETTE.winAccent : PALETTE.loseAccent;
    const hasNextLevel = currentLevelIndex + 1 < LEVELS.length;

    ctx.save();
    ctx.fillStyle = "rgba(8, 10, 12, 0.62)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Panel shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.beginPath();
    ctx.roundRect(p.x + 5, p.y + 8, p.w, p.h, 14);
    ctx.fill();

    // Panel surface
    const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    grad.addColorStop(0, "rgba(24, 30, 32, 0.96)");
    grad.addColorStop(1, "rgba(16, 18, 20, 0.98)");
    ctx.fillStyle = grad;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(p.x, p.y, p.w, p.h, 12);
    ctx.fill();
    ctx.stroke();

    // Inner brass accent frame
    ctx.strokeStyle = "rgba(202, 164, 92, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(p.x + 10, p.y + 10, p.w - 20, p.h - 20, 8);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Level badge
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fillText(
      `LEVEL ${game.level}: ${game.levelName.toUpperCase()}  •  DAMPENERS ${game.acousticDampeners ? "ON" : "OFF"}`,
      WIDTH / 2,
      p.y + 42
    );

    // Title
    ctx.font = '800 38px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(isWin ? "DOCKED — VICTORY" : "DEFEAT", WIDTH / 2, p.y + 92);

    // Reason subtitle
    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.textLight;
    ctx.fillText(
      game.endReason || (isWin ? "DOCKED AT GATE" : "TRY AGAIN"),
      WIDTH / 2,
      p.y + 128
    );

    // Stats card row
    const statsY = p.y + 186;
    const stats = isWin
      ? [
          ["TIME", `${game.elapsed.toFixed(1)}s`],
          ["SCORE", `${game.score}`],
          ["BEST STREAK", `×${game.bestStreak}`],
          ["STRIKES", `${game.leftCapstan.clicks}/${game.rightCapstan.clicks}`],
        ]
      : [
          ["PULL", `${Math.round(game.barge.progress * 100)}%`],
          ["TIME", `${game.elapsed.toFixed(1)}s`],
          ["BEST STREAK", `×${game.bestStreak}`],
          ["STRIKES", `${game.leftCapstan.clicks}/${game.rightCapstan.clicks}`],
        ];
    const colW = (p.w - 64) / stats.length;
    for (let i = 0; i < stats.length; i++) {
      const cx = p.x + 32 + colW * (i + 0.5);
      ctx.fillStyle = "rgba(10, 14, 16, 0.72)";
      ctx.strokeStyle = "rgba(92, 230, 224, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx - colW / 2 + 5, statsY - 26, colW - 10, 52, 6);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(stats[i][0], cx, statsY - 10);

      ctx.font = '800 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = PALETTE.textLight;
      ctx.fillText(stats[i][1], cx, statsY + 10);
    }

    // Buttons
    if (isWin) {
      drawOverlayButton(
        OVERLAY_LAYOUT.winNextBtn,
        hasNextLevel ? `NEXT LEVEL (${game.level + 1}) →` : "REPLAY LEVEL 1",
        PALETTE.winAccent,
        true,
        overlayUi.hoverBtn === "next"
      );
      drawOverlayButton(
        OVERLAY_LAYOUT.winRestartBtn,
        "RESTART (R)",
        PALETTE.tealBright,
        false,
        overlayUi.hoverBtn === "restart"
      );
    } else {
      drawOverlayButton(
        OVERLAY_LAYOUT.loseRestartBtn,
        "INSTANT RESTART (R)",
        PALETTE.loseAccent,
        true,
        overlayUi.hoverBtn === "restart"
      );
    }

    // Subtle MENU button
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle =
      overlayUi.hoverBtn === "menu" ? PALETTE.tealBright : PALETTE.textMuted;
    ctx.fillText("← MENU (ESC / M)", WIDTH / 2, OVERLAY_LAYOUT.menuBtn.y + 16);

    ctx.restore();
  }

  function drawFinalVictoryOverlay() {
    renderPlaying();

    const p = OVERLAY_LAYOUT.panel;
    const gold = PALETTE.brassBright;
    const teal = PALETTE.tealBright;

    ctx.save();
    // Deep celebratory vignette backdrop
    const bgGrad = ctx.createRadialGradient(
      WIDTH / 2,
      HEIGHT / 2,
      60,
      WIDTH / 2,
      HEIGHT / 2,
      WIDTH * 0.62
    );
    bgGrad.addColorStop(0, "rgba(18, 32, 34, 0.72)");
    bgGrad.addColorStop(1, "rgba(6, 8, 10, 0.88)");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Rising celebratory gold & teal sparkle particles
    for (const sp of VICTORY_SPARKS) {
      const sy = ((sp.y - bgTime * sp.speedY) % HEIGHT + HEIGHT) % HEIGHT;
      const sx = sp.x + Math.sin(bgTime * 1.4 + sp.phase) * 18;
      const twinkle = 0.45 + 0.55 * Math.sin(bgTime * 4 + sp.phase);
      const twinkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(bgTime * 4 + sp.phase));
      ctx.beginPath();
      ctx.arc(sx, sy, sp.r * twinkle, 0, Math.PI * 2);
      ctx.arc(sx, sy, Math.max(0.5, sp.r * twinkle), 0, Math.PI * 2);
      ctx.fillStyle = sp.isTeal
        ? `rgba(92, 230, 224, ${0.55 * twinkle})`
        : `rgba(232, 194, 108, ${0.6 * twinkle})`;
      ctx.fill();
    }

    // Panel drop shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
    ctx.beginPath();
    ctx.roundRect(p.x - 16, p.y - 10, p.w + 42, p.h + 36, 16);
    ctx.fill();

    // Ornate carved finale plaque
    const panelGrad = ctx.createLinearGradient(p.x, p.y - 20, p.x, p.y + p.h + 16);
    panelGrad.addColorStop(0, "rgba(28, 36, 38, 0.97)");
    panelGrad.addColorStop(0.55, "rgba(18, 22, 24, 0.98)");
    panelGrad.addColorStop(1, "rgba(22, 18, 14, 0.98)");
    ctx.fillStyle = panelGrad;
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(p.x - 20, p.y - 20, p.w + 40, p.h + 36, 14);
    ctx.fill();
    ctx.stroke();

    // Inner glowing teal frame
    ctx.strokeStyle = `rgba(92, 230, 224, ${0.42 + game.pulse * 0.3})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(p.x - 8, p.y - 8, p.w + 16, p.h + 12, 10);
    ctx.stroke();

    // Dual rotating brass & teal crest wheels flanking the crown badge
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(WIDTH / 2 + dir * 138, p.y + 30);
      ctx.rotate(dir * bgTime * 0.7);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI * 2) / 6);
        ctx.fillStyle = i % 2 === 0 ? teal : gold;
        ctx.fillRect(6, -1.5, 10, 3);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fillStyle = gold;
      ctx.fill();
      ctx.restore();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Crown / finale badge
    ctx.font = '800 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = gold;
    ctx.fillText(
      `★  LEVEL 2 FINALE CLEARED  •  ${game.mode} MODE  ★`,
      WIDTH / 2,
      p.y + 30
    );

    // Grand victory headline with brass-to-teal gradient
    const titleGrad = ctx.createLinearGradient(WIDTH / 2 - 220, 0, WIDTH / 2 + 220, 0);
    titleGrad.addColorStop(0, teal);
    titleGrad.addColorStop(0.5, "#f5f8ee");
    titleGrad.addColorStop(1, gold);

    ctx.font = '800 32px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillText("YOU SUCCESSFULLY", WIDTH / 2, p.y + 72);
    ctx.fillStyle = titleGrad;
    ctx.fillText("YOU SUCCESSFULLY", WIDTH / 2, p.y + 69);

    ctx.font = '800 40px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillText("COMPLETED!", WIDTH / 2, p.y + 112);
    ctx.fillStyle = titleGrad;
    ctx.fillText("COMPLETED!", WIDTH / 2, p.y + 109);

    // Subtitle
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = teal;
    ctx.fillText(
      "ALL LEVELS CLEARED  •  MARIMBA CAPSTAN MASTERED",
      WIDTH / 2,
      p.y + 144
    );

    // Stats row
    const statsY = p.y + 198;
    const stats = [
      ["FINALE TIME", `${game.elapsed.toFixed(1)}s`],
      ["FINAL SCORE", `${game.score}`],
      ["BEST STREAK", `×${game.bestStreak}`],
      ["L/R STRIKES", `${game.leftCapstan.clicks}/${game.rightCapstan.clicks}`],
    ];
    const colW = (p.w - 48) / stats.length;
    for (let i = 0; i < stats.length; i++) {
      const cx = p.x + 24 + colW * (i + 0.5);
      ctx.fillStyle = "rgba(10, 14, 16, 0.8)";
      ctx.strokeStyle = "rgba(202, 164, 92, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx - colW / 2 + 5, statsY - 26, colW - 10, 52, 7);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(stats[i][0], cx, statsY - 10);

      ctx.font = '800 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = i % 2 === 0 ? teal : gold;
      ctx.fillText(stats[i][1], cx, statsY + 10);
    }

    // Buttons
    drawOverlayButton(
      OVERLAY_LAYOUT.winNextBtn,
      "PLAY AGAIN (L1)",
      teal,
      true,
      overlayUi.hoverBtn === "next"
    );
    drawOverlayButton(
      OVERLAY_LAYOUT.winRestartBtn,
      "REPLAY LEVEL 2 (R)",
      gold,
      false,
      overlayUi.hoverBtn === "restart"
    );

    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle =
      overlayUi.hoverBtn === "menu" ? teal : PALETTE.textMuted;
    ctx.fillText("← MENU (ESC / M)", WIDTH / 2, OVERLAY_LAYOUT.menuBtn.y + 16);

    ctx.restore();
  }

  function renderWin() {
    if (game.level === LEVELS.length) {
      drawFinalVictoryOverlay();
      return;
    }
    drawResultOverlay(true);
  }

  function renderLose() {
    drawResultOverlay(false);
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

    // Smooth fade transition veil after state changes / restarts
    if (screenFade > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(10, 14, 16, ${screenFade * 0.55})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.restore();
    }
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
