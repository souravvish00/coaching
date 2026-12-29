import { useEffect, useRef } from 'react';
const F = ['V = IR', 'E = mc²', 'F = ma', 'a² + b² = c²', 'P = VI', '∫x dx = x²/2 + C', 'sin²θ + cos²θ = 1', 'v = u + at', 'λ = h/p', 'x = (−b ± √(b² − 4ac)) / 2a', 'Ω = V/A', 'F = G m₁m₂/r²', 'πr²', 'n₁ sin i = n₂ sin r'];
const rnd = (i: number) => { const x = Math.sin(i * 91.7) * 43758.5; return x - Math.floor(x); };
/** Blackboard: formulas and eraser swipes on three depths that move with scrolling. */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let y = scrollY, id = 0;
    const draw = (t: number) => {
      const w = innerWidth, h = innerHeight, span = h + 240;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      y += (scrollY - y) * 0.08;
      g.clearRect(0, 0, w, h);
      const light = document.documentElement.dataset.theme === 'light', chalk = light ? '122,88,0' : '235,240,230';
      const at = (base: number, depth: number) => (((base * span - y * depth) % span) + span) % span - 120;
      g.lineCap = 'round';
      for (let i = 0; i < 6; i++) { // eraser swipes
        const x = rnd(i + 3) * w, top = at(rnd(i + 40), 0.15);
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `rgba(${light ? '122,88,0' : '255,255,255'},${0.006 + rnd(i * 20 + k) * 0.012})`; g.lineWidth = 6 + rnd(k) * 10;
          g.beginPath(); g.moveTo(x - 160, top + k * 6); g.quadraticCurveTo(x, top - 50 + k * 7, x + 180, top + 20 + k * 5); g.stroke();
        }
      }
      const n = w < 700 ? 14 : 28;
      for (let i = 0; i < n; i++) {
        const d = 1 + (i % 3);
        g.save();
        g.translate(rnd(i) * w * 0.9, at((i + rnd(i + 7)) / n, d * 0.18) + (still ? 0 : Math.sin(t / 1800 + i) * 6));
        g.rotate((rnd(i + 11) - 0.5) * 0.3);
        g.font = `${12 + d * 6}px "Segoe Print", "Comic Sans MS", cursive`;
        g.fillStyle = `rgba(${chalk},${0.06 + d * 0.045})`;
        g.fillText(F[i % F.length], 0, 0); g.restore();
      }
      if (!still) id = requestAnimationFrame(draw);
    };
    const redraw = () => { cancelAnimationFrame(id); y = scrollY; draw(0); };
    draw(0); addEventListener('resize', redraw);
    const watch = new MutationObserver(redraw); // redraw when the theme changes
    watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => { watch.disconnect(); cancelAnimationFrame(id); removeEventListener('resize', redraw); };
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 print:hidden" />;
}
