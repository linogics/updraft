import pkg from '../package.json' with { type: 'json' };

/** Version of the package. A result can name the code that computed it. */
export const ANALYSIS_VERSION: string = pkg.version;

export * from './badges/progress';
export * from './club/stats';
export * from './domain/analysis/analyze';
export * from './domain/geo';
export * from './domain/igc';
export * from './domain/model';
export * from './domain/takeoffLanding';
export * from './xc/builtinLeagues';
export * from './xc/mapResult';
export * from './xc/rules';
export * from './xc/solve';
export * from './xc/types';
