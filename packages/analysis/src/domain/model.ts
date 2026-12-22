// Framework-free domain types. Everything here is plain JSON so it can be stored
// in IndexedDB now and sent to / computed on a server later.

import type { ClubStats } from '../club/stats.ts';

// Fix and Flight are declared again here so the package stands alone.
// The app checks that they equal the plugin API shapes.
export interface Fix {
  /** Unix epoch milliseconds (UTC). */
  t: number;
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
  /** Altitude in metres as recorded, GPS or pressure altitude. */
  alt: number;
}

/** The stored flight. The shape plugins see, plus the club figures the app computes. */
export interface Flight {
  /** Flight id. */
  id: string;
  /** Name of the file or source the flight came from. */
  sourceName: string;
  /** Pilot name. */
  pilot: string;
  /** Glider, if known. */
  glider: string | null;
  /** Launch site, if known. */
  site: string | null;
  /** Flight date, ISO 8601 (YYYY-MM-DD). */
  date: string;
  /** Free text notes. */
  notes?: string;
  /** Ids of the clubs of the server this flight is shared with. */
  clubs?: string[];
  /** Track points sorted by time. Not empty. */
  fixes: Fix[];
  /** Figures the club shows without the track. Present while `shared` is true. */
  club?: ClubStats;
}

export type PhaseKind = 'thermalling' | 'gliding' | 'searching';

export interface Phase {
  kind: PhaseKind;
  /** Inclusive fix index range. */
  start: number;
  end: number;
}

export interface Thermal {
  start: number;
  end: number;
  /** Seconds. */
  duration: number;
  entryAlt: number;
  exitAlt: number;
  gain: number;
  /** m/s. */
  avgClimb: number;
  maxClimb: number;
  centerLat: number;
  centerLon: number;
}

export interface FlightStats {
  /** Seconds. */
  duration: number;
  /** Metres along the track. */
  trackLength: number;
  /** Metres, straight line takeoff to landing. */
  straightDistance: number;
  /** Metres, furthest point from takeoff. */
  maxDistanceFromTakeoff: number;
  maxAlt: number;
  minAlt: number;
  takeoffAlt: number;
  landingAlt: number;
  maxClimb: number;
  maxSink: number;
  /** Share of time per phase, 0..1. */
  phaseShare: Record<PhaseKind, number>;
  /** Average glide ratio over gliding phases, null if none. */
  glideRatio: number | null;
}

/** How efficiently one flight used its time and the thermals of the day. */
export interface FlightEfficiency {
  /** Seconds per phase. */
  phaseTime: Record<PhaseKind, number>;
  /** m/s, time weighted over the thermals, null without thermal time. */
  avgClimb: number | null;
  /** m/s, best average climb of any thermal of the loaded flights, null if there is none. */
  bestClimb: number | null;
  /** avgClimb as a share of bestClimb, 0..1, null if either is missing. */
  climbEfficiency: number | null;
  /** m/s, best lift that a straight glide passed without circling, null if none. */
  skippedLift: number | null;
  /** m/s, ground speed over the gliding phases, null if none. */
  glideSpeed: number | null;
  /** m/s, track length over duration, null for a zero duration. */
  overallSpeed: number | null;
  /** Seconds spent thermalling and searching. */
  timeLost: number;
}

/** Wind from the drift of one thermal circle. */
export interface WindSample {
  /** Unix epoch milliseconds, middle of the circle. */
  t: number;
  /** Metres, average altitude of the circle. */
  alt: number;
  /** m/s. */
  speed: number;
  /** Degrees 0..360 the wind comes from (270 = west wind). */
  direction: number;
  /** Fit quality, 0..1. Circles below 0.8 are dropped. */
  quality: number;
}

/** Median wind of the samples in one height band. */
export interface WindBand {
  /** Metres, lower edge of the band. */
  alt: number;
  speed: number;
  direction: number;
  /** Number of samples in the band. */
  count: number;
}

export interface FlightWind {
  samples: WindSample[];
  /** Bands of 250 m with at least one sample, lowest first. */
  profile: WindBand[];
  /** Median wind over all samples, null without samples. */
  average: { speed: number; direction: number } | null;
}

/** One full turn of a climb. */
export interface CircleStat {
  /** Inclusive fix indices. */
  start: number;
  end: number;
  /** Seconds. */
  duration: number;
  direction: 'left' | 'right';
  /** m/s. */
  climb: number;
  /** m/s, null when the turn gave no clean fit. */
  airspeed: number | null;
  /** Metres, from airspeed and duration. */
  radius: number | null;
  /** Degrees, from airspeed and duration. */
  bank: number | null;
  /**
   * -1..1: how far the centre moved toward the strongest lift of the turn before, wind drift removed.
   * 1 is a full move onto it. Null for the first turn of a climb.
   */
  centring: number | null;
}

export interface FlightCircling {
  /** Turns per climb, all climbs, not only filtered ones. */
  thermals: { start: number; end: number; circles: CircleStat[] }[];
  summary: {
    /** Share of turning time, 0..1. */
    leftShare: number;
    rightShare: number;
    /** m/s, time weighted, null without turns that way. */
    leftClimb: number | null;
    rightClimb: number | null;
    /** Degrees and metres, null without a clean fit. */
    avgBank: number | null;
    avgRadius: number | null;
  };
}

/** Per-fix derived series plus segment analysis. Arrays align with Flight.fixes. */
export interface FlightAnalysis {
  vario: number[];
  /** Ground speed in m/s. */
  speed: number[];
  /** Track heading in degrees 0..360. */
  heading: number[];
  phases: Phase[];
  thermals: Thermal[];
  stats: FlightStats;
  wind: FlightWind;
  circling: FlightCircling;
}
