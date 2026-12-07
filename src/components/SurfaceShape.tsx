import { useLayoutEffect, useRef, type CSSProperties } from "react";

export type SurfaceEdge = "top" | "bottom" | "left" | "right";

interface Props {
  edge: SurfaceEdge;
  // Radius of the concave flares where the surface meets the screen edge, 0 when it has none
  flare: number;
  // Radius of the corners that point away from the screen edge
  radius: number;
  // Radius of the corners on the screen-edge side when there is no flare (a floating surface)
  edgeRadius?: number;
}

const INSET = 0.5;

// The surface's whole silhouette, flares included, as one path. It is both the clip of the fill
// layer (glass, texture, wallpaper) and the line drawn around it, so the flares can never differ
// from the body. Coordinates are the surface's own box; (ox, oy) shifts them into the fill layer,
// which reaches `flare` px past the box on the flare sides.
function silhouette(edge: SurfaceEdge, w: number, h: number, f: number, r: number, er: number, i: number, ox: number, oy: number): { d: string; closed: boolean } {
  const X = (x: number) => x + ox;
  const Y = (y: number) => y + oy;
  const P = (x: number, y: number) => `${X(x)} ${Y(y)}`;
  const arc = (rad: number, sweep: number, x: number, y: number) => `A ${rad} ${rad} 0 0 ${sweep} ${P(x, y)}`;
  const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));

  if (edge === "top") {
    const rr = clamp(r, Math.min(w / 2, h));
    const a = Math.max(0, rr - i);
    if (f > 0) {
      return { closed: false, d: `M ${P(-f, 0)} ${arc(f, 1, i, f)} V ${Y(h - rr)} ${arc(a, 0, rr, h - i)} H ${X(w - rr)} ${arc(a, 0, w - i, h - rr)} V ${Y(f)} ${arc(f, 1, w + f, 0)}` };
    }
    const te = clamp(er, Math.min(w / 2, h));
    const ta = Math.max(0, te - i);
    return { closed: true, d: `M ${P(i, h - rr)} V ${Y(te)} ${arc(ta, 1, te, i)} H ${X(w - te)} ${arc(ta, 1, w - i, te)} V ${Y(h - rr)} ${arc(a, 1, w - rr, h - i)} H ${X(rr)} ${arc(a, 1, i, h - rr)} Z` };
  }

  if (edge === "bottom") {
    const rr = clamp(r, Math.min(w / 2, h));
    const a = Math.max(0, rr - i);
    if (f > 0) {
      return { closed: false, d: `M ${P(-f, h)} ${arc(f, 0, i, h - f)} V ${Y(rr)} ${arc(a, 1, rr, i)} H ${X(w - rr)} ${arc(a, 1, w - i, rr)} V ${Y(h - f)} ${arc(f, 0, w + f, h)}` };
    }
    const be = clamp(er, Math.min(w / 2, h));
    if (be > 0) {
      const ba = Math.max(0, be - i);
      return { closed: true, d: `M ${P(i, h - be)} V ${Y(rr)} ${arc(a, 1, rr, i)} H ${X(w - rr)} ${arc(a, 1, w - i, rr)} V ${Y(h - be)} ${arc(ba, 1, w - be, h - i)} H ${X(be)} ${arc(ba, 1, i, h - be)} Z` };
    }
    return { closed: false, d: `M ${P(i, h)} V ${Y(rr)} ${arc(a, 1, rr, i)} H ${X(w - rr)} ${arc(a, 1, w - i, rr)} V ${Y(h)}` };
  }

  const rr = clamp(r, Math.min(w, h / 2));
  const a = Math.max(0, rr - i);
  if (edge === "left") {
    return { closed: false, d: `M ${P(0, -f)} ${arc(f, 0, f, i)} H ${X(w - rr)} ${arc(a, 1, w - i, rr)} V ${Y(h - rr)} ${arc(a, 1, w - rr, h - i)} H ${X(f)} ${arc(f, 0, 0, h + f)}` };
  }
  return { closed: false, d: `M ${P(w, -f)} ${arc(f, 1, w - f, i)} H ${X(rr)} ${arc(a, 0, i, rr)} V ${Y(h - rr)} ${arc(a, 0, rr, h - i)} H ${X(w - f)} ${arc(f, 1, w, h + f)}` };
}

export function SurfaceShape({ edge, flare, radius, edgeRadius = 0 }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  const horizontal = edge === "top" || edge === "bottom";
  const ox = horizontal ? flare : 0;
  const oy = horizontal ? 0 : flare;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The notch and dock are spring-animated, so this box changes on every
    // animation frame. Routing the clip through React state meant the fill was
    // always one commit behind the body: while the panel grew, the content laid
    // out at its final size while the glass behind it was still clipped to the
    // previous, smaller silhouette. The rows then spilled outside their own
    // background and the theme's edge decorations looked torn off it.
    // ResizeObserver runs after layout and before paint, so writing the clip
    // and the outline here keeps them in lockstep with the box on the same
    // frame, with no React round-trip in between.
    let lastW = -1;
    let lastH = -1;
    const apply = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      const fill = w > 0 && h > 0 ? silhouette(edge, w, h, flare, radius, edgeRadius, 0, ox, oy) : null;
      const line = w > 0 && h > 0 ? silhouette(edge, w, h, flare, radius, edgeRadius, INSET, 0, 0) : null;
      const fillEl = fillRef.current;
      if (fillEl) {
        fillEl.style.clipPath = fill ? `path('${fill.d}${fill.closed ? "" : " Z"}')` : "inset(0 0 100% 0)";
      }
      const pathEl = pathRef.current;
      if (pathEl) {
        if (line) pathEl.setAttribute("d", line.d);
        else pathEl.removeAttribute("d");
      }
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, [edge, flare, radius, edgeRadius, ox, oy]);

  const fillStyle: CSSProperties = {
    left: horizontal ? -flare : 0,
    right: horizontal ? -flare : 0,
    top: horizontal ? 0 : -flare,
    bottom: horizontal ? 0 : -flare,
    // Hidden until the first measurement lands; the layout effect above writes
    // the real path before the first paint.
    clipPath: "inset(0 0 100% 0)",
  };

  return (
    <>
      <div ref={fillRef} className="surface-fill" style={fillStyle} aria-hidden="true" />
      <svg ref={ref} className="edge-outline" aria-hidden>
        <path ref={pathRef} />
      </svg>
    </>
  );
}
