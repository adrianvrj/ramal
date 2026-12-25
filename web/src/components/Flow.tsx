import { useEffect, useRef, type ReactNode } from "react";
import { AMBER, colorOf } from "../lib/palette";

/** Splits `count` lanes by share. Everyone who is paid gets at least one. */
export const lanesFor = (shares: number[], count: number) =>
  shares.map((s) => (s > 0 ? Math.max(1, Math.round((s / 10_000) * count)) : 0));

type FlowSpec = {
  /** Lanes of dots per recipient, top to bottom. */
  lanes: number[];
  /** One colour per recipient. */
  colors: string[];
  /** Where each recipient's stream arrives, as a fraction of the height. */
  ends: number[];
  /** Tallest a stream may be when it arrives, as a fraction of the height. */
  endSize: number;
  /** Middle and height of the incoming payment, as fractions of the height. */
  trunk: [middle: number, height: number];
  /** Where streams start and finish turning, as fractions of the width. */
  bend: [from: number, to: number];
  gap: number;
  /** Arrival of the fee, drawn as a thin line. */
  fee?: number;
  /** Selector of text that sits on the ribbon. Dots fade out around it. */
  calm?: string;
  /** Runs top to bottom, starting from the right. The canvas is turned with CSS. */
  down?: boolean;
};

type Track = { x: Float32Array; y: Float32Array };
/** A ribbon: top and height where the payment comes in, and where it arrives. */
type Band = { color: string; from: [number, number]; to: [number, number] };

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));

/** One lane, resampled so that index = distance travelled in pixels. */
function track(y0: number, y1: number, w: number, bend: [number, number]): Track {
  const xs: number[] = [];
  const ys: number[] = [];
  const [a, b] = [bend[0] * w, bend[1] * w];
  let px = 0;
  let py = y0;
  let travelled = 0;
  for (let x = 0; x <= w; x += 0.5) {
    const y = y0 + (y1 - y0) * ease((x - a) / (b - a));
    travelled += Math.hypot(x - px, y - py);
    while (xs.length <= travelled) {
      xs.push(x);
      ys.push(y);
    }
    px = x;
    py = y;
  }
  return { x: Float32Array.from(xs), y: Float32Array.from(ys) };
}

function layout(spec: FlowSpec, w: number, h: number) {
  const count = spec.lanes.reduce((a, b) => a + b, 0) || 1;
  const gap = Math.min(spec.gap, (spec.trunk[1] * h) / count);
  const endGap = Math.min(gap, (spec.endSize * h) / Math.max(...spec.lanes, 1));
  let y = spec.trunk[0] * h - (count * gap) / 2;
  const tracks: Track[] = [];
  const bands: Band[] = [];
  spec.lanes.forEach((n, i) => {
    const top = spec.ends[i] * h - (n * endGap) / 2;
    bands.push({ color: spec.colors[i], from: [y, n * gap], to: [top, n * endGap] });
    for (let j = 0; j < n; j++) tracks.push(track(y + (j + 0.5) * gap, top + (j + 0.5) * endGap, w, spec.bend));
    y += n * gap;
  });
  const fee = spec.fee === undefined ? null : track(y + 5, spec.fee * h, w, spec.bend);
  return { tracks, bands, fee, gap };
}

/** Outline of a ribbon up to x = `front`. */
function outline(band: Band, w: number, bend: [number, number], front: number) {
  const end = Math.min(w, front);
  const at = (x: number) => ease((x - bend[0] * w) / ((bend[1] - bend[0]) * w));
  const path = new Path2D();
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  for (let x = 0; x <= end + 5; x += 6) path.lineTo(Math.min(x, end), mix(band.from[0], band.to[0], at(x)));
  for (let x = end; x >= -5; x -= 6) path.lineTo(Math.max(x, 0), mix(band.from[0] + band.from[1], band.to[0] + band.to[1], at(x)));
  path.closePath();
  return path;
}

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, seconds: number, pointer: { x: number; y: number } | null) => void;

