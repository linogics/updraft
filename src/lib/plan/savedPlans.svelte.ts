import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';

import type { RouteData } from '#lib/club/routes';
import { m } from '#lib/paraglide/messages';
import { glide } from '#lib/state/glide.svelte';
import type { PlanState } from '#lib/state/plan.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';
import { flightRepository } from '#lib/storage';
import { leagueOf } from '#lib/xc/leagues';

import { defaultPlanName, type SavedPlan } from './saved';

/** Saved plans of this browser and the actions on them, shared by the planner page and its panel. */
class SavedPlans {
  list = $state.raw<SavedPlan[]>([]);
  /** A route from another page, shown as a draft when the planner opens next. */
  pending: (RouteData & { name: string }) | null = null;

  /** Loads the pending route into a new planner. It is no saved plan, so saving it never overwrites one. */
  openPending(plan: PlanState) {
    const route = this.pending;
    this.pending = null;
    if (!route) return;

    plan.commit(route.points, route.task);
    plan.speed = route.speed;
    if (leagueOf(route.league)) xcPrefs.set(route.league);
    plan.name = route.name;
    // The URL may have opened a saved plan first. Save must not write the route into it.
    plan.openId = plan.baseline = null;
    plan.note = plan.date = '';
  }

  async load() {
    try {
      this.list = await flightRepository.listPlans();
    } catch {
      this.list = [];
    }
  }

  /** True when there is nothing unsaved or the user agrees to lose it. */
  confirmDiscard(plan: PlanState): boolean {
    return !plan.dirty || confirm(m.plans_confirm_discard());
  }

  /** Replaces the route and settings with the saved ones. Asks first when the open plan has unsaved changes. False when the user said no. */
  open(plan: PlanState, saved: SavedPlan, { force = false } = {}): boolean {
    if (!force && !this.confirmDiscard(plan)) return false;

    plan.commit(saved.points, saved.task);
    plan.speed = saved.speed;
    if (leagueOf(saved.league)) xcPrefs.set(saved.league);
    glide.set(saved.glide);
    glide.polar = saved.polar ?? null;
    glide.start = saved.start;
    plan.openId = saved.id;
    plan.name = saved.name;
    plan.note = saved.note;
    plan.date = saved.date;
    plan.baseline = plan.snapshot;
    return true;
  }

  /** Writes the open plan, or a new one when none is open. */
  async save(plan: PlanState) {
    await this.write(plan, plan.openId ?? crypto.randomUUID());
  }

  async saveAsNew(plan: PlanState) {
    await this.write(plan, crypto.randomUUID());
  }

  private async write(plan: PlanState, id: string) {
    const now = Date.now();
    const prev = this.list.find((p) => p.id === id);
    plan.name = plan.name.trim() || defaultPlanName();
    await flightRepository.savePlan({
      id,
      name: plan.name,
      points: plan.points,
      task: plan.task,
      speed: plan.speed,
      league: xcPrefs.league,
      glide: { ...glide.inputs },
      ...(glide.polar && { polar: glide.polar }),
      start: glide.start,
      note: plan.note,
      date: plan.date,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now
    });
    plan.openId = id;
    plan.baseline = plan.snapshot;
    await this.load();
  }

  /** Closes the open plan and clears the route. */
  newPlan(plan: PlanState) {
    if (!this.confirmDiscard(plan)) return;

    plan.commit([], DEFAULT_TASK);
    plan.openId = null;
    plan.baseline = null;
    plan.name = '';
    plan.note = '';
    plan.date = '';
  }

  /** Asks first. The route of a deleted open plan stays as a draft. False when the user said no. */
  async remove(plan: PlanState, saved: SavedPlan): Promise<boolean> {
    if (!confirm(m.plans_confirm_delete({ name: saved.name }))) return false;

    await flightRepository.deletePlan(saved.id);
    if (plan.openId === saved.id) {
      plan.openId = null;
      plan.baseline = null;
    }

    await this.load();
    return true;
  }
}

export const savedPlans = new SavedPlans();
