/*
 * Hand-written behaviours for SkillAction/EffectDef `custom` (ARCHITECTURE §6.3: use sparingly).
 * Register handlers by id here; an unknown id is a no-op with a one-time warning.
 * Empty on purpose: no hero needs a custom block yet (M3).
 */
import type { CustomAction, CustomEffect } from '@rift/shared';
import type { EffectExtra } from '../skills/effects';
import type { SimUnit, SkillCtx } from '../types';
import type { World } from '../World';

export type CustomActionHandler = (world: World, action: CustomAction, ctx: SkillCtx) => void;
export type CustomEffectHandler = (world: World, effect: CustomEffect, ctx: SkillCtx, recipient: SimUnit, extra: EffectExtra) => void;

export const customActions: Record<string, CustomActionHandler> = {};
export const customEffects: Record<string, CustomEffectHandler> = {};
