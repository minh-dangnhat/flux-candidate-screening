/**
 * Tests for the effects system.
 *
 * Starter tests are provided below. You should add more -- edge cases,
 * boundary conditions, and verification that expired effect data is
 * communicated correctly to the caller.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  type ActorID,
  type CommandID,
  EffectType,
  EventType,
  createTransformerContext,
  type TransformerContext,
  type SmiTimestamp,
  Actor,
  Place,
} from '../scaffold';

// Import your implementations:
import {
  createEffects,
  resetEffects,
  applyEffect,
  applyPermanentEffect,
  clearEffect,
  isEffectActive,
  getEffectMagnitude,
  tickEffects,
  type StatusEffects,
} from './effects';
import { EffectDidStart, EffectDidEnd } from './events';
import { renderEffectStart, renderEffectEnd } from '../narrative';

const ACTOR_ID: ActorID = 1;
const TRACE: CommandID = [1, 0, 0, 0];

// context.timestamp defaults to [1_740_000_060, 500]
const NOW_SEC = 1_740_000_060;
const NOW_MS = 500;

describe('effects data structure', () => {
  let effects: StatusEffects;

  beforeEach(() => {
    effects = createEffects();
  });

  describe('createEffects', () => {
    it('should return a container where all effect types are inactive', () => {
      // For every EffectType, isEffectActive should return false.
      const effects = createEffects();
      expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
      expect(isEffectActive(effects, EffectType.STUNNED)).toBe(false);
      expect(isEffectActive(effects, EffectType.WEAKENED)).toBe(false);
      expect(isEffectActive(effects, EffectType.BLESSED)).toBe(false);
    });

    it('should return a new container on each call (no shared state)', () => {
      // Two calls should return distinct references.
      const effects1 = createEffects();
      const effects2 = createEffects();
      expect(effects1).not.toBe(effects2);
    });
  });

  describe('applyEffect', () => {
    it('should make the effect active with the given magnitude', () => {
      // Apply an effect, then verify:
      const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
      applyEffect(effects, EffectType.POISONED, 5, expiry);

      expect(isEffectActive(effects, EffectType.POISONED)).toBe(true);
      expect(getEffectMagnitude(effects, EffectType.POISONED)).toBe(5);
    });

    it('should not disturb other effect types', () => {
      // Apply to one EffectType, verify all others remain inactive.
      const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
      applyEffect(effects, EffectType.POISONED, 5, expiry);

      expect(isEffectActive(effects, EffectType.STUNNED)).toBe(false);
      expect(isEffectActive(effects, EffectType.WEAKENED)).toBe(false);
      expect(isEffectActive(effects, EffectType.BLESSED)).toBe(false);
    });

    it('should overwrite a previously applied effect', () => {
      // Apply, then apply again with different values.
      const expiry1: SmiTimestamp = [NOW_SEC + 30, 0];
      const expiry2: SmiTimestamp = [NOW_SEC + 60, 0];

      applyEffect(effects, EffectType.POISONED, 5, expiry1);
      applyEffect(effects, EffectType.POISONED, 10, expiry2);

      expect(getEffectMagnitude(effects, EffectType.POISONED)).toBe(10);
    });
  });

  describe('applyPermanentEffect', () => {
    it('should make the effect active with no expiry', () => {
      // A permanent effect should remain active across ticks.
      applyPermanentEffect(effects, EffectType.BLESSED, 3);

      expect(isEffectActive(effects, EffectType.BLESSED)).toBe(true);
      expect(getEffectMagnitude(effects, EffectType.BLESSED)).toBe(3);

      // Should not expire after tick
      const now: SmiTimestamp = [NOW_SEC + 100, 0];
      const expired = tickEffects(effects, now);

      expect(isEffectActive(effects, EffectType.BLESSED)).toBe(true);
      expect(expired).toHaveLength(0);
    });
  });

  describe('clearEffect', () => {
    it('should make the effect inactive', () => {
      // Apply, then clear. isEffectActive -> false.
      const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
      applyEffect(effects, EffectType.POISONED, 5, expiry);

      clearEffect(effects, EffectType.POISONED);

      expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    });

    it('should be idempotent on an already-inactive effect', () => {
      // Clearing an inactive effect should not fail or corrupt state.
      clearEffect(effects, EffectType.POISONED);
      clearEffect(effects, EffectType.POISONED);

      expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    });

    it('should not disturb other effect types', () => {
      // Apply two different effects. Clear one. The other remains.
      const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
      applyEffect(effects, EffectType.POISONED, 5, expiry);
      applyEffect(effects, EffectType.STUNNED, 3, expiry);

      clearEffect(effects, EffectType.POISONED);

      expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
      expect(isEffectActive(effects, EffectType.STUNNED)).toBe(true);
    });
  });

  describe('resetEffects', () => {
    it('should make all effects inactive', () => {
      // Apply several effects, then reset. All inactive.
      const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
      applyEffect(effects, EffectType.POISONED, 5, expiry);
      applyEffect(effects, EffectType.STUNNED, 3, expiry);
      applyPermanentEffect(effects, EffectType.BLESSED, 2);

      resetEffects(effects);

      expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
      expect(isEffectActive(effects, EffectType.STUNNED)).toBe(false);
      expect(isEffectActive(effects, EffectType.BLESSED)).toBe(false);
    });
  });
});

describe('tickEffects', () => {
  let effects: StatusEffects;

  beforeEach(() => {
    effects = createEffects();
  });

  it('should not touch inactive effects', () => {
    // Empty effects container. Tick. Nothing expired.
    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(expired).toHaveLength(0);
  });

  it('should not expire permanent effects', () => {
    // Apply a permanent effect. Tick. Effect still active.
    applyPermanentEffect(effects, EffectType.BLESSED, 3);

    const now: SmiTimestamp = [NOW_SEC + 100, 0];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.BLESSED)).toBe(true);
    expect(expired).toHaveLength(0);
  });

  it('should not expire a timed effect whose expiry is in the future', () => {
    // Apply with expiry 30 seconds from now. Tick. Still active.
    const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(effects, EffectType.POISONED, 5, expiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(true);
    expect(expired).toHaveLength(0);
  });

  it('should expire a timed effect whose expiry is in the past', () => {
    // Apply with expiry 10 seconds ago. Tick.
    // Effect inactive. Caller informed of the expiry.
    const expiry: SmiTimestamp = [NOW_SEC - 10, 0];
    applyEffect(effects, EffectType.POISONED, 5, expiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    expect(expired).toHaveLength(1);
    expect(expired[0]).toEqual({
      effectType: EffectType.POISONED,
      magnitude: 5,
    });
  });

  it('should expire at the exact boundary (now === expiry)', () => {
    // Apply with expiry exactly equal to now.
    // The effect should expire (>= comparison).
    const expiry: SmiTimestamp = [NOW_SEC, NOW_MS];
    applyEffect(effects, EffectType.POISONED, 5, expiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    expect(expired).toHaveLength(1);
    expect(expired[0]).toEqual({
      effectType: EffectType.POISONED,
      magnitude: 5,
    });
  });

  it('should handle sub-second precision', () => {
    // Same epoch second as now, but expiry ms is 1ms ahead.
    // The effect should NOT expire.
    const expiry: SmiTimestamp = [NOW_SEC, NOW_MS + 1];
    applyEffect(effects, EffectType.POISONED, 5, expiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(true);
    expect(expired).toHaveLength(0);
  });

  it('should expire multiple effects in a single tick', () => {
    // Apply two timed effects, both expired. Tick.
    // Both cleared. Caller informed of both expiries.
    const expiry1: SmiTimestamp = [NOW_SEC - 10, 0];
    const expiry2: SmiTimestamp = [NOW_SEC - 5, 0];

    applyEffect(effects, EffectType.POISONED, 5, expiry1);
    applyEffect(effects, EffectType.STUNNED, 3, expiry2);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    expect(isEffectActive(effects, EffectType.STUNNED)).toBe(false);
    expect(expired).toHaveLength(2);

    const poisonExpired = expired.find(e => e.effectType === EffectType.POISONED);
    const stunExpired = expired.find(e => e.effectType === EffectType.STUNNED);

    expect(poisonExpired).toEqual({
      effectType: EffectType.POISONED,
      magnitude: 5,
    });
    expect(stunExpired).toEqual({
      effectType: EffectType.STUNNED,
      magnitude: 3,
    });
  });
});

describe('narrative integration', () => {
  let context: TransformerContext;
  let actor: Actor;
  let place: Place;

  beforeEach(() => {
    context = createTransformerContext();
    actor = new Actor().init(ACTOR_ID, 'Kael', 10);
    place = new Place().init(10);

    context.world.actors.set(ACTOR_ID, actor);
    context.world.places.set(10, place);
  });

  it('should render effect start: "{name} is afflicted with {label} (intensity {n})."', () => {
    // Apply an effect to an actor.
    const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(actor.effects, EffectType.POISONED, 5, expiry);

    // Declare the event
    context.declareEvent(
      EffectDidStart,
      TRACE,
      actor.id,
      place.id,
      EffectType.POISONED,
      5,
    );

    // Retrieve the declared EffectDidStart event.
    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_START);
    expect(events).toHaveLength(1);

    // Feed actor name and event to renderEffectStart.
    const narrative = renderEffectStart(actor.name, events[0] as unknown as EffectDidStart);

    // Assert the output matches the expected narrative string.
    expect(narrative).toBe('Kael is afflicted with Poison (intensity 5).');
  });

  it('should render effect end: "{label} on {name} has ended."', () => {
    // Apply an effect first
    const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(actor.effects, EffectType.POISONED, 5, expiry);

    // Clear the effect.
    clearEffect(actor.effects, EffectType.POISONED);

    // Declare the event
    context.declareEvent(
      EffectDidEnd,
      TRACE,
      actor.id,
      place.id,
      EffectType.POISONED,
    );

    // Retrieve the declared EffectDidEnd event.
    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_END);
    expect(events).toHaveLength(1);

    // Feed actor name and event to renderEffectEnd.
    const narrative = renderEffectEnd(actor.name, events[0] as unknown as EffectDidEnd);

    // Assert the output matches the expected narrative string.
    expect(narrative).toBe('Poison on Kael has ended.');
  });
});

describe('getEffectMagnitude', () => {
  it('should return 0 for an effect that was never applied', () => {
    const effects = createEffects();
    expect(getEffectMagnitude(effects, EffectType.STUNNED)).toBe(0);
  });

  it('should return the stored magnitude even when the effect is inactive', () => {
    // The slot retains its value after clear; callers guard with isEffectActive.
    const effects = createEffects();
    const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(effects, EffectType.POISONED, 7, expiry);
    clearEffect(effects, EffectType.POISONED);
    expect(getEffectMagnitude(effects, EffectType.POISONED)).toBe(7);
  });
});

describe('overwrite behaviour', () => {
  it('should reactivate a cleared effect when applyEffect is called again', () => {
    const effects = createEffects();
    const expiry1: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(effects, EffectType.POISONED, 5, expiry1);
    clearEffect(effects, EffectType.POISONED);

    const expiry2: SmiTimestamp = [NOW_SEC + 60, 0];
    applyEffect(effects, EffectType.POISONED, 8, expiry2);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(true);
    expect(getEffectMagnitude(effects, EffectType.POISONED)).toBe(8);
  });

  it('should convert a timed effect to permanent when applyPermanentEffect is called', () => {
    const effects = createEffects();
    const expiry: SmiTimestamp = [NOW_SEC + 5, 0];
    applyEffect(effects, EffectType.WEAKENED, 4, expiry);
    applyPermanentEffect(effects, EffectType.WEAKENED, 9);

    expect(getEffectMagnitude(effects, EffectType.WEAKENED)).toBe(9);

    // Tick well past the original expiry — effect must still be active
    const now: SmiTimestamp = [NOW_SEC + 20, 0];
    const expired = tickEffects(effects, now);
    expect(isEffectActive(effects, EffectType.WEAKENED)).toBe(true);
    expect(expired).toHaveLength(0);
  });

  it('should convert a permanent effect to timed when applyEffect is called', () => {
    const effects = createEffects();
    applyPermanentEffect(effects, EffectType.BLESSED, 2);
    const expiry: SmiTimestamp = [NOW_SEC + 5, 0];
    applyEffect(effects, EffectType.BLESSED, 6, expiry);

    expect(getEffectMagnitude(effects, EffectType.BLESSED)).toBe(6);

    const now: SmiTimestamp = [NOW_SEC + 5, 0];
    const expired = tickEffects(effects, now);
    expect(isEffectActive(effects, EffectType.BLESSED)).toBe(false);
    expect(expired).toHaveLength(1);
    expect(expired[0].effectType).toBe(EffectType.BLESSED);
  });
});

describe('tickEffects — additional edge cases', () => {
  it('should skip an inactive effect even if its expiry is in the past', () => {
    // Effect was manually cleared before the tick; should not appear in expired list.
    const effects = createEffects();
    const expiry: SmiTimestamp = [NOW_SEC - 5, 0];
    applyEffect(effects, EffectType.STUNNED, 3, expiry);
    clearEffect(effects, EffectType.STUNNED);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);
    expect(expired).toHaveLength(0);
  });

  it('should only expire the timed effect when active permanent and active timed coexist', () => {
    const effects = createEffects();
    applyPermanentEffect(effects, EffectType.BLESSED, 2);
    const expiry: SmiTimestamp = [NOW_SEC - 1, 0];
    applyEffect(effects, EffectType.POISONED, 5, expiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.BLESSED)).toBe(true);
    expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    expect(expired).toHaveLength(1);
    expect(expired[0].effectType).toBe(EffectType.POISONED);
  });

  it('should not expire a timed effect that sits between two expired ones', () => {
    const effects = createEffects();
    const pastExpiry: SmiTimestamp = [NOW_SEC - 10, 0];
    const futureExpiry: SmiTimestamp = [NOW_SEC + 10, 0];

    applyEffect(effects, EffectType.POISONED, 5, pastExpiry);
    applyEffect(effects, EffectType.STUNNED, 3, futureExpiry);
    applyEffect(effects, EffectType.WEAKENED, 2, pastExpiry);

    const now: SmiTimestamp = [NOW_SEC, NOW_MS];
    const expired = tickEffects(effects, now);

    expect(isEffectActive(effects, EffectType.STUNNED)).toBe(true);
    expect(expired).toHaveLength(2);
  });
});

describe('resetEffects — reuse after reset', () => {
  it('should allow effects to be applied normally after the container is reset', () => {
    const effects = createEffects();
    const expiry: SmiTimestamp = [NOW_SEC + 30, 0];
    applyEffect(effects, EffectType.POISONED, 5, expiry);
    applyPermanentEffect(effects, EffectType.BLESSED, 1);
    resetEffects(effects);

    const newExpiry: SmiTimestamp = [NOW_SEC + 60, 0];
    applyEffect(effects, EffectType.STUNNED, 10, newExpiry);

    expect(isEffectActive(effects, EffectType.POISONED)).toBe(false);
    expect(isEffectActive(effects, EffectType.BLESSED)).toBe(false);
    expect(isEffectActive(effects, EffectType.STUNNED)).toBe(true);
    expect(getEffectMagnitude(effects, EffectType.STUNNED)).toBe(10);
  });
});
