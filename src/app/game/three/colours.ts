/**
 * CSS colours for three.js. The tokens use oklch, var() and color-mix(), which three.js cannot parse, so each
 * colour is computed by the browser (a probe element), painted onto a 1×1 canvas and read back as sRGB bytes.
 * The 3D scenes and the SVG therefore show the same colours. Browser only.
 */
const cache = new Map<string, string>();
let ctx: CanvasRenderingContext2D | null = null;

/** Any CSS colour, tokens included, as "rgb(r, g, b)". */
export function resolveColour(css: string): string {
  const hit = cache.get(css);
  if (hit) return hit;
  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.color = css;
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  ctx ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  let out = computed;
  if (ctx) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    out = `rgb(${r}, ${g}, ${b})`;
  }
  cache.set(css, out);
  return out;
}

/** Whether this browser can draw WebGL. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