/**
 * Canvas that redraws only while it is on screen. With reduced motion it draws
 * one still frame. `make` runs again when the size or `key` changes.
 */
function DotCanvas({ make, id }: { make: (w: number, h: number) => Draw; id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(make);
  latest.current = make;
  const rebuild = useRef<() => void>(() => undefined);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let [w, h] = [0, 0];
    let draw: Draw | null = null;
    let frame = 0;
    let visible = false;
    let pointer: { x: number; y: number } | null = null;
    let start: number | null = null;

    const paint = (now: number) => {
      start ??= now;
      ctx.clearRect(0, 0, w, h);
      draw?.(ctx, w, h, still.matches ? 30 : (now - start) / 1000, pointer);
    };
    const loop = (now: number) => {
      paint(now);
      frame = visible && !still.matches ? requestAnimationFrame(loop) : 0;
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(loop);
    };
    rebuild.current = () => {
      const scale = Math.min(devicePixelRatio || 1, 2);
      [w, h] = [canvas.clientWidth, canvas.clientHeight];
      if (!w || !h) return;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      draw = latest.current(w, h);
      wake();
    };

    const resize = new ResizeObserver(() => rebuild.current());
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });
    const move = (e: PointerEvent) => {
      if (!visible || e.pointerType === "touch") return;
      const box = canvas.getBoundingClientRect();
      const [x, y] = [e.clientX - box.left, e.clientY - box.top];
      pointer = x > -80 && y > -80 && x < w + 80 && y < h + 80 ? { x, y } : null;
    };
    resize.observe(canvas);
    seen.observe(canvas);
    still.addEventListener("change", wake);
    addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      still.removeEventListener("change", wake);
      removeEventListener("pointermove", move);
    };
  }, []);

  useEffect(() => rebuild.current(), [id]);
  return <canvas ref={ref} className="dots" aria-hidden="true" />;
}

const LEVELS = 10;
const SPEED = 26; // pixels per second
const REACH = 110; // how far the pointer lights dots up

