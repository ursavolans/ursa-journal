// Quiet Air. A seeded panorama stays in place behind the writing pane.
// Returns the paper grain as a CSS image. Carried over from journal-light.js.
// Based on Ursa Today study 211, recomposed for the journal's wider field.
export function drawLake(
  canvas: HTMLCanvasElement,
  haze: HTMLCanvasElement,
  night: boolean,
): string | undefined {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(devicePixelRatio || 1, 2, 3200 / w);
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  const c = canvas.getContext("2d")!;
  c.scale(ratio, ratio);
  let seed = 211;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const { sin, cos, PI } = Math;
  const light = w * 0.827,
    horizon = 310;
  const sky = c.createLinearGradient(0, 0, 0, night ? h : 662);
  const stops: [number, string][] = night
    ? [
        [0, "#0a1936"],
        [0.21, "#1b365e"],
        [0.36, "#536f94"],
        [0.467, "#e5a989"],
        [0.496, "#526283"],
        [0.66, "#233c60"],
        [1, "#0e1e37"],
      ]
    : [
        [0, "#365779"],
        [0.21, "#6c9eb7"],
        [0.36, "#c2c7d7"],
        [0.467, "#ffcd91"],
        [0.496, "#94b0cb"],
        [0.66, "#669bab"],
        [1, "#6091a9"],
      ];
  for (const [at, color] of stops) sky.addColorStop(at, color);
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  function glow(x: number, y: number, rx: number, ry: number, color: string, angle = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(rx, ry);
    const wash = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    wash.addColorStop(0, color);
    wash.addColorStop(1, "transparent");
    c.fillStyle = wash;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  function dot(x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, 2 * PI);
    c.fill();
  }
  // Long, diffused ribbons of light behind a sparse field of stars.
  c.globalCompositeOperation = night ? "lighter" : "screen";
  for (let i = 0; i < 2; i++) {
    for (let x = 0; x < w; x++) {
      const k = x / w,
        q = (k - 0.7) * 6.8 + 4.3 + i * 0.95;
      const y = 128 - 50 * (sin(q) + 0.42 * sin(2 * q)) + 26 * sin(k * 12.8) + i * 26;
      const band = c.createLinearGradient(0, y - 200, 0, y + 60);
      band.addColorStop(0, "transparent");
      band.addColorStop(0.52, i ? "#84669833" : "#5488b847");
      band.addColorStop(0.76, i ? "#b078a238" : "#74c4b66b");
      band.addColorStop(1, "transparent");
      c.globalAlpha =
        (0.16 + 0.84 * Math.exp(-(((k - 0.7) / 0.28) ** 2))) * (0.61 + 0.024 * sin(x * 0.08));
      c.fillStyle = band;
      c.fillRect(x, y - 200, 1, 260);
    }
  }
  for (let i = 0; i < w * 0.53; i++) {
    const y = rand() * 254;
    c.globalAlpha = (0.14 + rand() * 0.82) * (1 - y / 270);
    dot(rand() * w, y, rand() ** 3 * 0.83 + 0.16, "#e6f4ff");
  }
  c.globalAlpha = 1;
  glow(light, 299, w * 0.32, 154, "#f7aa714d");
  glow(light, 294, Math.max(72, w * 0.095), 210, "#ffdfa15e", 0.42);
  glow(light, 324, 52, 136, "#ffe9b84d", 0.13);
  c.globalCompositeOperation = "source-over";
  for (let x = 0; x < w; x++) {
    const dx = x - light;
    const gap = Math.min(1, Math.abs(dx) / 126);
    const y =
      horizon +
      10 -
      gap * (16 + 10 * sin(x * 0.018) + 4 * sin(x * 0.052) + rand() ** 3 * 9 + 2 * cos(x * 0.64));
    c.fillStyle = night ? "#35435b" : "#697d96";
    c.fillRect(x, y, 1, 327 - y);
    const near = 322 - gap * (5 + 4 * cos(x * 0.016) + 2 * rand());
    c.fillStyle = night ? "#213450" : "#4d6683";
    c.fillRect(x, near, 1, 329 - near);
  }
  glow(light, 338, Math.max(86, w * 0.11), 200, "#ffdfb380");
  for (let i = 0; i < w * 0.6; i++) {
    const x = rand() * w,
      y = 330 + rand() ** 1.5 * 175;
    c.fillStyle = Math.abs(x - light) < w * 0.1 ? "#ffe9bd52" : "#c3d5ec24";
    c.fillRect(x, y, rand() * 23 + 2, 0.45 + rand() * 0.4);
  }
  if (!night) {
    // Morning mist and broken sunlight on the water, anchored to the gap in the shore.
    glow(light, 299, w * 0.34, 115, "#ffb35a9a");
    glow(light, 303, 85, 87, "#fff3b6ea");
    glow(light, 301, 23, 23, "#fffced");
    dot(light, 301, 9, "#fffeef");
    glow(light, 353, w * 0.2, 322, "#ffe0a6de", 0.11);
    glow(light, 392, w * 0.11, 303, "#fff5c3c4", 0.09);
    glow(w * 0.23, 481, w * 0.59, 267, "#80e1d678", -0.24);
    glow(w * 0.87, h * 0.87, w * 0.39, h * 0.41, "#a5aac67a", 0.18);
    glow(w * 0.7, 410, w * 0.11, 421, "#ffecbc48", 0.42);
    glow(0, h * 0.84, w * 0.58, 288, "#665f9959");
    for (let i = 0; i < Math.round(w * 1.3); i++) {
      const y = rand() ** 1.6 * (h - 330),
        dx = (rand() - 0.5) * (45 + y * 0.62) * (rand() + 0.32);
      c.globalAlpha = (0.28 + rand() * 0.7) * Math.exp(-y / 185);
      c.fillStyle = i % 3 ? "#fffbdc" : "#ffce87";
      c.fillRect(light + dx - y * 0.09, 330 + y, rand() * 17 + 3, 0.6 + rand() * 1.7);
    }
    c.globalAlpha = 1;
  }
  // Umbels at three distances, drawn once, without scaling the flowers on wide screens.
  function stem(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    height: number,
    ink: string,
    scale: number,
    tilt: number,
  ) {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.scale(scale, scale);
    c.strokeStyle = ink;
    c.lineWidth = 0.92;
    c.beginPath();
    c.moveTo(0, height);
    c.bezierCurveTo(-9, height * 0.66, -10, height * 0.32, 0, 0);
    c.stroke();
    for (let j = 0; j < 13; j++) {
      const dx = (j - 6) * 4,
        dy = -11 - rand() * 19 + Math.abs(dx) * 0.32;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(dx, dy);
      c.lineWidth = 0.62;
      c.stroke();
      for (let b = 0; b < 6; b++) {
        const u = dx + rand() * 10 - 5,
          v = dy - rand() * 7;
        c.beginPath();
        c.moveTo(dx, dy);
        c.lineTo(u, v);
        c.lineWidth = 0.44;
        c.stroke();
        c.fillStyle = ink;
        c.beginPath();
        c.arc(u, v, rand() * 1.5 + 0.45, 0, 2 * PI);
        c.fill();
      }
    }
    c.restore();
  }
  // Cache the scenery before adding the nearer layers. Sampling the
  // finished scene at one coarse resolution can turn seedheads into dark spots.
  const layer = haze.getContext("2d")!;
  haze.width = w;
  haze.height = h;
  const soft = document.createElement("canvas"),
    ctx = soft.getContext("2d")!;
  if (!night) {
    // Use two regions of the same small canvas for a separable blur.
    // Overlapping opaque samples accumulate weights 1:4:6:4:1 on each axis.
    soft.width = Math.ceil(w / 3);
    soft.height = Math.ceil(h / 3);
    ctx.drawImage(canvas, 0, 0, soft.width, soft.height);
    const sw = Math.ceil(w / 8),
      sh = Math.ceil(h / 8);
    ctx.drawImage(soft, 0, 0, soft.width, soft.height, 0, 0, sw, sh);
    for (const [x, y] of [
      [1, 0],
      [0, 1],
    ] as const) {
      for (const [step, alpha] of [
        [0, 1],
        [-1, 4 / 10],
        [1, 4 / 14],
        [-2, 1 / 15],
        [2, 1 / 16],
      ] as const) {
        ctx.globalAlpha = alpha;
        ctx.drawImage(soft, 0, 0, sw, sh, step * x, step * y + sh + 2, sw, sh);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(soft, 0, sh + 2, sw, sh, 0, 0, sw, sh);
    }
    layer.drawImage(soft, 0, 0, sw, sh, 0, 0, w, h);
    // A second, shallower plane retains a few ridges of the sun path.
    for (let i = 0; i < 140; i++) {
      const z = rand() ** 1.4 * 345;
      const x = light - z * 0.09 + (rand() - 0.5) * (45 + z * 0.5);
      layer.globalAlpha = (0.36 + rand() * 0.64) * Math.exp(-z / 205);
      layer.fillStyle = "#fffee3";
      layer.fillRect(x, 330 + z, 2 + rand() * 19, rand() * 2.2 + 0.65);
    }
    layer.globalAlpha = 1;
  }
  const right = night ? w - Math.min(136, w * 0.115) : Math.min(w * 0.905, w / 2 + 498);
  const nearY = w < 680 ? (night ? 246 : 356) : 184;
  const scale = w < 680 ? 1 : 1.26;
  function meadow(context: CanvasRenderingContext2D) {
    stem(context, right - 96, 342, night ? 270 : h, "#31436198", 0.86, -0.25);
    stem(context, right - 48, night ? 290 : 294, night ? 300 : h, "#152c48c4", 1, -0.28);
    if (night || w >= 680)
      stem(context, right + 11, night ? 345 : 398, night ? 266 : h, "#13233aa6", 1.08, -0.29);
  }
  const meadowSeed = seed;
  meadow(c);
  const plantSeed = seed;
  stem(c, right, nearY, night ? 350 : h, "#0e2038ed", scale, -0.27);
  for (let i = 0; i < 72; i++) {
    const x = light + (rand() - 0.5) * 122,
      y = 234 + rand() * 140,
      r = rand() ** 3;
    if (r > 0.76) glow(x, y, 5, 5, "#ffdc8688");
    dot(x, y, 0.23 + r * 0.86, "#fff4cdab");
  }
  if (night) {
    soft.width = Math.ceil(w / 10);
    soft.height = Math.ceil(h / 10);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, soft.width, soft.height);
    layer.drawImage(soft, 0, 0, w, h);
  } else {
    // Resolve the middle-distance stems separately, with the same positions and seed.
    seed = meadowSeed;
    soft.width = Math.ceil(w / 4);
    soft.height = Math.ceil(h / 4);
    ctx.scale(soft.width / w, soft.height / h);
    meadow(ctx);
    layer.globalAlpha = 0.78;
    layer.drawImage(soft, 0, 0, w, h);
    layer.globalAlpha = 1;
  }
  seed = plantSeed;
  stem(layer, right, nearY, night ? 350 : h, "#091830df", scale, -0.27);
  // A fine satin texture, cached as a small repeatable tile.
  const tile = document.createElement("canvas");
  tile.width = tile.height = 160;
  const g = tile.getContext("2d")!,
    noise = g.createImageData(160, 160);
  for (let i = 0; i < noise.data.length; i += 4) {
    const v = rand() < 0.5 ? 255 : 0;
    noise.data.set([v, v, v, rand() * 15], i);
  }
  g.putImageData(noise, 0, 0);
  return "url(" + tile.toDataURL() + ")";
}
