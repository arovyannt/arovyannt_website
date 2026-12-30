import { describe, expect, it } from 'vitest';
import {
  createRippleScheduler,
  getRippleTotalLifetime,
  type RippleZone,
} from '../../apps/web/src/components/hero/living-contours-canvas';

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Footer Living Contours max-2 ripple scheduler', () => {
  it('never exceeds 2 simultaneous active ripples and allows natural 0/1 periods over 10 minutes', () => {
    const scheduler = createRippleScheduler(2, seededRng(42));
    const countsSeen = new Set<number>();
    const zonesSeen = new Set<RippleZone>();
    const anglesSeen = new Set<number>();
    let previousIds = new Map<number, { age: number; lifetime: number }>();

    const dt = 0.05; // 20Hz simulation step (matches max clamped rAF dt)
    for (let step = 0; step < 12_000; step++) {
      scheduler.step(dt);
      const active = scheduler.active;

      expect(active.length).toBeLessThanOrEqual(2);
      countsSeen.add(active.length);

      // Simultaneous ripples never share the same spawn zone
      if (active.length === 2) {
        expect(active[0]?.zone).not.toBe(active[1]?.zone);
      }

      const currentIds = new Set(active.map((r) => r.id));
      for (const [id, prev] of previousIds.entries()) {
        if (!currentIds.has(id)) {
          // Removed ONLY after natural completion of all 8 rings (no abrupt termination)
          expect(prev.age + dt).toBeGreaterThanOrEqual(prev.lifetime - 1e-9);
        }
      }

      previousIds = new Map();
      for (const r of active) {
        zonesSeen.add(r.zone);
        anglesSeen.add(Number(r.driftAngle.toFixed(2)));
        expect(r.duration).toBeGreaterThanOrEqual(13);
        expect(r.duration).toBeLessThanOrEqual(17);
        previousIds.set(r.id, { age: r.age, lifetime: getRippleTotalLifetime(r) });
      }
    }

    expect(countsSeen.has(0)).toBe(true);
    expect(countsSeen.has(1)).toBe(true);
    expect(countsSeen.has(2)).toBe(true);
    expect(zonesSeen).toEqual(new Set(['top', 'bottom', 'left', 'right', 'inside']));
    expect(anglesSeen.size).toBeGreaterThan(10);
  });

  it('defers spawning when 2 ripples are already active until one finishes naturally', () => {
    const scheduler = createRippleScheduler(2, seededRng(7));
    const dt = 0.05;
    let firstSawTwoAt = -1;

    for (let i = 0; i < 4000; i++) {
      scheduler.step(dt);
      if (scheduler.active.length === 2) {
        firstSawTwoAt = i * dt;
        const idsAtTwo = scheduler.active.map((r) => r.id);
        // Step 1 second forward while both are active — no 3rd ripple may spawn or replace them
        for (let j = 0; j < 20; j++) {
          scheduler.step(dt);
          expect(scheduler.active.length).toBeLessThanOrEqual(2);
          if (scheduler.active.length === 2) {
            expect(scheduler.active.map((r) => r.id)).toEqual(idsAtTwo);
          }
        }
        break;
      }
    }

    expect(firstSawTwoAt).toBeGreaterThan(0);
  });
});
