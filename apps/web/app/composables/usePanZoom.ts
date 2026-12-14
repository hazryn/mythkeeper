/**
 * Pan and pinch-zoom for a picture inside a box, by touch, mouse and wheel. The picture is laid out at its zoomed size (not scaled with a CSS transform), so the browser draws its pixels sharp at every zoom instead of stretching a texture drawn at the start.
 *
 * Units: `base` is the picture's width in CSS pixels at zoom 1 (it fits the box's width); `scale` multiplies it; `x` and `y` are where the picture's top left corner sits in the box.
 */
export function usePanZoom(box: Ref<HTMLElement | null>, aspect: () => number, opts: { maxScale: () => number }) {
  const size = reactive({ w: 0, h: 0 });
  const view = reactive({ scale: 1, x: 0, y: 0 });
  const base = computed(() => size.w);
  const width = computed(() => base.value * view.scale);
  const height = computed(() => width.value / aspect());

  /** Zoom 1 shows the whole land; it never zooms out further. */
  const minScale = 1;

  /** Keeps the picture over the box: a side smaller than the box is centred, a larger one cannot be dragged past its edge. */
  function clamp() {
    const w = width.value;
    const h = height.value;
    view.x = w <= size.w ? (size.w - w) / 2 : Math.min(0, Math.max(size.w - w, view.x));
    view.y = h <= size.h ? (size.h - h) / 2 : Math.min(0, Math.max(size.h - h, view.y));
  }

  /** Zooms by `factor`, keeping the picture point under (px, py) in the box where it was. */
  function zoomAt(factor: number, px: number, py: number) {
    const next = Math.min(opts.maxScale(), Math.max(minScale, view.scale * factor));
    const k = next / view.scale;
    view.x = px - (px - view.x) * k;
    view.y = py - (py - view.y) * k;
    view.scale = next;
    clamp();
  }

  /** Shows the picture point (fx, fy), given as fractions of its size, in the middle of the box at the given zoom. */
  function centreOn(fx: number, fy: number, scale = view.scale) {
    view.scale = Math.min(opts.maxScale(), Math.max(minScale, scale));
    view.x = size.w / 2 - fx * width.value;
    view.y = size.h / 2 - fy * height.value;
    clamp();
  }

  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let moved = 0;
  let lastTap = 0;

  function local(e: PointerEvent | WheelEvent | MouseEvent) {
    const r = box.value!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function pinchOf() {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  function onDown(e: PointerEvent) {
    pointers.set(e.pointerId, local(e));
    moved = 0;
    if (pointers.size === 2) pinch = pinchOf();
  }

  function onMove(e: PointerEvent) {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    // Captured only once the finger really drags: a plain tap still reaches the pin under it as a click.
    if (moved >= 6 && !box.value?.hasPointerCapture(e.pointerId)) box.value?.setPointerCapture(e.pointerId);
    if (pointers.size >= 2 && pinch) {
      const now = pinchOf();
      view.x += now.mx - pinch.mx;
      view.y += now.my - pinch.my;
      zoomAt(now.dist / pinch.dist, now.mx, now.my);
      pinch = now;
      moved += 10;
      return;
    }
    view.x += p.x - prev.x;
    view.y += p.y - prev.y;
    moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
    clamp();
  }

  function onUp(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    // A double tap zooms in where the finger was, like on any map.
    if (p && moved < 6 && pointers.size === 0) {
      const now = performance.now();
      if (now - lastTap < 300) {
        zoomAt(2, p.x, p.y);
        lastTap = 0;
      } else lastTap = now;
    }
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const p = local(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  }

  /** True right after a drag, so a tap on a pin is told apart from the end of a pan. */
  const dragged = () => moved >= 6;

  let observer: ResizeObserver | null = null;
  onMounted(() => {
    const el = box.value!;
    observer = new ResizeObserver(() => {
      const fx = size.w ? (size.w / 2 - view.x) / width.value : 0.5;
      const fy = size.h ? (size.h / 2 - view.y) / height.value : 0.5;
      size.w = el.clientWidth;
      size.h = el.clientHeight;
      centreOn(fx, fy);
    });
    observer.observe(el);
    size.w = el.clientWidth;
    size.h = el.clientHeight;
    el.addEventListener('wheel', onWheel, { passive: false });
  });
  onBeforeUnmount(() => {
    observer?.disconnect();
    box.value?.removeEventListener('wheel', onWheel);
  });

  return { size, view, width, height, base, zoomAt, centreOn, dragged, handlers: { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onUp } };
}
