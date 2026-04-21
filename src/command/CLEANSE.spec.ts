/**
 * Tests for the CLEANSE reducer.
 *
 * Starter tests are provided below. You should add more.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  type ActorID,
  type PlaceID,
  type CommandID,
  EffectType,
  EventType,
  ErrorCode,
  createTransformerContext,
  type TransformerContext,
  Actor,
  Place,
  type SmiTimestamp,
} from '../scaffold';

// Import your implementations:
import { CleanseCommand, reducer } from './CLEANSE';
import { applyEffect, applyPermanentEffect, isEffectActive } from '../effects/effects';
import { EffectDidEnd } from '../effects/events';
import { renderEffectEnd } from '../narrative';

const ALICE_ID: ActorID = 1;
const PLACE_ID: PlaceID = 10;
const TRACE: CommandID = [1, 0, 0, 0];

describe('CLEANSE reducer', () => {
  let context: TransformerContext;
  let command: CleanseCommand;
  let actor: Actor;
  let place: Place;

  // Build a scenario that sets up context, actor, place, and effects.
  beforeEach(() => {
    context = createTransformerContext();
    command = new CleanseCommand();
    command.id = TRACE;
    command.actor = ALICE_ID;
    command.location = PLACE_ID;

    actor = new Actor().init(ALICE_ID, 'Alice', PLACE_ID);
    place = new Place().init(PLACE_ID);

    context.world.actors.set(ALICE_ID, actor);
    context.world.places.set(PLACE_ID, place);
  });

  it('should clear the target effect and declare EffectDidEnd', () => {
    // Arrange: actor with an active effect
    const expiry: SmiTimestamp = [1_740_000_090, 0];
    applyEffect(actor.effects, EffectType.POISONED, 5, expiry);
    command.effectType = EffectType.POISONED;

    // Act: execute CLEANSE targeting that effect
    const result = reducer(context, command);

    // Assert: effect inactive, one EffectDidEnd event, zero errors
    expect(result).toBe(context);
    expect(isEffectActive(actor.effects, EffectType.POISONED)).toBe(false);

    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_END);
    expect(events).toHaveLength(1);

    const errors = context.getDeclaredErrors();
    expect(errors).toHaveLength(0);
  });

  it('should declare EFFECT_NOT_ACTIVE when the target effect is inactive', () => {
    // Arrange: actor with no active effects
    command.effectType = EffectType.POISONED;

    // Act: execute CLEANSE targeting an effect type
    const result = reducer(context, command);

    // Assert: one error with code EFFECT_NOT_ACTIVE, no events
    expect(result).toBe(context);

    const errors = context.getDeclaredErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe(ErrorCode.EFFECT_NOT_ACTIVE);

    const events = context.getDeclaredEvents();
    expect(events).toHaveLength(0);
  });

  it('should declare ACTOR_NOT_FOUND when the actor does not exist', () => {
    // Arrange: context with no actors
    context.world.actors.clear();
    command.effectType = EffectType.POISONED;

    // Act: execute CLEANSE
    const result = reducer(context, command);

    // Assert: ACTOR_NOT_FOUND error
    expect(result).toBe(context);

    const errors = context.getDeclaredErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe(ErrorCode.ACTOR_NOT_FOUND);
  });

  it('should always return context (same reference)', () => {
    // Assert: reducer return value === context
    command.effectType = EffectType.POISONED;
    const result = reducer(context, command);
    expect(result).toBe(context);
  });

  it('should produce an EffectDidEnd event the narrative renderer can consume', () => {
    // Arrange: actor "Mira" with an active effect
    const miraId: ActorID = 2;
    const mira = new Actor().init(miraId, 'Mira', PLACE_ID);
    context.world.actors.set(miraId, mira);

    const expiry: SmiTimestamp = [1_740_000_090, 0];
    applyEffect(mira.effects, EffectType.STUNNED, 3, expiry);

    command.actor = miraId;
    command.effectType = EffectType.STUNNED;

    // Act: CLEANSE the effect
    reducer(context, command);

    // Assert: feed actor name and event to renderEffectEnd,
    //   output === "{label} on Mira has ended."
    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_END);
    expect(events).toHaveLength(1);

    const narrative = renderEffectEnd(mira.name, events[0] as unknown as EffectDidEnd);
    expect(narrative).toBe('Stun on Mira has ended.');
  });

  it('should handle permanent effects', () => {
    // Arrange: actor with a permanent effect
    applyPermanentEffect(actor.effects, EffectType.BLESSED, 10);
    command.effectType = EffectType.BLESSED;

    // Act: execute CLEANSE targeting that effect
    const result = reducer(context, command);

    // Assert: effect inactive, one EffectDidEnd event
    expect(result).toBe(context);
    expect(isEffectActive(actor.effects, EffectType.BLESSED)).toBe(false);

    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_END);
    expect(events).toHaveLength(1);
  });

  it('should declare PLACE_NOT_FOUND when the place does not exist', () => {
    // Arrange: actor exists but place doesn't
    context.world.places.clear();
    command.effectType = EffectType.POISONED;

    // Act: execute CLEANSE
    const result = reducer(context, command);

    // Assert: PLACE_NOT_FOUND error
    expect(result).toBe(context);

    const errors = context.getDeclaredErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe(ErrorCode.PLACE_NOT_FOUND);
  });

  it('should declare ACTOR_NOT_FOUND_IN_PLACE when actor has no location', () => {
    // Arrange: actor with location 0 (not in a place)
    actor.location = 0;
    command.effectType = EffectType.POISONED;

    // Act: execute CLEANSE
    const result = reducer(context, command);

    // Assert: ACTOR_NOT_FOUND_IN_PLACE error
    expect(result).toBe(context);

    const errors = context.getDeclaredErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe(ErrorCode.ACTOR_NOT_FOUND_IN_PLACE);
  });

  it('should declare EFFECT_NOT_ACTIVE when the same effect is cleansed twice', () => {
    // First CLEANSE succeeds; second must fail because the effect is now inactive.
    const expiry: SmiTimestamp = [1_740_000_090, 0];
    applyEffect(actor.effects, EffectType.POISONED, 5, expiry);
    command.effectType = EffectType.POISONED;
    reducer(context, command);

    const context2 = createTransformerContext();
    context2.world.actors.set(ALICE_ID, actor);
    context2.world.places.set(PLACE_ID, place);
    const command2 = new CleanseCommand();
    command2.id = TRACE;
    command2.actor = ALICE_ID;
    command2.location = PLACE_ID;
    command2.effectType = EffectType.POISONED;

    reducer(context2, command2);

    const errors = context2.getDeclaredErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe(ErrorCode.EFFECT_NOT_ACTIVE);
  });

  it('should leave other active effects untouched', () => {
    const expiry: SmiTimestamp = [1_740_000_090, 0];
    applyEffect(actor.effects, EffectType.POISONED, 5, expiry);
    applyEffect(actor.effects, EffectType.STUNNED, 3, expiry);
    command.effectType = EffectType.POISONED;

    reducer(context, command);

    expect(isEffectActive(actor.effects, EffectType.POISONED)).toBe(false);
    expect(isEffectActive(actor.effects, EffectType.STUNNED)).toBe(true);
  });

  it('should set the correct effectType on the EffectDidEnd event', () => {
    const expiry: SmiTimestamp = [1_740_000_090, 0];
    applyEffect(actor.effects, EffectType.WEAKENED, 2, expiry);
    command.effectType = EffectType.WEAKENED;

    reducer(context, command);

    const events = context.getDeclaredEventsByType(EventType.EFFECT_DID_END);
    expect(events).toHaveLength(1);
    expect((events[0] as unknown as EffectDidEnd).effectType).toBe(EffectType.WEAKENED);
  });
});
