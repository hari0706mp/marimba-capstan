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
  };

  function createInitialState() {
    return {
      score: 0,
      targetScore: 100,
      elapsed: 0,
      stateElapsed: 0,
      timeLeft: 60,
      lastResult: "",
      pulse: 0,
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

  function clearInput() {
    keysDown.clear();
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
      } else if (code === "KeyR") {
        startNewGame();
      } else if (code === "Escape" || code === "KeyM") {
        resetGameState();
        setState(STATES.MENU);
      }
      return;
    }

    if (currentState === STATES.WIN || currentState === STATES.LOSE) {
      if (code === "Enter" || code === "Space" || code === "KeyR") {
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

  // Allow clicking the canvas to start or restart from non-playing states
  canvas.addEventListener("click", () => {
    if (
      currentState === STATES.MENU ||
      currentState === STATES.WIN ||
      currentState === STATES.LOSE
    ) {
      startNewGame();
    }
  });

  function fixedUpdate(dt) {
    game.stateElapsed += dt;
    game.pulse = 0.5 + 0.5 * Math.sin(game.stateElapsed * 2.4);

    if (currentState === STATES.PLAYING) {
      game.elapsed += dt;
      game.timeLeft = Math.max(0, game.timeLeft - dt);

      if (game.timeLeft <= 0) {
        setState(STATES.LOSE);
      } else if (game.score >= game.targetScore) {
        setState(STATES.WIN);
      }
    }
  }

  function drawBackground() {
    const gradient = ctx.createRadialGradient(
      WIDTH * 0.5,
      HEIGHT * 0.45,
      40,
      WIDTH * 0.5,
      HEIGHT * 0.5,
      WIDTH * 0.65
    );
    gradient.addColorStop(0, PALETTE.stoneMid);
    gradient.addColorStop(0.55, PALETTE.stoneDark);
    gradient.addColorStop(1, PALETTE.stoneDeep);

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const gridSize = 48;
    ctx.strokeStyle = PALETTE.stoneLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gridSize; x < WIDTH; x += gridSize) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, HEIGHT);
    }
    for (let y = gridSize; y < HEIGHT; y += gridSize) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(WIDTH, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = "rgba(45, 179, 176, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(16.5, 16.5, WIDTH - 33, HEIGHT - 33);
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
      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.textLight;
      ctx.fillText(`SCORE: ${game.score} / ${game.targetScore}`, 32, 50);

      ctx.textAlign = "right";
      ctx.fillText(`TIME: ${game.timeLeft.toFixed(1)}s`, WIDTH - 32, 50);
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

  function renderPlaying() {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Subtle animated heartbeat bar confirming the 60 Hz delta-time loop is active
    const barW = 280;
    const barH = 6;
    const barX = (WIDTH - barW) / 2;
    const barY = HEIGHT / 2 - 3;
    const progress = 1 - game.timeLeft / 60;

    ctx.fillStyle = "rgba(45, 179, 176, 0.16)";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = PALETTE.tealMain;
    ctx.fillRect(barX, barY, barW * progress, barH);

    // Pulsing center marker
    ctx.beginPath();
    ctx.arc(WIDTH / 2, HEIGHT / 2 - 58, 12 + game.pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.tealBright;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '600 20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.textLight;
    ctx.fillText("PLAYING", WIDTH / 2, HEIGHT / 2 - 26);

    ctx.font = '400 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(
      "W: Win   |   L: Lose   |   R: Reset   |   ESC / M: Menu",
      WIDTH / 2,
      HEIGHT / 2 + 34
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
