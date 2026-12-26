// BeeverForge/beeverforge-panel#286. Where the toasts stand beside the panel's own overlays, at the
// widths a person opens the panel at. The overlays' columns are the ones dialog.module.css,
// palette.module.css and Drop.tsx lay out; e2e/stage/toasts.spec.ts reads the same thing in a browser.
import { describe, expect, it } from "vitest";
import { EDGE, GAP, placeToasts, type Span } from "./toastPlace";

/** The toasts' width at a viewport width, as `.toast` in toast.module.css sets it. */
const toastWidth = (w: number) => Math.min(380, w - 40);
const one = (w: number) => ({ width: toastWidth(w), height: 72 });
const drawer = (w: number, width = 560): Span => ({ left: w - Math.min(width, w), right: w });
const dialog = (w: number, width = 460): Span => {
  const box = Math.min(width, w - 24);
  return { left: (w - box) / 2, right: (w + box) / 2 };
};

/** The columns the toasts take, given where they were placed. */
const columns = (w: number, stackWidth: number, right: number): Span => ({ left: w - right - stackWidth, right: w - right });

describe("where the toasts stand", () => {
  it("keeps the corner with no overlay open", () => {
    expect(placeToasts(1440, one(1440), [])).toEqual({ right: EDGE, room: 0 });
  });

  it("is beside a drawer before its first toast arrives, and asks no room of a phone's drawer until one does", () => {
    expect(placeToasts(1440, { width: 380, height: 0 }, [drawer(1440)])).toEqual({ right: 560 + GAP, room: 0 });
    expect(placeToasts(375, { width: toastWidth(375), height: 0 }, [drawer(375)])).toEqual({ right: EDGE, room: 0 });
  });

  it("stands just left of the card form's drawer in a 1440 by 900 window, where its buttons are not", () => {
    const at = placeToasts(1440, one(1440), [drawer(1440)]);
    expect(at).toEqual({ right: 560 + GAP, room: 0 });
    expect(columns(1440, 380, at.right).right).toBeLessThanOrEqual(880 - GAP);
  });

  it("keeps the corner beside a centred dialog that leaves it clear", () => {
    expect(placeToasts(1440, one(1440), [dialog(1440)])).toEqual({ right: EDGE, room: 0 });
  });

  it("stands left of a dialog opened over a drawer, clear of both", () => {
    const at = placeToasts(1440, one(1440), [drawer(1440), dialog(1440)]);
    expect(at.room).toBe(0);
    expect(columns(1440, 380, at.right).right).toBeLessThanOrEqual(dialog(1440).left - GAP);
  });

  it("asks for a strip at the bottom on a phone, where a drawer is the whole width", () => {
    expect(placeToasts(375, { width: toastWidth(375), height: 72 }, [drawer(375)])).toEqual({ right: EDGE, room: 72 + 2 * EDGE });
  });

  it("asks for a strip as tall as every toast up, rounded up to a whole pixel", () => {
    expect(placeToasts(375, { width: toastWidth(375), height: 3 * 72 + 2 * 8 + 0.4 }, [drawer(375)]).room).toBe(233 + 2 * EDGE);
  });

  // Every width from a 320px phone to a wide screen, with each kind of overlay the panel opens: the
  // toasts either take columns no overlay is in, inside the screen, or the overlays give them room.
  it("never leaves a toast in an open overlay's columns without room below it", () => {
    const failures: string[] = [];
    for (let w = 320; w <= 2560; w += 10) {
      const stack = one(w);
      const sets: Record<string, Span[]> = {
        "the card drawer": [drawer(w)],
        "the pull request drawer": [drawer(w, 720)],
        "a dialog": [dialog(w)],
        "the release dialog": [dialog(w, 480)],
        "a dialog over a drawer": [drawer(w), dialog(w)],
        "the palette": [dialog(w, 620)],
        "a panel dropped at the right": [{ left: w - Math.min(340, w - 24) - 12, right: w - 12 }],
      };
      for (const [name, overlays] of Object.entries(sets)) {
        const at = placeToasts(w, stack, overlays);
        if (at.room > 0) continue;
        const taken = columns(w, stack.width, at.right);
        if (taken.left < EDGE || taken.right > w - EDGE) failures.push(`${name} at ${w}px: the toasts run off the screen`);
        for (const o of overlays) if (taken.left < o.right + GAP && taken.right + GAP > o.left) failures.push(`${name} at ${w}px: a toast is in its columns`);
      }
    }
    expect(failures).toEqual([]);
  });
});
