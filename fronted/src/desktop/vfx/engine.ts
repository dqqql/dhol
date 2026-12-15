import type { VfxId } from '@dhgc/shared/desktop'
import { VFX_BY_ID, clampVfxScale, isValidHexColor, isValidVfxId } from '@dhgc/shared/desktop'
import type { VfxAnchorResolver, VfxAnchors, VfxEngine, VfxHandle, VfxPalette, VfxParameters, VfxPlayOptions, VfxPreset, VfxRegistry } from './types'
// Preset options are an intentionally open, data-driven drawing vocabulary.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DrawArgs = { [key: string]: any }

// [1 Constants & palette]
    const GLASS_ALPHA = 0.38;
    const K = "#111111",
      W = "#FAF9F6",
      tau = Math.PI * 2,
      { sin, cos, floor } = Math;
    export function derivePalette(hex: string): VfxPalette {
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)!
        .map((x) => parseInt(x, 16) / 255);
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min,
        l = (max + min) / 2;
      const h = !d ? 0 : 60 * (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d);
      const s = d ? (100 * d) / (1 - Math.abs(2 * l - 1)) : 0;
      const tone = (v: number) => "hsl(" + h + " " + s + "% " + v + "%)";
      return { main: hex, dark: tone(l * 52), light: tone(68 + l * 28) };
    }
    // [2 Engine: scheduler/rAF/impact]
    export function createVfxEngine(ctx: CanvasRenderingContext2D, resolveAnchor: VfxAnchorResolver, initialCellSize: number, registry?: VfxRegistry): VfxEngine {
      let grid = initialCellSize;
      let rafId: number | null = null;
      let destroyed = false;
      let dpr = 1;
      const tile = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(10, 10) : Object.assign(document.createElement('canvas'), { width: 10, height: 10 });
      const dot = tile.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      dot.fillStyle = K;
      for (const x of [2.5, 7.5]) {
        dot.beginPath();
        dot.arc(x, x, 1.55, 0, tau);
        dot.fill();
      }
      const screenInk = ctx.createPattern(tile, "repeat") ?? K;
      const primitives = {
        Numeral,
        Weather,
        Flames,
        Lattice,
        Dashes,
        Field,
        Ribbon,
        Parabola,
        Link,
        Band,
        Bolt,
        Beam,
        Shockwave,
        Slash,
        Shards,
        Dome,
        Cone,
        Column,
        GroundPatch,
        Assemble,
        Badge,
        Afterimage,
      };
      function defaultsFor(preset: VfxPreset): VfxParameters {
        const defaults = preset.defaults ?? { color: preset.color, size: preset.scale, speed: 1, radiusCells: preset.radiusCells };
        return {
          palette: derivePalette(defaults.color),
          size: defaults.size,
          speed: defaults.speed,
          radius: defaults.radiusCells,
        };
      }
      function stop(item: VfxHandle): void {
        if (destroyed || item.exitAt !== undefined) return;
        item.exitAt = item.time;
      }
      function clear(): void {
        active = [];
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null; scheduled = false; hold = shake = 0;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, api.width, api.height);
        api.onFrame?.({ count: 0, fps: 0, offset: 0 });
      }
      function destroy(): void { if (destroyed) return; clear(); destroyed = true; }
      function setCellSize(size: number): void { if (Number.isFinite(size) && size > 0) grid = size; }
      function resize(cssWidth: number, cssHeight: number, pixelRatio = 1): void {
        if (destroyed) return;
        const width = Number.isFinite(cssWidth) ? Math.max(0, cssWidth) : 0;
        const height = Number.isFinite(cssHeight) ? Math.max(0, cssHeight) : 0;
        dpr = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
        ctx.canvas.width = Math.round(width * dpr);
        ctx.canvas.height = Math.round(height * dpr);
        ctx.canvas.style.width = width + 'px'; ctx.canvas.style.height = height + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        api.width = width; api.height = height;
      }
      const api: VfxEngine = {
        defaultsFor, stop, clear, destroy, setCellSize, resize,
        width: ctx.canvas.width, height: ctx.canvas.height,
        playPreset,
        get active() {
          return active;
        },
        impact: true,
        slow: false,
      };
      let scheduled = false,
        active: VfxHandle[] = [],
        last = 0,
        frames = 0,
        sample = 0,
        hold = 0,
        shake = 0,
        flash: boolean | string = false;
      function InvertFlash() {
        if (!api.backdrop) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.fillRect(0, 0, api.width, api.height);
          api.onInvertFlash?.();
          return;
        }
        ctx.globalCompositeOperation = 'destination-over';
        api.backdrop();
        ctx.globalCompositeOperation = 'difference';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, api.width, api.height);
        ctx.globalCompositeOperation = 'source-over';
      }
      function Impact(duration = 60, mode: boolean | string = true) {
        if (!api.impact) return;
        hold = duration;
        shake = 145;
        flash = mode;
      }
      function playPreset(idOrPreset: VfxId | VfxPreset, anchors: VfxAnchors, options: VfxPlayOptions = {}): VfxHandle | null {
        if (destroyed) return null;
        const preset: VfxPreset | null = typeof idOrPreset === 'string'
          ? isValidVfxId(idOrPreset) && registry?.[idOrPreset] ? { ...VFX_BY_ID[idOrPreset], tracks: registry[idOrPreset] } : null
          : idOrPreset;
        if (!preset) return null;
        const params = defaultsFor(preset);
        if (options.color !== undefined && isValidHexColor(options.color)) params.palette = derivePalette(options.color);
        if (options.scale !== undefined) params.size = clampVfxScale(options.scale);
        if (options.speed !== undefined && Number.isFinite(options.speed)) params.speed = Math.max(0.1, Math.min(4, options.speed));
        if (!scheduled) {
          scheduled = true; last = sample = performance.now(); frames = 0;
          rafId = requestAnimationFrame(tick);
        }
        const item: VfxHandle = { preset, anchors, params, time: 0 };
        active.push(item);
        return item;
      }
      const ENTER = 160,
        EXIT = 220;
      function render({ preset, anchors, params, time, exitAt }: VfxHandle) {
        const life = !preset.persistent
          ? 1
          : Math.min(1, (exitAt ?? time) / ENTER) *
            (exitAt === undefined ? 1 : 1 - phase((time - exitAt) / EXIT));
        const s = ((params.size * grid) / 50) * (preset.category === "blade" ? MELEE_SCALE : 1),
          radius = params.radius ? params.radius * grid : 120 * s;
        for (const [type, start, duration = 0, key = "self", o = {}] of preset.tracks) {
          if (type === "Impact" || time < start) continue;
          const t = preset.persistent ? (time - start) % duration : time - start;
          if (t >= duration) continue;
          if (duration <= 0) continue;
          const [a, b] = String(key).split(':').map(k => resolveAnchor(anchors, k));
          if (!a) continue;
          const dx = b ? b.x - a.x : 0,
            dy = b ? b.y - a.y : 0;
          const angle = Math.atan2(dy, dx);
          at(a.x, a.y, angle, () => {
            const envelope = o.ground || o.sites ? Math.ceil(life * 5) / 5 : life;
            ctx.scale(envelope, envelope);
            const primitive = (primitives as Record<string, (args: DrawArgs) => void>)[type];
            if (!primitive) return;
            primitive({
              age: time,
              life,
              u: t / duration,
              t,
              p: params.palette,
              s,
              radius,
              angle,
              length: preset.spatial === "cone" ? radius : Math.hypot(dx, dy),
              o,
            });
          });
        }
      }
      function tick(now: number) {
        rafId = null;
        if (destroyed) return;
        const { width, height } = api;
        const dt = Math.min(50, Math.max(0, now - last)) * (api.slow ? 0.25 : 1);
        last = now;
        const step = Math.max(0, dt - hold);
        hold = Math.max(0, hold - dt);
        shake = Math.max(0, shake - dt);
        active = active.filter((item) => {
          const { preset, params, time } = item;
          item.time += step * params.speed;
          for (const [type, start, duration, mode] of preset.tracks)
            if (type === "Impact" && time < start && item.time >= start) Impact(duration ?? 60, mode ?? true);
          if (item.exitAt !== undefined) return item.time - item.exitAt < EXIT;
          return preset.persistent || preset.tracks.some(([, start, d]) => item.time < start + (d ?? 0));
        });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        if (flash === true) {
          ctx.fillStyle = W;
          ctx.fillRect(0, 0, width, height);
        }
        const offset = shake ? 3 * sin(shake * 0.18) : 0;
        at(offset, -offset, 0, () => {
          for (const item of active) {
            if (flash === true)
              render({ ...item, params: { ...item.params, palette: { main: K, dark: W, light: K } } });
            else render(item);
          }
        });
        if (flash === "invert") InvertFlash();
        flash = false;
        let fps;
        frames++;
        if (!active.length || now - sample >= 250) {
          fps = active.length ? Math.round((frames * 1000) / (now - sample)) : 0;
          frames = 0;
          sample = now;
        }
        api.onFrame?.({ count: active.length, fps, offset: active.length ? offset : 0 });
        api.onImpact?.(active.length ? offset : 0);
        if (active.length) rafId = requestAnimationFrame(tick);
        else {
          scheduled = false;
          hold = shake = 0;
        }
      }

      // [3 Primitives]
      // Six identical branched arms meet at a solid hexagonal centre.
      const snowArms = new Path2D();
      for (let i = 0; i < 6; i++) {
        const a = (tau * i) / 6;
        const arm = [-1, -4, -1, -7, -5, -11, -5, -13, -1, -10, 0, -17, 1, -10, 5, -13, 5, -11, 1, -7, 1, -4];
        for (let j = 0; j < arm.length; j += 2) {
          const x = arm[j] * cos(a) - arm[j + 1] * sin(a),
            y = arm[j] * sin(a) + arm[j + 1] * cos(a);
          if (!j) snowArms.moveTo(x, y);
          else snowArms.lineTo(x, y);
        }
        snowArms.closePath();
      }
      const shapes = {
        frostStar: ["M0 -5L4.33 -2.5V2.5L0 5 -4.33 2.5V-2.5Z", "M0 -3L2 0 0 3 -2 0Z"],
        windStroke: ["M-23 -3Q-3 4 14 -1L23 -6Q11 9 -23 -3Z"],
        boot: [
          "M-13 -18H5V-6L10 1Q23 2 22 12L20 15H4L-3 12V16H-14V8L-12 2Z",
          "M-11 -15H3V-11H-11ZM-12 8H1L7 11H20L19 13H5L0 10H-12Z",
        ],
        wing: ["M4 -3L-23 -12 -17 -4 -5 0 -20 -1 -13 6 -3 6Z", "M-18 -7L-2 -2 -15 -4Z"],
        seal: ["M0 -15L13 7.5H-13ZM0 -13L11.3 6.5H-11.3Z"],
        tileRune: ["M-11 -11H11V11H-11Z", "M-6 1L2 -9 0 -2H7L-2 9 0 1Z"],
        gem: ["M0 -14L11 0 0 14 -11 0Z", "M0 -10L0 7 -7 0Z"],
        box: ["M-10 -10H10V10H-10Z", "M-7 -7H7L2 -2H-7Z"],
        hex: ["M-12 0L-6 -11H6L12 0 6 11H-6Z", "M-7 0L0 -7 7 0 0 7Z"],
        rune: ["M0 -15L13 0 0 15 -13 0Z", "M-7 0L1 -10 -1 -2H6L-2 10 0 2Z"],
        star: ["M0 -15L3 -3 14 0 3 3 0 15 -3 3 -14 0 -3 -3Z", "M0 -6L3 0 0 6 -3 0Z"],
        shard: ["M-6 -7L3 -13 9 3 -2 14 -10 4Z", "M-3 -6L3 -10 0 6Z"],
        bar: ["M-15 -3H15V3H-15Z"],
        cross: ["M-4 -13H4V-4H13V4H4V13H-4V4H-13V-4H-4Z"],
        body: ["M-6 -20H6V-9H-6ZM-12 -6H12L7 4 9 17H2L0 8 -2 17H-9L-7 4Z"],
        note: ["M-10 2H-3V-13L10 -10V-3L1 -6V8L-5 13 -12 9Z", "M-7 4H-3V7H-7Z"],
        needle: ["M-30 0L-6 -4 32 0 -6 4Z", "M-18 0L-5 -2 13 0Z"],
        crest: ["M-14 -14L3 -12 14 -4 11 6 4 10 6 3 2 2 -6 15 -14 14Z", "M-11 -11L4 -9 11 -3 5 1 0 -3 -7 8Z"],
        drop: ["M-5 3L0 -14 6 3 4 10 -4 11Z", "M-2 2L0 -5 1 6Z"],
        foam: ["M-14 -3L7 -6 14 0 7 4 -14 3Z", "M-9 -2H6V1H-9Z"],
        plate: ["M-13 -9H13L10 3 0 12 -10 3Z", "M-9 -6H9L0 -1Z"],
        chevron: ["M-14 0L0 -12 14 0 14 9 0 -3 -14 9Z", "M-9 0L0 -8 9 0 0 -5Z"],
        chain: ["M-15 -7H15V7H-15ZM-10 -3H10V3H-10Z"],
        lock: ["M-12 -3H-8V-12H8V-3H12V12H-12Z", "M-4 -4V-9H4V-4ZM-2 0H2V7H-2Z"],
        mark: ["M-7 -13H7L0 5Z"],
        dice: ["M0 -15L14 -5 9 11 -8 12 -14 -4Z", "M0 -11L8 -3 0 7 -8 -3Z"],
        linkArrow: ["M-13 -5H1V-10L14 0 1 10 1 5H-13Z"],
        mouth: ["M-15 0L-7 -6 0 -4 7 -6 15 0 5 6 -5 6Z", "M-10 0L0 -2 10 0 0 2Z"],
        shaft: [
          "M-30 -6L-20 -6 -16 -2 15 -2 12 -7 30 0 12 7 15 2 -16 2 -20 6 -30 6 -26 0Z",
          "M16 -2L24 0H16Z",
        ],
        knife: ["M-18 -4L-10 -2 -7 -6 -6 -3 8 -5 20 0 8 5 -6 3 -7 6 -10 2 -18 4Z", "M-4 -2H10L17 0H-4Z"],
        rock: ["M-14 1L-11 -9 0 -15 12 -10 16 4 6 14 -7 12Z", "M-10 -7L0 -12 10 -8 0 -5 -5 3Z"],
        leaf: ["M-12 11L-7 -4 13 -12 9 4 -3 11Z", "M-8 8L8 -7 2 3Z"],
        thorn: ["M-16 2L-7 -5 -11 -17 0 -6 15 -3 16 2 4 1 8 13 -5 2 -16 7Z", "M-9 -1L-4 -3 6 -2Z"],
        crack: ["M-21 0L-5 -6 -6 -17 1 -5 6 2 21 -2 3 10 -3 1Z"],
        shell: ["M-16 -5H9L17 0 9 5H-16Z", "M-11 -3H6L9 -1H-11Z"],
        guard: ["M-14 -9L0 -14 14 -9 12 5 0 15 -12 5Z", "M-10 -7L0 -10V10L-8 3Z"],
        icicle: ["M-7 12L-10 -2 0 -24 10 -2 7 12Z", "M-6 -1L0 -18 0 9 -4 8Z"],
        snow: [
          "M-2 -12H2V-4L10 -8 12 -4 4 0 12 5 9 9 2 4 2 12 -2 12 -2 4 -10 9 -12 4 -4 0 -12 -5 -10 -9 -2 -4Z",
        ],
        storm: ["M-20 6L-18 -5 -11 -7 -6 -14 6 -13 11 -6 19 -4 21 6Z", "M-15 -1L-5 -11 3 -10 -8 -3Z"],
        zap: ["M-1 -17L-10 3 0 2 -4 18 11 -5 2 -4 8 -17Z"],
        orb: ["M0 -12L9 -9 12 0 9 9 0 12 -9 9 -12 0 -9 -9Z", "M-8 -1L-5 -6 2 -8 -4 -2Z"],
        spore: [
          "M0 -15L4 -9 12 -10 10 -3 15 3 9 6 8 13 0 9 -7 13 -8 6 -15 3 -9 -2 -12 -10 -4 -8Z",
          "M-5 0L0 -6 5 0 0 6Z",
        ],
        bone: ["M-8 14L-10 2 -6 -9 -2 -14 3 -13 9 -3 8 14Z", "M-6 5L-3 -8 0 -9 -2 6Z"],
        skull: [
          "M-13 0L-12 -9 -6 -13 6 -13 12 -9 13 0 7 5 6 12 -6 12 -7 5Z",
          "M-10 -5L-2 -2 -4 2 -8 1ZM10 -5L2 -2 4 2 8 1ZM-1 7H1V12H-1Z",
        ],
        ghost: ["M-10 14V-7L-5 -13H5L10 -7V14L4 8 0 13 -5 8Z", "M-7 -4H-2V1H-7ZM2 -4H7V1H2Z"],
        splash: [
          "M-18 2L-24 -6 -11 -5 -8 -11 6 -8 13 -11 16 -4 25 -2 18 5 21 8 9 7 5 12 -8 7 -16 9Z",
          "M-16 -2L-7 -8 8 -6 -3 -5 -8 0Z",
        ],
        triangle: ["M0 -16L16 12H-16Z", "M-2 -7H2L1 4H-1ZM-2 6H2V9H-2Z"],
        pin: ["M0 15L-10 0 -9 -10 0 -14 9 -10 10 0Z", "M0 0L-6 -5 0 -10 6 -5Z"],
      };
      // Local coordinates, with solid paper cuts and an optional printed screen.
      function at(x: any, y: any, a: any, draw: any) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        draw();
        ctx.restore();
      }
      function paint(fill: any, stroke: any, width: any, dots: any = false) {
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (dots) {
          ctx.fillStyle = screenInk;
          ctx.fill();
        }
        if (stroke && width) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = width;
          ctx.stroke();
        }
      }
      function poly(points: any, fill: any, stroke: any = K, width: any = 2, dots: any = false) {
        ctx.beginPath();
        for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
        ctx.closePath();
        paint(fill, stroke, width, dots);
      }
      function ring(r: any, c: any, w: any) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, tau);
        paint(null, c, w);
      }
      function diamond(x: any, y: any, w: any, h: any, c: any, edge: any = K) {
        poly([x - w, y, x, y - h, x + w, y, x, y + h], c, edge);
      }
      const phase = (u: number) => floor(u * 5) / 5,
        ease = (u: number) => 1 - (1 - u) ** 3;
      const hash = (i: number) => (((sin(i * 41.39 + 9) * 3245) % 1) + 1) % 1;
      // Shared silhouettes for the projectiles and their fragments.
      function flame(p: any, beat: any) {
        const tip = [-13, 0, 14, 5][beat % 4];
        poly(
          [
            6,
            0,
            -8,
            -18,
            -36,
            -31,
            -27,
            -17,
            -70,
            -27,
            -99,
            -45 + tip,
            -86,
            -18,
            -64,
            -9,
            -108,
            -11,
            -143,
            tip,
            -99,
            7,
            -72,
            5,
            -87,
            21,
            -110,
            33 - tip,
            -75,
            32,
            -44,
            21,
            -57,
            34,
            -13,
            21,
          ],
          p.main,
          K,
          2,
          true,
        );
        poly(
          [1, 1, -26, -13, -48, -10, -74, -18, -50, -1, -99, tip * 0.42, -61, 10, -75, 21, -27, 13],
          p.light,
          K,
          2,
        );
        poly([-6, 1, -31, -6, -62, 3, -39, 4, -46, 10], W, null);
      }
      function crystal(p: any, l: any, h: any) {
        poly([0, 0, -l * 0.72, -h, -l, -h * 0.46, -l, h * 0.46, -l * 0.72, h], p.main);
        poly([-1, 0, -l * 0.72, -h, -l, -h * 0.46, -l * 0.7, -h * 0.28], p.light, null);
        poly([-2, 0, -l * 0.7, h * 0.28, -l, h * 0.46, -l * 0.72, h], p.dark, null, 0, true);
        poly(
          [-l * 0.7, -h * 0.28, -l * 0.72, -h, -l, -h * 0.46, -l, h * 0.46, -l * 0.7, h * 0.28],
          p.dark,
          K,
          1.5,
        );
        poly([-l * 0.14, -h * 0.1, -l * 0.69, -h * 0.24, -l * 0.69, -h * 0.5], W, null);
        poly([-l * 0.94, -h * 0.3, -l * 0.76, -h * 0.74, -l * 0.78, -h * 0.37], p.light, null);
      }
      function elementalTrail(element: any, p: any, beat: any, reach: any, angle: any, v: any) {
        for (let i = 0; i < 10; i++) {
          const q = i / 10,
            d = 85 + q * 270 + v * q * 50;
          if (d > reach) break;
          const k = 1 - q * 0.75,
            side = i % 2 ? 1 : -1;
          if (element === "fire") {
            at(-d, side * (12 + hash(i) * 23 + q * v * 25), 0.19 * sin(beat + i), () => {
              const b = 15 * k,
                y = sin(beat + i) * b;
              poly(
                [
                  0,
                  0,
                  -b,
                  -b,
                  -2 * b,
                  -0.75 * b,
                  -4 * b,
                  y - 1.5 * b,
                  -3 * b,
                  0,
                  -5 * b,
                  b + y,
                  -2 * b,
                  b,
                  -b,
                  b * 0.67,
                ],
                i % 3 ? p.main : p.light,
              );
            });
            const rise = (26 + hash(i + 12) * 67) * q * v;
            at(-d - sin(angle) * rise, side * 32 - cos(angle) * rise, -angle, () =>
              diamond(0, 0, 6 * k, 11 * k, p.main),
            );
          } else {
            at(-d, side * (17 + hash(i) * 17), 0, () => {
              poly([0, 0, -60 * k, -3 * k, -85 * k, 0, -45 * k, 2 * k], i % 2 ? p.main : W, K, 1);
              at(-24, side * 13, (hash(i) - 0.5) * 1.3, () => crystal(p, 35 * k, 10 * k));
            });
          }
        }
      }
      // Sweep the flame tips downstream while their roots rotate with the core.
      function corona(p: any, beat: any, v: any, r: any, scale: any) {
        const w = 2 / scale;
        ctx.lineJoin = "bevel";
        for (let i = 0; i < 13; i++) {
          const a = (tau * i) / 13 + 0.42 * v;
          const curl = sin(a),
            back = (1 - cos(a)) / 2;
          const flicker = hash(i + (beat % 4) * 13);
          const reach = (0.12 + back * 1.42) * (0.7 + flicker * 0.65);
          const x = r * cos(a),
            y = r * curl;
          const tipX = x * (1.4 + flicker * 0.17) - reach * r,
            tipY = y * (1.32 + flicker * 0.57);
          const tx = -curl * r * 0.38,
            ty = cos(a) * r * 0.38;
          poly(
            [
              x * 0.76 - tx,
              y * 0.76 - ty,
              (x + tipX) * 0.5 - tx * 0.72,
              (y + tipY) * 0.5 - ty * 0.72,
              tipX,
              tipY,
              x * 1.17 + tx * 0.13 - 16 * back,
              y * 1.18 + ty * 0.24,
              x * 1.25 + tx * 0.55 - 24 * back,
              y * 1.25 + ty * 0.82,
              x * 0.82 + tx,
              y * 0.82 + ty,
            ],
            i % 3 ? p.main : p.light,
            K,
            w,
          );
        }
        for (const [x, y, k, c] of [
          [0, 0, 1, p.dark],
          [0.04, -0.1, 0.85, p.main],
          [0.11, -0.14, 0.63, p.light],
          [0.1, -0.06, 0.36, W],
        ]) {
          ctx.beginPath();
          ctx.arc(x * r, y * r, k * r, 0, tau);
          paint(c, k === 1 ? K : null, w, k === 1);
        }
        at(0, 0, v * 0.81, () =>
          poly(
            [
              -r * 0.73,
              -r * 0.17,
              -r * 0.59,
              -r * 0.51,
              -r * 0.27,
              -r * 0.74,
              -r * 0.1,
              -r * 0.74,
              -r * 0.44,
              -r * 0.47,
            ],
            W,
            null,
          ),
        );
      }
      function Bolt({ u, t, p, s, length, o, angle }: DrawArgs) {
        const v = Math.max(0, (u - 0.19) / 0.81),
          x = length * v ** 1.32;
        const beat = floor(t * 0.03),
          scale = s * (v ? 1 : 0.4 + 0.75 * phase(u / 0.19));
        motif(x, 0, 0, scale, () => {
          elementalTrail(o.element, p, beat, x / scale, angle, v);
          if (o.orb) corona(p, beat, v, o.orb, scale);
          else if (o.element === "fire") flame(p, beat);
          else crystal(p, 204, 26);
        });
      }
      function Beam({ u, length, p, s, t }: DrawArgs) {
        const n = Math.max(4, Math.ceil(length / 44)),
          seed = floor(t / 43) * 29;
        const path = [[0, 0]];
        for (let i = 1; i < n; i++) {
          const x = (length * (i + hash(i + seed + 37) * 0.62 - 0.31)) / n,
            y = (hash(i + seed + 1) > 0.5 ? 1 : -1) * (6 + hash(i + seed) * 30) * s;
          path.push([x, y]);
          if (i % 3 !== 2) path.push([x - (length / n) * 0.24, y * 0.18]);
          if (i % 3 === 1)
            poly(
              [x - 6, y, x + 14, y * 2, x + 7, y * 2, x + 40, y * 3, x + 16, y * 1.5, x + 21, y * 1.6],
              p.main,
            );
        }
        path.push([length, 0]);
        for (const [c, w] of [
          [K, 16],
          [p.main, 11],
          [W, 3],
        ]) {
          ctx.beginPath();
          for (const [x, y] of path) ctx.lineTo(x, y);
          ctx.strokeStyle = c;
          ctx.lineWidth = w * s * (1 - phase(u));
          ctx.stroke();
        }
        diamond(length, 0, 11 * s, 19 * s, p.light);
      }
      function Shockwave({ u, p, s, o, radius }: DrawArgs) {
        const r = o.charge ? 40 * s * (1 - 0.9 * u) : radius * ease(Math.min(1, u * 1.35));
        const w = (1 - phase(u)) * s;
        if (o.cloud) {
          cloud(radius, p, s, u);
          return;
        }
        if (o.heal) {
          ring(r * 0.62, K, 8 * w);
          ring(r * 0.62, p.main, 4 * w);
          for (let i = 0; i < 36; i++)
            at(0, 0, (i * tau) / 36 + u * 0.4, () => {
              const x = r * 0.73;
              if (i % 6 === 0) diamond(x, 0, r * 0.14, r * 0.065, W);
              else
                poly(
                  [x - 4 * w, -2 * w, x + 5 * w, -2 * w, x + 5 * w, 2 * w, x - 4 * w, 2 * w],
                  i % 2 ? p.main : K,
                  null,
                );
            });
        }
        if (o.burst) {
          for (const [scale, color] of [
            [1, p.main],
            [0.72, p.light],
            [0.48, W],
          ]) {
            const rays = [];
            for (let i = 0; i < 28; i++) {
              const a = (i * tau) / 28,
                distance = r * scale * (i % 2 ? 0.36 : 0.6 + hash(i + 2) * 0.38) * (1 - phase(u) * 0.85);
              rays.push(cos(a) * distance, sin(a) * distance);
            }
            poly(rays, color, K, 2, scale === 1);
          }
        }
        if (o.spikes)
          for (let i = 0; i < o.spikes; i++) {
            const a = hash(i),
              l = r * (0.22 + 0.57 * a) * w,
              b = Math.min(15 * w, r * 0.1);
            at(0, 0, (i * tau) / o.spikes, () =>
              poly([r - l, -b, r * 0.93, 0, r - l, b, r - l * 1.3, 0], i % 3 ? p.main : W, K, 2, i % 2),
            );
          }
        const band = Math.min(r / 3, (o.thin ? 6 : 20) * w);
        ring(r - band / 2, K, band);
        ring(r - band / 2, p.main, band * 0.7);
        ring(r - band * 0.73, W, band * 0.15);
        if (!o.thin) ring(r * 0.85, K, 2 * w);
      }
      const MELEE_SCALE = 1.5;
      function Slash({ u, p, s, o }: DrawArgs) {
        const span = 36;
        const { angle, curvature = 24, count = 1 } = o;
        const end = Math.min(1, u * 3.6),
          start = Math.max(0, (u - 0.54) / 0.46);
        for (let j = 0; j < count; j++)
          at(0, 0, angle + j * (o.spread || 0), () => {
            // Keep the midpoint between the blade tips fixed across mirrored strokes.
            ctx.translate(0, (-curvature * s) / 2);
            const edge = [],
              inside = [];
            for (let i = 0; i <= 20; i++) {
              const q = i / 20,
                t = (start + (end - start) * q) * 2 - 1;
              const x = span * t * s,
                y = curvature * (t * t - 0.5) * s;
              edge.push(x, y);
              inside.unshift(x, y + sin(q * Math.PI) * span * 0.32 * s * (1 - phase(u) * 0.85));
            }
            const blade = edge.concat(inside);
            ctx.lineJoin = "bevel";
            poly(blade, p.main, W, 5);
            poly(blade, p.main);
            for (let i = 0; i < 2; i++) {
              const d = span * s,
                y = (0.16 + i * 0.14) * d;
              poly(
                [
                  d * (2 * start - 1) * 0.9,
                  y,
                  d * (2 * end - 1) * 0.68,
                  y - 0.22 * d,
                  d * (start + end - 1),
                  y - 0.15 * d,
                ],
                i ? K : p.main,
                null,
              );
            }
            if (u > 0.24 && u < 0.58) {
              const b = (0.58 - u) * span * 1.45 * s * (o.spark ?? 1);
              poly(
                [
                  -b,
                  0,
                  -b * 0.2,
                  -b * 0.2,
                  0,
                  -b * 1.4,
                  b * 0.2,
                  -b * 0.2,
                  b,
                  0,
                  b * 0.2,
                  b * 0.2,
                  0,
                  b * 1.4,
                  -b * 0.2,
                  b * 0.2,
                ],
                W,
                K,
                1.5,
              );
            }
          });
      }
      function fireBurst(u: any, t: any, p: any, s: any) {
        const beat = floor(t * 0.03),
          k = (1 - phase(u)) ** 0.6;
        for (let i = -1; i <= 1; i++) {
          at(i * 19 * s, -u * 68 * s, Math.PI / 2 + i * 0.46, () => {
            const scale = s * (i ? 0.65 : 1.12) * k;
            ctx.scale(scale, scale * (0.4 + 0.78 * ease(Math.min(1, u * 4))));
            flame(p, beat + i + 1);
          });
        }
        for (let i = 0; i < 10; i++) {
          const b = s * (4 + hash(i) * 6) * k;
          diamond(
            (hash(i + 4) - 0.5) * 180 * s * ease(u),
            -(25 + u * (100 + hash(i + 13) * 130)) * s,
            b,
            b * 1.65,
            i % 3 ? p.main : p.light,
          );
        }
      }
      function frostBurst(u: any, p: any, s: any) {
        const k = 1 - phase(u),
          spread = ease(Math.min(1, u * 3));
        // Cracks grow along the ground before the crystals fall back.
        at(0, 0, 0, () => {
          ctx.scale(s, s * 0.43);
          for (let i = 0; i < 7; i++)
            at(0, 0, (i * tau) / 7, () => {
              const d = (95 + hash(i) * 64) * spread;
              poly(
                [0, 0, d * 0.44, -16, d * 0.62, 2, d, 6, d * 0.57, 13 * k + 2, d * 0.4, 10 * k - 16],
                p.light,
                K,
                2 * k,
              );
              poly([d * 0.56, 5, d * 0.72, 29, d * 0.65, 5], p.main, null);
            });
        });
        for (let i = 0; i < 13; i++) {
          const a = (i * tau) / 13,
            d = (80 + hash(i) * 65) * spread * s;
          const y = d * sin(a) * 0.82 + s * (310 * u * u - 158 * u);
          const ground = s * (19 + hash(i) * 36);
          const size = (0.68 + hash(i + 7) * 0.43) * s * (y > ground ? k * 0.5 : k);
          at(d * cos(a), Math.min(y, ground), a + u * u * 3, () => crystal(p, 88 * size, 14 * size));
        }
      }
      function Shards({ u, t, p, s, o, radius }: DrawArgs) {
        if (o.element === "fire") return fireBurst(u, t, p, s);
        if (o.element === "ice") return frostBurst(u, p, s);
        for (let i = 0; i < o.n; i++) {
          const a = i * 2.4,
            v = hash(i),
            d = radius * (0.54 + hash(i + 31) * 1.35),
            k = (1 - phase(u)) * s;
          const x = d * cos(a) * u,
            y = (sin(a) * d - 130 * s) * u + 210 * s * u * u;
          if (o.cross) {
            const b = (8 + v * 13) * k;
            at(cos(a) * radius * 0.76, -u * radius * (o.lift ?? 1.4) + sin(a) * (o.lift ? 68 : 45), 0, () => {
              ctx.scale(b, b);
              poly(
                [
                  -1, -0.33, -0.33, -0.33, -0.33, -1, 0.33, -1, 0.33, -0.33, 1, -0.33, 1, 0.33, 0.33, 0.33,
                  0.33, 1, -0.33, 1, -0.33, 0.33, -1, 0.33,
                ],
                i % 3 ? p.main : W,
                K,
                2 / b,
              );
            });
          } else {
            const ground = (0.35 + v * 0.55) * radius;
            if (y > ground + 38) continue;
            at(x, Math.min(y, ground), a + u * 6, () => {
              const b = (5 + v * 16) * k * (y > ground ? 0.4 : 1);
              if (o.blocks) {
                ctx.scale(0.63, 0.63);
                poly([-b, -b, b, -b, b, b, -b, b], i % 2 ? p.main : p.dark, K, 2, i % 3 === 0);
                poly([-b, -b, b, -b, b * 0.4, -b * 0.46, -b, -b * 0.46], W, null);
                return;
              }
              poly(
                [-b, -b * 0.6, b * 1.7, 0, -b * 0.55, b * 0.7],
                i % 4 ? p.main : p.light,
                K,
                2,
                i % 3 === 0,
              );
            });
          }
        }
      }
      function Dome({ u, p, s }: DrawArgs) {
        const r = grid * 1.2 * s;
        function glass(fill: any) {
          ctx.globalAlpha = GLASS_ALPHA;
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.globalAlpha = 1;
          paint(null, K, 2);
        }
        ctx.beginPath();
        ctx.arc(0, 0, r - 1, 0, tau);
        glass(p.main);
        ctx.save();
        ctx.clip();
        ring(r - 4, p.main, 4);
        ring(r - 7, W, 2);
        const x = ((floor(u * 120) / 120) * 3 - 1.5) * r;
        for (const [offset, w] of [
          [0, 8],
          [13, 3],
        ]) {
          const a = x + offset * s;
          poly(
            [a - r * 0.55, r, a + r * 0.55, -r, a + r * 0.55 + w * s, -r, a - r * 0.55 + w * s, r],
            W,
            null,
          );
        }
        ctx.restore();
        ctx.scale(s, s);
        ctx.beginPath();
        ctx.moveTo(0, -32);
        ctx.lineTo(30, -21);
        ctx.lineTo(25, 11);
        ctx.lineTo(0, 35);
        ctx.lineTo(-25, 11);
        ctx.lineTo(-30, -21);
        ctx.closePath();
        glass(p.light);
        poly([-24, -17, 0, -26, 24, -17, 21, 8, 0, 28, -21, 8], null, W, 2 / s);
      }
      // The area outline stays at exactly the selected radius. Each bank drifts
      // continuously while its cut paper silhouette changes on twos.
      function cloud(r: any, p: any, s: any, u: any) {
        const beat = floor(u * 120) / 120;
        ring(r - 1, K, 2);
        const banks = [
          [0, 0, 0.84],
          [0.02, -0.56, 0.39],
          [-0.48, -0.35, 0.37],
          [0.52, -0.29, 0.38],
          [-0.57, 0.12, 0.38],
          [0.53, 0.19, 0.41],
          [0, 0.32, 0.55],
          [-0.27, -0.12, 0.46],
          [0.25, -0.04, 0.49],
          [-0.28, 0.48, 0.4],
          [0.27, 0.55, 0.32],
        ];
        banks.forEach(([x, y, b], i) => {
          const a = i * 2.3 + tau * u;
          at(r * (x + 0.04 * sin(a)), r * (y + 0.045 * cos(a)), 0.09 * sin(a), () => {
            const hull = [],
              size = b * r;
            for (let j = 0; j < 18; j++) {
              const angle = (j * tau) / 18,
                k = size * (0.91 + 0.07 * sin(j * 3 + i + beat * tau) + 0.05 * cos(j + beat * tau * 2));
              hull.push(cos(angle) * k, sin(angle) * k);
            }
            poly(hull, p.dark, K, 2, true);
            const lip = hull
              .slice(16)
              .concat(
                hull.slice(0, 4),
                size * 0.49,
                size * 0.34,
                size * 0.1,
                size * 0.18,
                -size * 0.33,
                size * 0.41,
              );
            poly(lip, i % 4 === 1 ? p.light : p.main, null, 0, i % 4 === 1);
            poly(hull, null);
            const d = size * 0.75;
            poly(
              [-d, 0.02 * d, -d * 0.9, -d * 0.53, -d * 0.29, -d, -d * 0.04, -d, -d * 0.56, -d * 0.56],
              p.light,
              null,
            );
          });
        });
        // A poison stamp cut into the centre.
        at(0, -r * 0.05 + sin(tau * u) * 4, 0, () => {
          const k = Math.min(r / 95, s);
          ctx.scale(k, k);
          poly(
            [-28, -13, -16, -26, 14, -26, 28, -13, 25, 6, 13, 12, 13, 24, -13, 24, -13, 12, -25, 6],
            W,
            K,
            3 / k,
          );
          for (const sign of [1, -1]) {
            ctx.scale(sign, 1);
            poly([4, -4, 20, -11, 17, 2, 7, 4], K, null);
            poly([4, 15, 7, 15, 7, 25, 4, 25], K, null);
          }
        });
        for (let i = 0; i < 11; i++) {
          const v = (u * 2 + hash(i)) % 1,
            b = (5 + hash(i + 3) * 7) * s * (1 - phase(v));
          at(
            (hash(i + 12) - 0.5) * r * 1.76 + 7 * sin(i + tau * u),
            r * (0.55 - v * 1.8),
            i % 2 ? 0.785 : 0,
            () => diamond(0, 0, b, b, i % 3 ? p.light : W),
          );
        }
      }
      // A shared unit for the new printed motifs. Distances in the timeline are cells.
      function motif(x: any, y: any, a: any, k: any, draw: any) {
        at(x, y, a, () => {
          ctx.scale(k, k);
          draw();
        });
      }
      // A fan of diverging strips. A full half-turn with a continuous edge forms a sweep.
      function Cone({ u, t, p, s, o, radius }: DrawArgs) {
        if (o.edge) {
          const r = radius * ease(Math.min(1, u * 3));
          const front = Math.min(1, u * 2.1),
            back = Math.max(0, (u - 0.56) / 0.44);
          for (let j = 0; j < 3; j++) {
            const outer = [],
              inner = [];
            for (let i = 0; i <= 36; i++) {
              const q = i / 36,
                a = o.angle + ((front - back) * q + back - 0.5) * o.arc * (1 - j * 0.09) + j * 0.12;
              const d = r * (1 - j * 0.18),
                w = (j ? 5 : 31) * s * sin(q * Math.PI) * (1 - phase(u) * 0.55);
              outer.push(cos(a) * d, sin(a) * d);
              inner.unshift(cos(a) * (d - w), sin(a) * (d - w));
            }
            ctx.lineJoin = "bevel";
            poly(outer.concat(inner), p.main, W, 6);
            poly(outer.concat(inner), j ? W : p.main, K, 2, !j);
          }
          return;
        }
        const r = radius * ease(Math.min(1, u * 2.6)),
          beat = floor(t * 0.03);
        const decay = 1 - phase(Math.max(0, (u - 0.5) * 2));
        for (let i = 0; i < o.n; i++)
          at(0, 0, (i / (o.n - 1) - 0.5) * o.arc, () => {
            const d = r * (0.73 + 0.27 * hash(i + 8)),
              h = d * 0.085 * decay;
            const back = d * Math.max(0.06, (u - 0.52) * 1.8);
            poly(
              [back, 0, d * 0.62, -h, d * 0.5, -h * 1.7, d, -h * 0.28, d * 0.86, h, d * 0.54, h * 0.3],
              i % 2 ? p.main : p.dark,
              K,
              2,
              i % 2,
            );
            poly([back, 0, d * 0.7, -h * 0.4, d * 0.94, 0, d * 0.57, h * 0.26], W, null);
            motif(d * 0.64, 0, Math.PI + sin(i + beat) * 0.09, (d / 260) * decay * Math.sqrt(s), () =>
              flame(p, beat + i),
            );
            diamond(d * 1.18, h, 6 * s * decay, 4 * s * decay, p.light);
          });
      }
      // Vertical travel and stagger are independent of the falling or rising payload.
      function Column({ t, p, s, o, u }: DrawArgs) {
        const { n = 1, delay = 0, spacing = 0 } = o;
        const k = grid * s;
        for (let i = 0; i < n; i++) {
          const v = (u - i * delay) / (1 - (n - 1) * delay);
          if (v < 0 || v >= 1) continue;
          const tx = (i - (n - 1) / 2) * spacing * k,
            ty = n === 1 ? 0 : (i % 2 ? 1 : -1) * k * 0.61;
          const travel = o.rise ? ease(Math.min(1, v * 2)) : Math.min(1, (v / 0.38) ** 3);
          const y = (o.rise ? -travel : travel - 1) * o.height * k;
          const fade = 1 - phase(Math.max(0, (v - 0.62) / 0.38));
          at(tx, ty, 0, () => {
            if (o.path)
              motif(0, y, 0, k, () => {
                ctx.scale(fade, o.rise ? travel : 1);
                poly(o.path, p.main, K, 3 / k, true);
                poly(o.inlay, W, K, 2 / k);
                if (o.stripes)
                  for (const x of [-0.41, 0.29]) poly([x, 0, x, -9, x + 0.1, -9, x + 0.1, 0], p.light, null);
                if (!o.rise) poly([0, 0, -0.08, -3.8, 0, -4.8, 0.08, -3.8], p.light, null);
              });
            if (o.bolt) {
              const altitude = Math.max(api.height, o.height * k);
              at(0, -altitude, Math.PI / 2, () => Beam({ u: v, p, s: s * o.bolt, t, length: altitude }));
            }
            if (o.flames) {
              const w = k * fade;
              poly([-w * 0.75, 0, -w, y * 0.65, -w * 0.25, y, w * 0.66, y, w, 0], p.main, K, 3, true);
              poly([-w * 0.45, 0, -w * 0.26, y * 0.82, 0, y * 0.6, w * 0.32, y * 0.96, w * 0.48, 0], p.light);
              poly([-w * 0.2, 0, 0, y * 0.71, w * 0.19, 0], W, null);
              for (let j = -2; j <= 2; j++)
                motif(j * w * 0.32, y + Math.abs(j) * w * 0.37, Math.PI / 2 + j * 0.44, w / 62, () =>
                  flame(p, floor(t * 0.03) + j + 2),
                );
            }
            if (o.ice) {
              if (v < 0.38) diamond(0, 0, 16 * s, 5 * s, p.light);
              if (v < 0.69) motif(0, y, 0.5 * Math.PI, s, () => crystal(p, 128, 17));
              if (v >= 0.38) {
                const q = (v - 0.38) / 0.62;
                for (let j = 0; j < 6; j++) {
                  const a = j * 2.4,
                    d = 70 * s * q;
                  motif(d * cos(a), d * (sin(a) - 1 + q), a + q * 3, s * fade, () => crystal(p, 30, 7));
                }
              }
            }
          });
        }
      }
      // Radial cuts double as scorch marks, fractures and short impact rays.
      function GroundPatch({ u, p, s, o, radius, t }: DrawArgs) {
        const beat = floor(t * 0.03);
        if (o.tear) {
          const tick = floor(u * 90) / 90;
          at(0, 0, -0.37, () => {
            const hull = [],
              gap = [];
            for (const sign of [1, -1])
              for (let i = -9; i <= 9; i++) {
                const x = (sign * i) / 9,
                  y = (1 - Math.abs(x)) * (0.11 + 0.19 * hash(i + 9 * sign) + 0.05 * sin(tick * tau + i));
                hull.push(x * radius, sign * y * radius);
                gap.push(x * radius, sign * y * radius * 0.45);
                if (i % 3 === 0) {
                  const v = (u + hash(i * sign + 3)) % 1;
                  diamond(
                    x * radius + sin(v * tau) * 12 * s,
                    sign * (y * radius + v * 55 * s),
                    s * 5,
                    s * 13 * (1 - phase(v)),
                    K,
                    W,
                  );
                }
              }
            poly(hull, K, K, 9);
            poly(hull, K, W, 4);
            poly(gap, p.light, null, 0, true);
            poly(
              gap.map((v, i) => (i % 2 ? v * 0.62 : v)),
              p.main,
              null,
            );
          });
          return;
        }
        if (o.rays) {
          const d = (o.reach ? grid * s * o.reach : radius) * ease(Math.min(1, u * 5)),
            w = (1 - phase(u)) * s * (o.weight ?? 1);
          for (let i = 0; i < o.rays; i++)
            at(0, 0, (i * tau) / o.rays, () => {
              const r = d * (0.51 + 0.49 * hash(i));
              poly([0, 0, r * 0.43, -12 * w, r * 0.58, -4 * w, r, -9 * w, r * 0.56, 7 * w, r * 0.4, 0], K);
              poly([0, 0, r * 0.43, -7 * w, r * 0.56, 2 * w, r * 0.4, -2 * w], p.main, null);
            });
          return;
        }
        const outline = [];
        for (let i = 0; i < 32; i++) {
          const a = (i * tau) / 32,
            d = radius * (0.67 + hash(i) * 0.26 + 0.07 * sin(i + (tau * beat) / 78));
          outline.push(cos(a) * d, sin(a) * d * 0.65);
        }
        poly(outline, p.dark, K, 3, true);
        const k = radius / (grid * 3);
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4,
            d = Math.sqrt((i + 0.4) / 14) * radius * 0.74;
          const x = cos(a) * d,
            y = sin(a) * d * 0.65;
          const v = (u * 2 + hash(i)) % 1;
          motif(
            x,
            y,
            Math.PI / 2 + sin(i + beat * 0.2) * 0.14,
            (0.2 + hash(i + 5) * 0.52 + 0.055 * sin((beat * tau) / 78 + i)) * k * s,
            () => flame(p, beat + i),
          );
          diamond(x + 10 * sin(tau * v), y - v * radius * 0.89, 5 * k * s, 9 * k * s, p.light);
        }
      }
      // Assemble opposing rows or a faceted surface with timed cracks.
      function Assemble({ u, p, s, o, age, radius }: DrawArgs) {
        if (o.rows) {
          const k = 1 - phase(Math.max(0, (u - 0.54) / 0.46));
          for (const side of [-1, 1])
            motif(0, 0, side === 1 ? 0 : Math.PI, s * k, () => {
              const y = -17 - 22 * (1 - Math.min(1, u / 0.27) ** 3);
              poly(
                [-32, y - 2, -21, y - 10, 21, y - 10, 32, y - 2, 24, y + 6, -24, y + 6],
                p.main,
                K,
                2,
                true,
              );
              for (let i = 0; i < o.n; i++) {
                const x = (i - o.n / 2) * 10;
                poly(
                  [x - 4, y, x + 6, y, x + (i < 3 ? 5 : -3), y + (i === 0 || i === 5 ? 27 : 20)],
                  W,
                  K,
                  1.5,
                );
              }
            });
          return;
        }
        // Facet coordinates use a common local plane for ice sheets and shells.
        const scale = o.ground ? radius / 100 : s;
        ctx.scale(scale, scale);
        if (o.glass) ctx.globalAlpha = GLASS_ALPHA;
        poly(o.hull, p.light, null);
        ctx.globalAlpha = 1;
        for (const [tone, points] of o.faces) poly(points, tone === "paper" ? W : p[tone], null);
        poly(o.hull, null, K, 2 / scale);
        for (const [delay, points] of o.cracks) {
          if (age < delay) continue;
          ctx.beginPath();
          for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
          paint(null, p.dark, 1.6 / scale);
        }
      }
      // A badge can mount a repeated stroke at any angle around a tracked anchor.
      function Badge({ t, p, s, o }: DrawArgs) {
        const step = floor(t / 110);
        for (let j = 0; j < o.n; j++) {
          const a = tau * (j / o.n + hash(step + j) * 0.24);
          at(0, 0, a, () =>
            at(46 * s, -32 * s, Math.PI / 2, () => Beam({ u: 0, t, p, s: s * 0.56, length: 68 * s })),
          );
        }
      }
      // A moving, tapered stack of path silhouettes, sampled in effect time.
      function Afterimage({ length, u, s, p, o }: DrawArgs) {
        const progress = Math.min(1, u / 0.68);
        for (let i = 3; i >= 0; i--) {
          const q = progress - i * 0.23;
          if (q < 0) continue;
          const k =
            grid *
            s *
            o.width *
            (1 - i * (o.negative ? 0.14 : 0.19)) *
            (1 - phase(Math.max(0, (u - 0.68) / 0.32)));
          motif(length * q, 0, 0, k, () => {
            if (o.negative) {
              poly(o.path, K, K, 8 / k);
              poly(o.path, K, W, 4 / k);
              poly([-1, 0, -2.7, -0.23, -2.2, 0.1, -3.4, 0.35], p.light, null);
            } else {
              poly(o.path, i ? [p.main, p.light, W, W][i] : p.main, W, 5 / k);
              poly(o.path, i ? null : p.main, K, (3 - i * 0.55) / k);
              poly([-2, 0, -0.4, -0.54, 0.3, 0, -0.4, 0.54], i ? p.main : W, K, 1 / k);
              poly([-3.2, 0.64, -1.1, 0.55, -1.1, 0.73], K, null);
            }
          });
        }
      }
      // A two-cut printing block. Glyph paths are cached once, independently of color.
      const stamps = Object.fromEntries(
        Object.entries(shapes).map(([id, paths]) => [id, paths.map((path) => new Path2D(path))]),
      );
      stamps.frostStar[0].addPath(snowArms);
      function stamp(key: any, p: any, x: any, y: any, a: any, k: any, ink: any = "main", dots: any = false, glass: any = false) {
        if (k <= 0) return;
        motif(x, y, a, k, () => {
          const [outer, cut] = stamps[key];
          ctx.lineWidth = (key === "frostStar" ? 1.18 : 2) / k;
          ctx.lineJoin = "bevel";
          ctx.strokeStyle = ink === "ink" ? W : K;
          if (ink !== "outline") {
            ctx.fillStyle = ink === "ink" ? K : ink === "paper" ? W : p[ink];
            if (glass) ctx.globalAlpha = GLASS_ALPHA;
            ctx.fill(outer, "evenodd");
            if (glass) ctx.globalAlpha = 1;
            if (dots) {
              ctx.fillStyle = screenInk;
              ctx.fill(outer, "evenodd");
            }
          }
          ctx.stroke(outer);
          if (cut) {
            ctx.fillStyle = ink === "paper" ? p.main : W;
            ctx.fill(cut);
          }
        });
      }
      // Glyph instances can rotate, rise, rain, assemble or scatter about an anchor.
      function Field({ u, t, p, s, o, radius, length }: DrawArgs) {
        const {
          n = 1,
          shape = "gem",
          size = 1,
          turn = 0,
          spin = 0,
          angle = 0,
          tilt = 0,
          aspect = 1,
          arc = tau,
          x = 0,
          y = 0,
          drift = 0,
          spread = 0,
        } = o;
        const r = o.r === undefined ? radius : o.r * s + (o.snap || 0) * s * (1 - ease(Math.min(u * 5, 1)));
        const beat = floor(t * 0.03) / 30;
        for (let i = 0; i < n; i++) {
          const q = (u + (o.stagger ? i / n : 0)) % 1;
          const a = angle + turn * tau * u + (i * arc) / n;
          const d = r * (1 + spread * (hash(i) - 0.5)) * (o.in ? 1 - q : o.out ? ease(q) : 1);
          let px = cos(a) * d,
            py = sin(a) * d * aspect;
          if (o.scatter) {
            px = (hash(i) * 2 - 1) * r;
            py = (hash(i + 12) * 2 - 1) * r * aspect;
          }
          if (o.snowfall) {
            const seed = i + o.snowfall * 19;
            const fall = (u + (i + 0.42 * hash(seed)) / n + o.snowfall * 0.17) % 1;
            px =
              r *
              ((((i * 0.618 + o.snowfall * 0.29) % 1) - 0.5) * 1.68 +
                0.12 * sin((tau * floor(u * 120)) / 60 + seed));
            py = r * (fall * 1.86 - 0.93);
          }
          if (o.bob) py += s * o.bob * sin(tau * u);
          if (o.slide) px += q * s * o.slide;
          if (o.fall) {
            px = (hash(i + (o.seed || 0)) * 2 - 1) * r;
            py = (hash(i + 11) - 0.5) * r * 0.77 - o.fall * s * (1 - Math.min(1, q * 1.55) ** 3);
            px += py * 0.38;
          }
          if (o.gust) px = (((u + hash(i)) % 1) * 2 - 1) * r;
          if (o.column) {
            px = length;
            py = (i - (n - 1) / 2) * o.column * s;
          }
          if (o.row) {
            px = (i - (n - 1) / 2) * o.row * s;
            py = 0;
          }
          let k =
            s *
            size *
            (o.fade ? 1 - phase(q) : 1) *
            (o.grow ? ease(q) : 1) *
            (o.varied ? 0.55 + 0.65 * hash(i + 5) : 1);
          if (o.pulse) k *= 1 + o.pulse * sin(tau * q);
          if (o.jitter) px += s * o.jitter * sin(floor(beat * 16) + i);
          stamp(
            shape,
            p,
            px + x * s,
            (y + drift * q) * s + py,
            tilt + spin * tau * q + (o.face ? a : 0) + (o.shake ? 0.08 * sin(beat * 39) : 0),
            k,
            o.sequence ? (i <= floor(u * n * 1.4) ? "main" : "paper") : o.ink,
            o.dots,
            o.glass,
          );
        }
      }
      // Interrupted circles, sectors and spiral ribbons share the same sampled spine.
      function Ribbon({ u, p, s, o, radius }: DrawArgs) {
        const { n = 1, turn = 0, angle = 0, width = 8, arc = tau, twist = 0, aspect = 1 } = o;
        const q = o.in ? 1 - u : u;
        const r = (o.r === undefined ? radius : o.r * s) * (o.expand ? ease(q) : 1);
        at((o.jitter || 0) * s * sin(floor(u * 32)), (o.y || 0) * s, 0, () => {
          if (o.screen) {
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, tau);
            paint(screenInk, null, 0);
          }
          for (let j = 0; j < n; j++) {
            const a0 = angle + turn * tau * u + (j * tau) / n;
            const outer = [],
              inner = [];
            for (let i = 0; i <= 52; i++) {
              const v = i / 52,
                a = a0 + v * arc * (1 - (o.fracture || 0) * sin(u * Math.PI)),
                d = r * (1 - twist * v);
              const w = width * s * (o.fade ? 1 - phase(u) : 1) * (o.taper ? sin(v * Math.PI) : 1);
              outer.push(cos(a) * d, sin(a) * d * aspect);
              inner.unshift(cos(a) * (d - w), sin(a) * (d - w) * aspect);
            }
            ctx.lineJoin = "bevel";
            poly(outer.concat(inner), o.black ? K : o.paper ? W : p.main, o.black ? W : K, 2, o.dots);
          }
        });
      }
      function Parabola({ u, p, s, o, length }: DrawArgs) {
        const { n = 1, lift = 0, fan = 0, size = 1, spin = 0 } = o;
        for (let i = 0; i < n; i++) {
          const h = (lift + fan * (i - (n - 1) / 2)) * s;
          for (let j = o.tail || 0; j >= 0; j--) {
            const v = u - j * 0.08;
            if (v < 0) continue;
            const x = length * v,
              y = -4 * h * v * (1 - v) + (o.split || 0) * (i - (n - 1) / 2) * v * s;
            stamp(
              j ? o.trail || "gem" : o.shape,
              p,
              x,
              y,
              Math.atan2(4 * h * (2 * v - 1) + (o.split || 0) * (i - (n - 1) / 2) * s, length) +
                spin * v * tau,
              s * size * (j ? 0.52 / (1 + j * 0.28) : 1),
              j ? "light" : o.ink,
            );
          }
        }
      }
      // Tile a motif along an arbitrary segment, with cyclic flow for currents.
      function Link({ u, p, s, o, length, life, age }: DrawArgs) {
        const n = Math.max(1, Math.ceil(length / (o.step * s)));
        for (let i = 0; i < n; i++) {
          const v = (i + 0.5 + (o.flow || 0) * (u - 0.5)) / n;
          const h = (o.wave || 0) * s * sin(v * tau * 2 + u * tau);
          stamp(
            o.shape,
            p,
            v * length,
            h + (o.rise ? 24 * s * (1 - life) : 0),
            o.break && life < 1 && age > 160 ? (1 - life) * i : (o.tilt || 0) + (o.spin || 0) * u * tau,
            s * o.size,
            i % 2 ? o.alt || o.ink : o.ink,
            o.dots,
          );
        }
      }
      function Band({ u, p, s, o, length }: DrawArgs) {
        const w = s * o.width * (1 + (o.pulse || 0) * sin(u * tau * 4)) * (o.fade ? 1 - phase(u) : 1),
          x = length * (o.travel ? ease(u) : 1);
        const y = (o.y || 0) * s;
        poly([0, y - w, x, y - w, x, y + w, 0, y + w], p.main, K, 2, o.dots);
        poly([0, y - w * 0.48, x, y - w * 0.23, x, y + w * 0.23, 0, y + w * 0.48], W, null);
      }
      // Short dashes on four sides or a full path mark visibility and range.
      function Dashes({ s, length, u, p, o }: DrawArgs) {
        ctx.lineWidth = o.width * s;
        ctx.strokeStyle = p.main;
        ctx.setLineDash([9 * s, 7 * s]);
        ctx.lineDashOffset = -u * 16 * s;
        if (o.frame) {
          const w = o.frame * s;
          ctx.fillStyle = W;
          ctx.fillRect(-w, -w, 2 * w, 2 * w);
          ctx.strokeRect(-w, -w, 2 * w, 2 * w);
        } else {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(length, 0);
          ctx.stroke();
        }
      }
      // An irregular set of sites, optionally connected in brief discharges.
      function Lattice({ p, s, o, radius, t }: DrawArgs) {
        const sites = o.sites.map(([x, y]: [number, number]) => [x * radius, y * radius]);
        const pulse = floor(t / 160),
          on = t % 160 < 31;
        const lit = new Set();
        if (o.links && on) {
          for (let j = 0; j < o.links; j++) {
            const a = (floor(hash(pulse * 3) * sites.length) + j * 5) % sites.length;
            const b = (a + 1) % sites.length;
            lit.add(a);
            lit.add(b);
            const [x, y] = sites[a],
              dx = sites[b][0] - x,
              dy = sites[b][1] - y;
            at(x, y, Math.atan2(dy, dx), () => {
              const d = Math.hypot(dx, dy),
                h = 8 * s;
              const arc = [
                0,
                0,
                d * 0.47,
                -h,
                d * 0.41,
                h * 0.52,
                d,
                0,
                d * 0.31,
                1.32 * h,
                d * 0.39,
                -h * 0.31,
              ];
              ctx.lineJoin = "bevel";
              poly(arc, p.main, K, 3);
              poly(arc, W, p.main, 1);
            });
          }
        }
        sites.forEach(([x, y]: [number, number], i: number) => {
          const hot = lit.has(i) || (o.links && hash(pulse + i * 13) > 0.79);
          if (o.links) at(x, y, 0, () => ring(12 * s, p.light, 2));
          stamp(
            o.shapes[i % o.shapes.length],
            p,
            x,
            y,
            0,
            o.size * s * (hot ? 1.27 : 1),
            hot ? "paper" : "main",
          );
        });
      }
      function Flames({ o, u, t, p, s }: DrawArgs) {
        const y = -(o.fall || 0) * s * (1 - Math.min(1, u * 1.55) ** 3);
        for (let i = 0; i < o.n; i++) {
          const x = i - (o.n - 1) / 2;
          motif(
            y * 0.38 + x * 24 * s,
            y + (o.fall ? -25 : 29) * s,
            Math.PI / 2 - (o.fall ? 0.36 : 0) + x * 0.21,
            (o.fall ? 1.15 : 0.35) * s,
            () => flame(p, floor(t * 0.03) + i),
          );
        }
      }
      function Weather({ u, t, p, s, o, radius }: DrawArgs) {
        const i = floor(u * o.n),
          q = u * o.n - i,
          x = (hash(i) - 0.5) * radius * 1.7,
          y = (hash(i + 17) - 0.5) * radius;
        const top = (o.source ?? -145) * s;
        if (q < 0.45) at(x, y, 0, () => ring(24 * s, p.main, 4 * s));
        else
          at(0, top, Math.atan2(y - top, x), () =>
            Beam({ p, t, s: s * 0.7, u: q - 0.45, length: Math.hypot(x, y - top) }),
          );
      }
      function Numeral({ u, p, s, o }: DrawArgs) {
        const y = -s * (34 + phase(u) * 81);
        ctx.font = "900 " + Math.round(s * 47) + "px Arial";
        ctx.lineJoin = "bevel";
        ctx.textAlign = "center";
        ctx.lineWidth = 6 * s;
        ctx.strokeStyle = W;
        ctx.strokeText(o.text, 0, y);
        ctx.fillStyle = p.main;
        ctx.fillText(o.text, 0, y);
      }
      return api;
    }