/** A payment as a ribbon that parts into one ribbon per recipient, with dots running along it. */
export function DotFlow(spec: FlowSpec) {
  const make = (w: number, h: number): Draw => {
    const { tracks, bands, fee, gap } = layout(spec, w, h);
    const max = gap * 0.34;
    const centres = bands.map((b) => {
      const line = track(b.from[0] + b.from[1] / 2, b.to[0] + b.to[1] / 2, w, spec.bend);
      const path = new Path2D();
      for (let s = 0; s < line.x.length; s += 4) path.lineTo(line.x[s], line.y[s]);
      path.lineTo(w, b.to[0] + b.to[1] / 2);
      return path;
    });
    const whole = bands.map((b) => outline(b, w, spec.bend, w));
    return (ctx, width, _h, t, pointer) => {
      const front = ease(t / 1.4 + 0.12) * (width + 40);
      bands.forEach((band, i) => {
        const thick = Math.max(band.from[1], band.to[1]);
        if (thick < 16) {
          // Thin ribbons are stroked, so they keep their width on the slope.
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, front, h);
          ctx.clip();
          ctx.strokeStyle = band.color;
          ctx.lineWidth = thick;
          ctx.stroke(centres[i]);
          ctx.restore();
          return;
        }
        ctx.fillStyle = band.color;
        ctx.fill(front >= width ? whole[i] : outline(band, w, spec.bend, front));
      });
      const text = spec.calm ? document.querySelector<HTMLElement>(spec.calm) : null;
      const box = text && spec.down ? {
        x: text.offsetTop + text.offsetHeight / 2,
        y: h - text.offsetLeft - text.offsetWidth / 2,
        w: text.offsetHeight / 2,
        h: text.offsetWidth / 2,
      } : text && {
        x: text.offsetLeft + text.offsetWidth / 2,
        y: text.offsetTop,
        w: text.offsetWidth / 2,
        h: text.offsetHeight / 2,
      };
      const buckets = Array.from({ length: LEVELS + 1 }, () => new Path2D());
      for (const lane of tracks) {
        for (let s = (t * SPEED) % gap; s < lane.x.length; s += gap) {
          const at = s | 0;
          const x = lane.x[at];
          const y = lane.y[at];
          if (x > front - max) break;
          // Two slow waves crossing along the stream.
          const wave = 0.5 + 0.5 * Math.sin(s * 0.017 - t * 1.6 + Math.sin(y * 0.022 + t * 0.5) * 1.8);
          let r = max * (0.2 + 0.8 * wave);
          let light = 0.62 * wave * wave;
          if (pointer) {
            const [dx, dy] = [x - pointer.x, y - pointer.y];
            const d = Math.hypot(dx, dy);
            if (d < REACH && d > 0) {
              const push = (1 - d / REACH) ** 2;
              r += max * 0.5 * push;
              light = Math.min(1, light + push * 0.7);
            }
          }
          if (box) {
            const away = Math.hypot(Math.max(0, Math.abs(x - box.x) - box.w), Math.max(0, Math.abs(y - box.y) - box.h));
            light *= ease((away - 10) / 90);
          }
          const path = buckets[Math.round(light * LEVELS)];
          path.moveTo(x + r, y);
          path.arc(x, y, r, 0, 7);
        }
      }
      buckets.forEach((path, i) => {
        if (!i) return;
        ctx.fillStyle = `rgb(255 255 255 / ${i / LEVELS})`;
        ctx.fill(path);
      });
      if (fee) {
        ctx.beginPath();
        for (let s = 0; s < fee.x.length && fee.x[s] <= front; s += 4) ctx.lineTo(fee.x[s], fee.y[s]);
        ctx.strokeStyle = AMBER;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };
  };
  return <DotCanvas make={make} id={JSON.stringify(spec)} />;
}

/** 2,000 dots, one of them the fee: 0.05% drawn as it is. */
export function FeeInDots() {
  const make = (w: number, h: number): Draw => {
    const cols = w > 460 ? 80 : 50;
    const rows = 2000 / cols;
    const [cw, ch] = [w / cols, h / rows];
    const max = Math.min(cw, ch) * 0.3;
    const feeAt = Math.floor(rows * 0.4) * cols + Math.floor(cols * 0.7);
    return (ctx, _w, _h, t) => {
      for (let i = 0; i < 2000; i++) {
        const [cx, cy] = [((i % cols) + 0.5) * cw, (Math.floor(i / cols) + 0.5) * ch];
        const wave = 0.5 + 0.5 * Math.sin(cx * 0.016 + cy * 0.03 - t * 1.4);
        ctx.fillStyle = i === feeAt ? AMBER : `rgb(26 68 242 / ${0.16 + 0.3 * wave})`;
        ctx.beginPath();
        ctx.arc(cx, cy, i === feeAt ? max * 1.9 : max * (0.55 + 0.35 * wave), 0, 7);
        ctx.fill();
      }
    };
  };
  return <DotCanvas make={make} id="fee" />;
}

/** The same drawing beside a list: stream i ends at row i. Rows share one height. */
export function FlowRows({ shares, children, className = "" }: { shares: number[]; children: ReactNode; className?: string }) {
  const n = shares.length;
  return (
    <div className={`flow-rows ${className}`}>
      <DotFlow
        lanes={lanesFor(shares, 24)}
        colors={shares.map((_, i) => colorOf(i))}
        ends={shares.map((_, i) => (i + 0.5) / n)}
        endSize={0.66 / n}
        trunk={[0.5, 0.66]}
        bend={[0.2, 0.92]}
        gap={7}
      />
      <ul>{children}</ul>
    </div>
  );
}
