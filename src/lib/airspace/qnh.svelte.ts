import { ISA_QNH } from './model';

/** QNH for airspace heights. Stays null until the studio sets it, so the planner shows nothing and uses ISA. */
class QnhState {
  hpa = $state(ISA_QNH);
  source = $state<'flight' | 'standard' | null>(null);

  set(hpa: number | undefined) {
    this.hpa = hpa ?? ISA_QNH;
    this.source = hpa === undefined ? 'standard' : 'flight';
  }

  reset() {
    this.hpa = ISA_QNH;
    this.source = null;
  }
}

export const qnhState = new QnhState();
