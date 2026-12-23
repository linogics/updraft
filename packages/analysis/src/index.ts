import pkg from '../package.json' with { type: 'json' };

/** Version of the package. A result can name the code that computed it. */
export const ANALYSIS_VERSION: string = pkg.version;

export * from './badges/builtin.ts';
export * from './badges/progress.ts';
export * from './club/league.ts';
export * from './club/stats.ts';
export * from './club/task.ts';
export * from './domain/analysis/analyze.ts';
export * from './domain/geo.ts';
export * from './domain/igc.ts';
export * from './domain/model.ts';
export * from './domain/takeoffLanding.ts';
export * from './task/model.ts';
export * from './task/route.ts';
export * from './task/scoring.ts';
export * from './xc/builtinLeagues.ts';
export * from './xc/mapResult.ts';
export * from './xc/rules.ts';
export * from './xc/solve.ts';
export * from './xc/types.ts';
