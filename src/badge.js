// Joke-car badges drawn in code (Rod 28 Dec: an angel instead of a bull, a rabbit instead of a horse, a dog, ...). Our own shield/roundel, our own figures.
// drawBadge(canvas, { shape: 'angel'|'rabbit'|'dog'|'rice'|'bolt', a: base colour, b: figure colour })
export function drawBadge(cv, o) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, s = W / 40;
  g.clearRect(0, 0, W, H); g.save(); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
  // our shield: a rounded top, a point at the bottom
  g.beginPath(); g.moveTo(5, 6); g.quadraticCurveTo(20, 1, 35, 6); g.lineTo(35, 22); g.quadraticCurveTo(35, 33, 20, 39); g.quadraticCurveTo(5, 33, 5, 22); g.closePath();
  g.fillStyle = o.a; g.fill(); g.lineWidth = 2; g.strokeStyle = o.b; g.stroke();
  g.fillStyle = o.b; g.strokeStyle = o.b; g.lineWidth = 1.6;
  const ell = (x, y, rx, ry, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 6.283); g.fill(); };
  const dark = o.a;
  if (o.shape === 'angel') {                              // halo, round head, two wings
    g.beginPath(); g.ellipse(20, 10, 6, 2, 0, 0, 6.283); g.stroke(); ell(20, 18, 4.2, 4.6);
    for (const k of [-1, 1]) { g.beginPath(); g.moveTo(20 + k * 3, 24); g.quadraticCurveTo(20 + k * 15, 17, 20 + k * 14, 31); g.quadraticCurveTo(20 + k * 8, 28, 20 + k * 3, 30); g.closePath(); g.fill(); }
    g.fillStyle = dark; ell(18.6, 18, 0.8, 0.9); ell(21.4, 18, 0.8, 0.9);
  } else if (o.shape === 'rabbit') {                      // head with two tall ears
    for (const k of [-1, 1]) ell(20 + k * 4, 13, 2.2, 7, k * 0.18);
    ell(20, 25, 7.5, 7); g.fillStyle = dark; ell(17.3, 24, 1, 1.2); ell(22.7, 24, 1, 1.2); g.fillStyle = o.b; ell(20, 27.5, 1.3, 1);
  } else if (o.shape === 'dog') {                         // head, floppy ears, nose
    ell(20, 22, 8, 8); g.fillStyle = dark; for (const k of [-1, 1]) ell(20 + k * 8.4, 20, 2.8, 6.5, k * -0.25);
    ell(17, 20, 1, 1.2); ell(23, 20, 1, 1.2); g.fillStyle = o.b; ell(20, 26, 3.2, 2.4); g.fillStyle = dark; ell(20, 25, 1.6, 1.1);
  } else if (o.shape === 'rice') {                        // a bowl of rice with steam
    g.beginPath(); g.moveTo(9, 22); g.quadraticCurveTo(20, 19, 31, 22); g.quadraticCurveTo(29, 33, 20, 33); g.quadraticCurveTo(11, 33, 9, 22); g.fill();
    g.beginPath(); g.ellipse(20, 20, 9, 5.5, 0, Math.PI, 0); g.fill();
    g.lineWidth = 1.4; for (const x of [15, 20, 25]) { g.beginPath(); g.moveTo(x, 14); g.quadraticCurveTo(x - 2, 11, x, 8); g.stroke(); }
  } else {                                                // bolt
    g.beginPath(); g.moveTo(23, 7); g.lineTo(12, 22); g.lineTo(19, 22); g.lineTo(16, 34); g.lineTo(28, 17); g.lineTo(21, 17); g.closePath(); g.fill();
  }
  g.restore();
}
