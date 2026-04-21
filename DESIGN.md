# Design Overview — Status Effects System

## Data structure

Each actor carries a `Map<EffectType, Effect>` where each entry is:

```typescript
interface Effect {
  active: boolean;
  magnitude: number;
  expiry: SmiTimestamp; // [0, 0] = permanent
}
```

I went with `Map` over a plain object mainly for cleaner iteration and explicit typing. A fixed array indexed by enum value could be slightly faster on reads, but it ties the container size to the enum — I didn't think that tradeoff was worth it here.

The `active` flag is there so clearing an effect doesn't remove the slot from the map. When the same effect is applied again, we just mutate the existing object: flip `active`, overwrite `magnitude` and `expiry`. No deletion, no re-allocation. This matters because `tickEffects` runs every tick, potentially across a lot of actors.

## How permanence works

Permanent effects store `expiry = [0, 0]`. Epoch second 0 is 1970 and will never show up as a real game timestamp, so it's safe to use as a sentinel. `tickEffects` skips entries where `expiry[0] === 0` — just one integer check, no extra field needed.

## tickEffects and the reducer boundary

`tickEffects` returns `ExpiredEffect[]` instead of taking a callback. The reason is keeping the effects module context-free — it only touches data, never declares events. The reducer is the one who decides what to do with the expired list and calls `context.declareEvent()` accordingly. In most ticks nothing expires, so the array allocation is rare.

## Events

`EffectDidStart` has `effectType` and `magnitude` as integers. `EffectDidEnd` has only `effectType`. Display labels live in `EFFECT_LABELS` and are resolved client-side via bracket notation at render time. The server-side event stays small and the narrative stays out of game logic.

## CLEANSE

Validation (actor exists, has a location, place exists) is handled by the composition wrappers before `reducerCore` is ever called. The core itself is straightforward: check `isEffectActive`, clear the effect, declare `EffectDidEnd`. If the effect isn't active, `declareError(EFFECT_NOT_ACTIVE)` and return — no exceptions thrown anywhere.
