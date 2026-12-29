(() => {
  const canvas = document.getElementById("gameCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const WIDTH = canvas.width; // 960
  const HEIGHT = canvas.height; // 600

  const PALETTE = {
    stoneDeep: "#121719",
    stoneDark: "#1a2226",
    stoneMid: "#242e33",
    stoneLine: "rgba(92, 230, 224, 0.08)",
    tealDim: "#1f6f70",
    tealMain: "#2db3b0",
    tealBright: "#5ce6e0",
    textMuted: "#8ca6a7",
  };

  let lastTime = 0;
  let elapsed = 0;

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

    // Subtle stone/teal grid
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

    // Inner teal frame
    ctx.strokeStyle = "rgba(45, 179, 176, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(16.5, 16.5, WIDTH - 33, HEIGHT - 33);
  }

  function drawReadyState() {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.2);

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Decorative teal divider above title
    ctx.fillStyle = PALETTE.tealMain;
    ctx.fillRect(WIDTH / 2 - 48, HEIGHT / 2 - 48, 96, 2);

    // Title
    ctx.font = '600 32px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = PALETTE.tealBright;
    ctx.fillText("MARIMBA CAPSTAN", WIDTH / 2, HEIGHT / 2 - 12);

    // Subtitle / canvas spec
    ctx.font = '400 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = `rgba(140, 166, 167, ${0.65 + pulse * 0.35})`;
    ctx.fillText("960 × 600 Canvas Ready", WIDTH / 2, HEIGHT / 2 + 24);

    ctx.restore();
  }

  function update(dt) {
    elapsed += dt;
  }

  function render() {
    drawBackground();
    drawReadyState();
  }

  function loop(timestamp) {
    if (lastTime === 0) lastTime = timestamp;
    const dt = Math.min((timestamp - lastTime) / 1000, 0.1);
    lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
