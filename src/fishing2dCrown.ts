/**
 * Shared pure-2D jeweled Golden (1%) & Diamond (0.2%) Crown artwork used by both:
 *  - KuroCatEngine (persistent 2D crown outside fishing on Cats & DaFeiYu)
 *  - DesktopFishingController2D (in-fishing 2D crown wear & showcase)
 * Zero Three.js / WebGL dependencies.
 */
export type CrownArtVariant = 'gold' | 'diamond';

export function drawGoldenCrown2D(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilt: number,
  phase: number,
  scale = 1,
  variant: CrownArtVariant = 'gold',
): void {
  const isDiamond = variant === 'diamond';
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.scale(scale, scale);

  // Subtle royal aura shimmer
  const shimmer = (isDiamond ? 0.30 : 0.25) + 0.12 * Math.sin(phase * 2.4);
  const aura = c.createRadialGradient(0, -14, 4, 0, -14, isDiamond ? 38 : 34);
  if (isDiamond) {
    aura.addColorStop(0, `rgba(125, 211, 252, ${shimmer.toFixed(3)})`);
    aura.addColorStop(0.55, `rgba(192, 132, 252, ${(shimmer * 0.42).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
  } else {
    aura.addColorStop(0, `rgba(255, 224, 96, ${shimmer.toFixed(3)})`);
    aura.addColorStop(1, 'rgba(255, 210, 60, 0)');
  }
  c.fillStyle = aura;
  c.beginPath();
  c.arc(0, -14, isDiamond ? 38 : 34, 0, Math.PI * 2);
  c.fill();

  // Soft velvet inner lining peeking inside the crown
  c.fillStyle = isDiamond ? '#1e3a8a' : '#991b1b';
  c.beginPath();
  c.ellipse(0, -2, 22, 6.2, 0, 0, Math.PI * 2);
  c.fill();

  // 5-peak crown silhouette
  const bodyGrad = c.createLinearGradient(-24, -26, 24, 2);
  if (isDiamond) {
    bodyGrad.addColorStop(0, '#f8fafc');
    bodyGrad.addColorStop(0.32, '#bae6fd');
    bodyGrad.addColorStop(0.68, '#38bdf8');
    bodyGrad.addColorStop(1, '#0284c7');
  } else {
    bodyGrad.addColorStop(0, '#fde047');
    bodyGrad.addColorStop(0.5, '#facc15');
    bodyGrad.addColorStop(1, '#ca8a04');
  }
  c.fillStyle = bodyGrad;
  c.strokeStyle = isDiamond ? '#0c4a6e' : '#713f12';
  c.lineWidth = 2.0;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(-24, 2);
  c.lineTo(-27, -18);
  c.lineTo(-14, -10);
  c.lineTo(-11, -24);
  c.lineTo(-4, -13);
  c.lineTo(0, -29);
  c.lineTo(4, -13);
  c.lineTo(11, -24);
  c.lineTo(14, -10);
  c.lineTo(27, -18);
  c.lineTo(24, 2);
  c.quadraticCurveTo(0, 8, -24, 2);
  c.closePath();
  c.fill();
  c.stroke();

  // Faceted crystal highlight lines for Diamond Crown
  if (isDiamond) {
    c.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(0, -27);
    c.lineTo(0, -6);
    c.moveTo(-11, -22);
    c.lineTo(-12, -6);
    c.moveTo(11, -22);
    c.lineTo(12, -6);
    c.stroke();
  }

  // Embossed base rim
  c.fillStyle = isDiamond ? '#e0f2fe' : '#fef08a';
  c.beginPath();
  c.moveTo(-19.4, -4.5);
  c.arcTo(22, -4.5, 22, 0.7, 2.6);
  c.arcTo(22, 0.7, -22, 0.7, 2.6);
  c.arcTo(-22, 0.7, -22, -4.5, 2.6);
  c.arcTo(-22, -4.5, 22, -4.5, 2.6);
  c.closePath();
  c.fill();
  c.strokeStyle = isDiamond ? '#0369a1' : '#854d0e';
  c.lineWidth = 1.2;
  c.stroke();

  // Tip finials (faceted diamonds for Diamond Crown, warm pearls for Golden Crown)
  const tips: Array<[number, number]> = [
    [-27, -19],
    [-11, -25.5],
    [0, -30.5],
    [11, -25.5],
    [27, -19],
  ];
  for (const [tx, ty] of tips) {
    c.fillStyle = isDiamond ? '#f0f9ff' : '#fef9c3';
    c.strokeStyle = isDiamond ? '#0284c7' : '#854d0e';
    c.lineWidth = 1.2;
    c.beginPath();
    if (isDiamond) {
      const r = tx === 0 ? 4.2 : 3.2;
      c.moveTo(tx, ty - r);
      c.lineTo(tx + r * 0.78, ty);
      c.lineTo(tx, ty + r);
      c.lineTo(tx - r * 0.78, ty);
      c.closePath();
    } else {
      c.arc(tx, ty, 3.0, 0, Math.PI * 2);
    }
    c.fill();
    c.stroke();
  }

  // Jeweled circlet band
  const jewels: Array<{ jx: number; jy: number; col: string; r: number }> = isDiamond
    ? [
        { jx: 0, jy: -2, col: '#e0f2fe', r: 4.0 },
        { jx: -12.5, jy: -1.6, col: '#c084fc', r: 2.9 },
        { jx: 12.5, jy: -1.6, col: '#22d3ee', r: 2.9 },
      ]
    : [
        { jx: 0, jy: -2, col: '#ef4444', r: 3.6 },
        { jx: -12.5, jy: -1.6, col: '#38bdf8', r: 2.8 },
        { jx: 12.5, jy: -1.6, col: '#34d399', r: 2.8 },
      ];
  for (const j of jewels) {
    c.fillStyle = j.col;
    c.strokeStyle = isDiamond ? '#0c4a6e' : '#713f12';
    c.lineWidth = 1.1;
    c.beginPath();
    if (isDiamond) {
      c.moveTo(j.jx, j.jy - j.r);
      c.lineTo(j.jx + j.r * 0.85, j.jy);
      c.lineTo(j.jx, j.jy + j.r);
      c.lineTo(j.jx - j.r * 0.85, j.jy);
      c.closePath();
    } else {
      c.arc(j.jx, j.jy, j.r, 0, Math.PI * 2);
    }
    c.fill();
    c.stroke();
    c.fillStyle = 'rgba(255, 255, 255, 0.84)';
    c.beginPath();
    c.arc(j.jx - j.r * 0.28, j.jy - j.r * 0.28, j.r * 0.32, 0, Math.PI * 2);
    c.fill();
  }

  // Twinkling starlight glint on crown peak
  const glint = 0.55 + 0.45 * Math.sin(phase * 3.8);
  const drawGlint = (gx: number, gy: number, radBig: number, alpha: number) => {
    c.save();
    c.translate(gx, gy);
    c.globalAlpha = alpha;
    c.fillStyle = '#ffffff';
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? radBig : radBig * 0.28;
      if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    c.closePath();
    c.fill();
    c.restore();
  };
  drawGlint(10, -24, 5.2, glint);
  if (isDiamond) {
    const glint2 = 0.45 + 0.55 * Math.sin(phase * 4.6 + 1.9);
    drawGlint(-12, -26, 4.4, glint2);
  }

  c.restore();
}

export function drawDiamondCrown2D(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilt: number,
  phase: number,
  scale = 1,
): void {
  drawGoldenCrown2D(c, x, y, tilt, phase, scale, 'diamond');
}
