import { carToTemplate, panelById, panelPixelSize, type LiveryLayout } from './liveryLayout.ts';

/**
 * The fallback livery: a simple two-colour design drawn from a team's colours,
 * so the grid is never blank. It is drawn in template layout and goes through
 * the same projection as a painted livery.
 *
 * Works with a browser CanvasRenderingContext2D or a compatible Node canvas.
 */
export function drawFallbackLivery(ctx: CanvasRenderingContext2D, layout: LiveryLayout, primary: string, secondary: string) {
  ctx.clearRect(0, 0, layout.width, layout.height);
  for (const p of layout.panels) {
    const { w, h } = panelPixelSize(layout, p);
    ctx.fillStyle = primary;
    // Slight overdraw so filtering at panel edges never pulls in transparency.
    ctx.fillRect(p.x - 4, p.y - 4, w + 8, h + 8);
  }

  // The sizes were drawn on the rally car; other cars get them in proportion.
  const { widthM, heightM } = panelById(layout, 'left');
  const half = widthM / 2;
  const kx = panelById(layout, 'top').heightM / 1.95;
  const ky = heightM / 1.65;

  // Twin stripes down the middle.
  const stripeX: [number, number][] = [
    [0.075 * kx, 0.25 * kx],
    [-0.25 * kx, -0.075 * kx],
  ];
  ctx.fillStyle = secondary;
  const top = panelById(layout, 'top');
  for (const [x0, x1] of stripeX) {
    const a = carToTemplate(layout, top, [x0, 0, -half]);
    const b = carToTemplate(layout, top, [x1, 0, half]);
    rect(ctx, a, b);
  }
  for (const id of ['front', 'rear'] as const) {
    const p = panelById(layout, id);
    for (const [x0, x1] of stripeX) {
      rect(ctx, carToTemplate(layout, p, [x0, 0.72 * ky, 0]), carToTemplate(layout, p, [x1, heightM, 0]));
    }
  }

  // Side swoosh: a band rising from the front wheel to the rear pillar.
  for (const id of ['left', 'right'] as const) {
    const p = panelById(layout, id);
    const pts: [number, number, number][] = [
      [0, 0.24 * ky, half],
      [0, 0.5 * ky, half],
      [0, 1.02 * ky, -half],
      [0, 0.72 * ky, -half],
    ];
    ctx.beginPath();
    pts.forEach((pt, i) => {
      const [px, py] = carToTemplate(layout, p, pt);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  }
}

function rect(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number]) {
  ctx.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
}
