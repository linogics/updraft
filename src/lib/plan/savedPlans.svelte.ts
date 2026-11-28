import { m } from '#lib/paraglide/messages';
import { glide } from '#lib/state/glide.svelte';
import type { PlanState } from '#lib/state/plan.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';
import { flightRepository } from '#lib/storage';
import { leagueOf } from '#lib/xc/leagues';

import type { SavedPlan } from './saved';

/** Saved plans of this browser and the actions on them, shared by the planner page and its panel. */
class SavedPlans {
  list = $state.raw<SavedPlan[]>([]);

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

  /** Replaces the route and settings with the saved ones. Asks first when the open plan has unsaved changes. */
  open(plan: PlanState, saved: SavedPlan, { force = false } = {}) {
    if (!force && !this.confirmDiscard(plan)) return;

    plan.commit(saved.points);
    plan.speed = saved.speed;
    if (leagueOf(saved.league)) xcPrefs.set(saved.league);
    glide.set(saved.glide);
    glide.start = saved.start;
    plan.openId = saved.id;
    plan.name = saved.name;
    plan.note = saved.note;
    plan.date = saved.date;
    plan.baseline = plan.snapshot;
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
    plan.name = plan.name.trim() || m.plans_default_name({ date: new Date().toISOString().slice(0, 10) });
    await flightRepository.savePlan({
      id,
      name: plan.name,
      points: plan.points,
      speed: plan.speed,
      league: xcPrefs.league,
      glide: { ...glide.inputs },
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

    plan.commit([]);
    plan.openId = null;
    plan.baseline = null;
    plan.name = '';
    plan.note = '';
    plan.date = '';
  }

  /** Asks first. The route of a deleted open plan stays as a draft. */
  async remove(plan: PlanState, saved: SavedPlan) {
    if (!confirm(m.plans_confirm_delete({ name: saved.name }))) return;

    await flightRepository.deletePlan(saved.id);
    if (plan.openId === saved.id) {
      plan.openId = null;
      plan.baseline = null;
    }

    await this.load();
  }
}

export const savedPlans = new SavedPlans();
