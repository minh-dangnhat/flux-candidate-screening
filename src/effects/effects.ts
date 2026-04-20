/**
 * Status effects system.
 *
 * Design the data representation and implement the functions listed below.
 * The README describes what each function does. You design the signatures.
 *
 * The scaffold (src/scaffold/entity.ts) depends on three exports from this
 * file. Do not rename them or change their arity:
 *
 *   - StatusEffects   (type)
 *   - createEffects() (no arguments, returns StatusEffects)
 *   - resetEffects(effects: StatusEffects): void
 *
 * Everything else -- data layout, field design, parameter lists, return
 * types, helpers -- is yours to design.
 */

import { type EffectType } from './types';
import { type SmiTimestamp } from '../scaffold';

// ---------------------------------------------------------------------------
// Data representation
// ---------------------------------------------------------------------------

/**
 * Single effect instance.
 * Uses a flat structure for memory efficiency and cache locality.
 */
export interface Effect {
  active: boolean;
  magnitude: number;
  /** Expiry as [epochSeconds, ms]. 0 means permanent. */
  expiry: SmiTimestamp;
}

/**
 * Container for all status effects on an actor.
 * Pre-allocates space for all effect types to avoid dynamic allocation.
 */
export type StatusEffects = Map<EffectType, Effect>;

/**
 * Information about an expired effect for event declaration.
 */
export interface ExpiredEffect {
  effectType: EffectType;
  magnitude: number;
}

// ---------------------------------------------------------------------------
// Creation / reset
// ---------------------------------------------------------------------------

/** Create a new, empty effects container. All effects inactive. */
export const createEffects = (): StatusEffects => {
  return new Map<EffectType, Effect>();
};

/** Clear all effects in an existing container. */
export const resetEffects = (effects: StatusEffects): void => {
  effects.clear();
};

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

/** Returns whether the given effect type is currently active. */
export const isEffectActive = (
  effects: StatusEffects,
  effectType: EffectType,
): boolean => {
  const effect = effects.get(effectType);
  return effect?.active ?? false;
};

/** Returns the magnitude of a given effect type. */
export const getEffectMagnitude = (
  effects: StatusEffects,
  effectType: EffectType,
): number => {
  const effect = effects.get(effectType);
  return effect?.magnitude ?? 0;
};

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/** Applies a timed effect with a given magnitude and expiry. */
export const applyEffect = (
  effects: StatusEffects,
  effectType: EffectType,
  magnitude: number,
  expiry: SmiTimestamp,
): void => {
  let effect = effects.get(effectType);
  if (!effect) {
    effect = {
      active: true,
      magnitude,
      expiry: [expiry[0], expiry[1]],
    };
    effects.set(effectType, effect);
  } else {
    effect.active = true;
    effect.magnitude = magnitude;
    effect.expiry[0] = expiry[0];
    effect.expiry[1] = expiry[1];
  }
};

/** Applies a permanent effect (one that never expires). */
export const applyPermanentEffect = (
  effects: StatusEffects,
  effectType: EffectType,
  magnitude: number,
): void => {
  let effect = effects.get(effectType);
  if (!effect) {
    effect = {
      active: true,
      magnitude,
      expiry: [0, 0], // Permanent effects have expiry of 0
    };
    effects.set(effectType, effect);
  } else {
    effect.active = true;
    effect.magnitude = magnitude;
    effect.expiry[0] = 0;
    effect.expiry[1] = 0;
  }
};

/** Deactivates a single effect by type. */
export const clearEffect = (
  effects: StatusEffects,
  effectType: EffectType,
): void => {
  const effect = effects.get(effectType);
  if (effect) {
    effect.active = false;
  }
};

/**
 * Iterate all effects. Clear any timed effect whose expiry has elapsed.
 * The caller (a reducer) needs to know which effects expired and their
 * values at the time of expiry so it can declare events.
 *
 * - Skips inactive effects.
 * - Skips permanent effects.
 * - now >= expiry means the effect has expired.
 */
export const tickEffects = (
  effects: StatusEffects,
  now: SmiTimestamp,
): ExpiredEffect[] => {
  const expired: ExpiredEffect[] = [];

  for (const [effectType, effect] of effects) {
    // Skip inactive effects
    if (!effect.active) continue;

    // Skip permanent effects (expiry[0] === 0)
    if (effect.expiry[0] === 0) continue;

    // Check if effect has expired
    const nowTotal = now[0] * 1000 + now[1];
    const expiryTotal = effect.expiry[0] * 1000 + effect.expiry[1];

    if (nowTotal >= expiryTotal) {
      // Save info before clearing
      expired.push({
        effectType,
        magnitude: effect.magnitude,
      });

      // Clear the expired effect
      effect.active = false;
    }
  }

  return expired;
};
