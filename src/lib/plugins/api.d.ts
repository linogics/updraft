/**
 * The public contract of the Updraft plugin API, version 2 of the studio kind.
 *
 * This file is self-contained. It is the single source of truth. The app type-checks its own services against it.
 * Plugins are plain JavaScript modules. Use this file from JSDoc, for example
 * `/** @param {import('./updraft-plugin.d.ts').PluginContext} ctx *\/`.
 */
import type { Viewer } from 'cesium';

/** A dock that can hold a panel. The user can move the panel afterwards. */
export type PluginDock = 'left' | 'right' | 'bottom';

/** A page that can show a panel. `'plan'` is the XC planner. */
export type PluginHost = 'studio' | 'plan';

/** Background work that a plugin can request from the studio. `'xc'` scores the flights. `'ground'` loads ground heights. */
export type NeedKind = 'xc' | 'ground';

/** The altitude reference for transition altitudes. */
export type AltRef = 'msl' | 'agl';

/** The object that a service factory receives. */
export interface ServiceContext {
  /** Returns another service that this service depends on. The studio builds it on first use. A cycle throws a clear error. */
  use<T = unknown>(name: string): T;
}

/**
 * Builds a service on its first use. The studio caches the result, so every caller gets the same object.
 * Treat everything that a service returns as read only. A service may also offer write functions.
 * The documentation of each service lists them. The data that they return stays read only.
 */
export type ServiceFactory = (ctx: ServiceContext) => object;

/**
 * The JSON Schema subset that describes values in a service schema. Numbers must be finite.
 * `$ref` can only point into `$defs` of the same service schema, as `#/$defs/Name`.
 */
export interface JsonSchema {
  /** The JSON type. `number` rejects `NaN` and infinities, `integer` is a whole number. */
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'object' | 'array';
  /** The value must be one of these. */
  enum?: (string | number | boolean | null)[];
  /** The value must equal this. */
  const?: unknown;
  /** Schemas of the named fields of an object. Extra fields are allowed. */
  properties?: Record<string, JsonSchema>;
  /** Names of the fields that must be present. A present field is not `undefined`. */
  required?: string[];
  /** `false` forbids extra fields. A schema checks every field that is not in `properties`. */
  additionalProperties?: boolean | JsonSchema;
  /** Schema of every item of an array. */
  items?: JsonSchema;
  /** The value must match at least one of these. */
  anyOf?: JsonSchema[];
  /** Reference to a shared schema, `#/$defs/Name`. */
  $ref?: string;
  /** Lower bound of a number, inclusive. */
  minimum?: number;
  /** Upper bound of a number, inclusive. */
  maximum?: number;
  /** Human readable text, shown in the API explorer. */
  description?: string;
  /**
   * `function` is a callback or a function value. `opaque` is a host object that cannot be described and is
   * not checked, for example the Cesium viewer. `void` is the absence of a value. `promise` is a promise
   * whose value matches `resolves`.
   */
  'x-kind'?: 'function' | 'opaque' | 'void' | 'promise';
  /** With `x-kind: promise`, the schema of the value the promise resolves to. A rejection is not checked. */
  resolves?: JsonSchema;
}

/** One method of a service. */
export interface ServiceMethodSchema {
  /** What the method does. Shown in the API explorer. */
  description: string;
  /** `read` returns data and changes nothing. `write` changes state. Generated from the `@write` TSDoc tag. */
  access: 'read' | 'write';
  /** The parameters in call order. */
  params: { name: string; optional?: boolean; schema: JsonSchema }[];
  /** The result. A method without a result returns `{ "x-kind": "void" }`. */
  returns: JsonSchema;
}

/**
 * The machine readable description of one service. It lists the methods with their parameters, their results and
 * whether they write. It also lists the events. Plugins ship it next to the factory. To make it, run
 * `scripts/gen-plugin-docs.mjs` on your own `.d.ts`. The app checks calls to an installed plugin against it.
 * A call or result that does not match throws.
 */
export interface ServiceSchema {
  /** The service name, the same as the key in `provides`. */
  name: string;
  /** What the service is for. Shown in the API explorer. */
  description: string;
  /** The methods by name. Do not list the function `on(event, fn)`. Declare `events` instead. */
  methods: Record<string, ServiceMethodSchema>;
  /** The events that `on` accepts, by name. Omit it for a service without `on`. */
  events?: Record<string, { description: string }>;
  /** Shared schemas that `$ref` references. */
  $defs?: Record<string, JsonSchema>;
}

/** What a plugin offers under one service name. */
export interface ServiceProvision {
  /** Describes the service, see `ServiceSchema`. */
  schema: ServiceSchema;
  /** Builds the service on its first use. */
  create: ServiceFactory;
}

/** Fields every plugin kind may have. */
export interface PluginBase {
  /**
   * Services that this plugin offers, by name `vendor/service@major`. Each part must match `[a-z0-9-]{1,40}`.
   * Each service comes with its `schema`. The first provider of a name wins. The app refuses a second provider.
   * The vendor `updraft` is reserved. Removing the plugin removes its services.
   */
  provides?: Record<string, ServiceProvision>;
  /** Services that this plugin uses. `ctx.use` gives out only these services. */
  requires?: string[];
}

/** The object that a mounted studio plugin receives. Data comes from services, see `StudioService`. The object is frozen. */
export interface PluginContext {
  /**
   * Returns a service that is named in the `requires` of the plugin. Any other name throws `Service "x" is not in requires.`.
   * A missing provider also throws. In that case the studio does not mount the panel at all. The user sees which services are missing.
   */
  use<T = unknown>(name: string): T;
  /**
   * A div over the 3D and 2D views. The plugin owns it. It has `position: absolute` and fills the views.
   * It has `pointer-events: none`, so clicks pass through. Set `pointer-events: auto` on your own children that need clicks.
   * The studio removes it on unmount. In the planner, it covers the map.
   */
  overlay: HTMLDivElement;
  /**
   * Asks the studio to run background work while the plugin is mounted. Returns a release function.
   * The studio releases every need on unmount. Any other `kind` throws. In the planner, it throws `need is not available in the planner.`.
   */
  need(kind: NeedKind): () => void;
}

/** Kind `studio`. A panel in a dock, apiVersion 2. */
export interface StudioPlugin extends PluginBase {
  /**
   * `vendor/name`. Each part must match `[a-z0-9-]{1,40}`, for example `acme/wind-panel`.
   * It must be unique among plugins and built-in panels. It must not change, because it identifies the panel in the saved layout.
   * The vendor `updraft` is reserved for bundled plugins.
   */
  id: string;
  /** Must not be blank. The studio shows it as the panel title, in the Panels menu and in the export dialogs. */
  name: string;
  /** Must be `'studio'`. */
  kind: 'studio';
  /** Must be `2`. Any other value is refused with `Unsupported apiVersion X, this studio supports 2.`. */
  apiVersion: 2;
  /** The dock the panel starts in. */
  dock: PluginDock;
  /** Pages that show the panel. The default is `['studio']`. The list must not be empty and must not have duplicates. */
  hosts?: PluginHost[];
  /**
   * The studio calls it each time it shows the panel, with a fresh `el` and `ctx`.
   * `el` is an empty div that fills the panel body. Write to it with `textContent` or DOM calls, not `innerHTML`,
   * when the text comes from flight files. The studio calls the returned function once, when the panel is hidden
   * or the plugin is removed. In that function, stop timers, listeners and anything else that you started.
   */
  mount(el: HTMLElement, ctx: PluginContext): void | (() => void);
  /**
   * Paints onto image and video exports. `ctx2d` is the 2D context of the export frame. `time` is the studio
   * playback time of that frame in ms. It must be synchronous. The studio ignores a returned promise. The frame size is
   * `ctx2d.canvas.width` by `ctx2d.canvas.height`. The studio restores the canvas state after each plugin.
   * This function has no `ctx`. To get flight data, keep the studio service from `mount` in a module variable.
   */
  drawExport?(ctx2d: CanvasRenderingContext2D, time: number): void;
  /**
   * Runs while the panel is in the page layout, folded or open, on each page in `hosts`. It runs without `mount`
   * and has its own `ctx`. Call `status` to show a short badge on the panel header, `null` clears it. Text over 40
   * characters is cut and blank text clears. The studio calls the returned function when the panel leaves the layout
   * or the page closes.
   */
  watch?(ctx: PluginContext, status: (s: PanelStatus | null) => void): void | (() => void);
}

/** A short badge on the panel header, set through `StudioPlugin.watch`. */
export interface PanelStatus {
  /** The badge text. Text over 40 characters is cut. */
  text: string;
  /** `'warn'` stands out, `'info'` is quiet. */
  level: 'info' | 'warn';
}

/** Kind `service`. A headless plugin, apiVersion 1. It has no panel. It only provides services. */
export interface ServicePlugin extends PluginBase {
  /** `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. */
  id: string;
  /** Must not be blank. */
  name: string;
  /** Must be `'service'`. */
  kind: 'service';
  /** Must be `1`. */
  apiVersion: 1;
  /** Must not be empty. */
  provides: Record<string, ServiceProvision>;
}

// Converter kind

/** A track as plugins see it. Times are in Unix ms, altitudes in m and positions in degrees. */
export interface PluginTrack {
  /** Pilot name. */
  pilot: string;
  /** Glider name, or null when unknown. */
  glider: string | null;
  /** Takeoff site name, or null when unknown. */
  site: string | null;
  /** Flight date, `YYYY-MM-DD`. */
  date: string;
  /** At least one fix. `t` never decreases. */
  fixes: readonly Readonly<{ t: number; lat: number; lon: number; alt: number }>[];
}

/**
 * Kind `converter`. One track file format, apiVersion 1. A plugin reads its format, writes its format, or does both.
 * The app converts through its own flight model. Data that has no field in `PluginTrack` is lost.
 */
export interface ConverterPlugin extends PluginBase {
  /** `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. */
  id: string;
  /** Must not be blank. */
  name: string;
  /** Must be `'converter'`. */
  kind: 'converter';
  /** Must be `1`. */
  apiVersion: 1;
  /** Format name shown to the user, for example `IGC`. Not blank. */
  label: string;
  /**
   * Lower case file extensions without the dot. Each has 1 to 10 characters from `[a-z0-9]`. Duplicates are not allowed.
   * The app uses the first extension for written files. The app refuses an extension that another converter already handles.
   */
  extensions: string[];
  /** Media type of written files. The default is `application/octet-stream`. */
  mime?: string;
  /** Parses a file. When the file is not valid, throw an Error with a message for the user. The app validates the result. */
  read?(file: File): PluginTrack | Promise<PluginTrack>;
  /** Builds the file content. The app stores text as UTF-8. */
  write?(track: PluginTrack): string | Uint8Array;
}

// XC planner kind

/** One turnpoint of a planned route. The last point of a route is always the goal. */
export interface PlanTurnpoint {
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
  /** Name of the turnpoint. Absent when the user did not name it, then use `TP01`, `TP02` and so on. */
  name?: string;
  /** Radius of the cylinder in metres. Absent means the default of 400 m. */
  radius?: number;
  /** `takeoff`, `sss` (start of speed section) or `ess` (end of speed section). Absent for a plain turnpoint. */
  type?: 'takeoff' | 'sss' | 'ess';
  /** True when the leg that ends at this point is walked. Absent on a flown leg. */
  walk?: boolean;
  /** The points of the path between the point before and this one. Absent when the walked leg is a straight line. */
  via?: { lat: number; lon: number }[];
}

/** The task settings of a planned route. Times are UTC as `HH:MM:SS`. */
export interface PlanTask {
  /** The start of the speed section. Null when the task has no start settings. */
  sss: Readonly<{
    /** `race`: the clock is the same for all pilots. `elapsed`: the time starts when the pilot crosses the start. */
    type: 'race' | 'elapsed';
    /** Whether the pilot enters or exits the start cylinder. */
    direction: 'enter' | 'exit';
    /** Start times, at most 10. */
    gates: readonly string[];
  }> | null;
  /** The goal. */
  goal: Readonly<{
    /** `cylinder` or `line`. */
    type: 'cylinder' | 'line';
    /** Time when the goal closes. Null when there is none. */
    deadline: string | null;
  }>;
}

/** A planned route as export plugins receive it. */
export interface PlanRoute {
  /** Turnpoints in order, at least 2. */
  points: readonly Readonly<PlanTurnpoint>[];
  /** Planned speed in km/h. */
  speed: number;
  /** The task settings. */
  task: PlanTask;
}

/** One file format that can hold a saved planned route. */
export interface PlanExport {
  /** The export button shows it, for example `XCTrack task`. Must not be blank. */
  label: string;
  /** Lower case file extension without the dot, 1 to 10 characters from `[a-z0-9]`. */
  extension: string;
  /** Media type of the file. The default is `application/octet-stream`. */
  mime?: string;
  /** Builds the file content. The app stores text as UTF-8. */
  write(route: PlanRoute): string | Uint8Array;
}

/** One route type a league scores. */
export interface LeagueRule {
  /** The user sees it, for example `FAI triangle`. Must not be blank. */
  name: string;
  /**
   * `free`: distance via up to 3 turnpoints. `flat`: triangle. `fai`: FAI triangle.
   * `oar`: out-and-return via 1 turnpoint. `oar2`: out-and-return via 2 turnpoints.
   */
  type: 'free' | 'flat' | 'fai' | 'oar' | 'oar2';
  /** Points per km. Greater than 0, at most 10. */
  multiplier: number;
  /** Shortest side of a triangle as a share of the total. Greater than 0 and below 0.5. Only `fai` has a default, 0.28. `flat` has none unless you set it. */
  minSide?: number;
  /** Longest side of a triangle as a share of the total. Between 0 and 1. For `flat` only. Must be above `minSide`. */
  maxSide?: number;
  /** Shortest route in km that scores. 0 to 1000. */
  minDistance?: number;
  /**
   * Allowed closing gap for triangles and out-and-returns. `fixed` and `free` are in km, each 0 to 100.
   * `relative` is 0 to 1. The gap is max(fixed, relative * route length). Not allowed for rules of type `free`.
   */
  closing?: { fixed?: number; free?: number; relative?: number };
  /** FAI cylinders in km, 0 to 5. The scoring moves turnpoints out by this radius. */
  cylinders?: number;
  /** Decimals of the final score, 1 or 2. The default is 2. */
  decimals?: 1 | 2;
}

/** A scoring league made of declarative rules. Scoring therefore never runs plugin code. */
export interface PlanLeague {
  /** Must be unique within the plugin and match `[a-z0-9-]{1,40}`. The app stores it as `<plugin id>:<id>`. */
  id: string;
  /** The league pickers show it. Must not be blank. */
  label: string;
  /** 1 to 10 rules. The rule with the best score wins. */
  rules: LeagueRule[];
}

/** Kind `xc-planner`. An extension of the XC planner, apiVersion 1. It is headless. It adds export buttons and scoring leagues. */
export interface XcPlannerPlugin extends PluginBase {
  /** `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. */
  id: string;
  /** Must not be blank. */
  name: string;
  /** Must be `'xc-planner'`. */
  kind: 'xc-planner';
  /** Must be `1`. */
  apiVersion: 1;
  /** Task file formats, 1 to 10. Extensions must be unique within the plugin. Other plugins may reuse them. */
  exports?: PlanExport[];
  /** XC scoring leagues, 1 to 20. They apply everywhere the app scores. The plugin must have at least one of `exports` and `leagues`. */
  leagues?: PlanLeague[];
}

// Badge kind

/** The quantity a badge measures. Thresholds and values are SI: metres, m/s, seconds, or a plain count. */
export type BadgeUnit = 'distance' | 'speed' | 'duration' | 'altitude' | 'vario' | 'count';

/** One flight as badges see it. All values are SI. Convert them for display only. */
export interface BadgeFlight {
  /** Flight date, `YYYY-MM-DD`. */
  date: string;
  /** Takeoff site name, or null when unknown. The name may be blank. It may differ in case between flights. */
  site: string | null;
  /** Glider name, or null when unknown. The name may be blank. It may differ in case between flights. */
  glider: string | null;
  /** Airtime in seconds. */
  durationS: number;
  /** Free distance in metres. It is the larger of the free route and the distance from takeoff. */
  freeDistance: number;
  /** Highest altitude in metres above sea level. */
  maxAltMsl: number;
  /** Highest altitude minus takeoff altitude, in metres. */
  maxGain: number;
  /** Highest height above ground in metres. Missing when no ground heights were available. */
  maxAgl?: number;
  /** Best average climb of one thermal in m/s. */
  bestClimb: number;
  /** Biggest altitude gain of one thermal in metres. */
  bestThermalGain: number;
  /** The best scored route of the flight. Missing when no route scored. */
  xc?: {
    /** Route type: `free`, `flat` (flat triangle), `fai` (FAI triangle), `oar` or `oar2` (out-and-return). */
    kind: string;
    /** Route length in metres. */
    distance: number;
    /** Average speed in m/s from the first to the last route point. Missing for closed routes. */
    speed?: number;
  };
}

/** One tiered achievement. The tier is the highest threshold that `value` reaches. */
export interface BadgeDef {
  /** Must be unique within the plugin and match `[a-z0-9-]{1,40}`. */
  id: string;
  /** The user sees it, for example `Longest flight`. Must not be blank. */
  label: string;
  /** The quantity that the badge measures. It tells the app how to display the value. */
  unit: BadgeUnit;
  /**
   * The values for Bronze, Silver, Gold, Platinum, Diamond, Cloudbase, Stratos and Legend, in that order.
   * There must be exactly 8 finite numbers above 0. They must increase strictly. They use the SI unit of `unit`.
   */
  thresholds: number[];
  /**
   * The badge value over all flights of a pilot. The flights are in any order. Return a finite number of 0 or more.
   * The value must never drop when a flight is added, as with a maximum or a count. The app counts any other result as 0.
   */
  value(flights: BadgeFlight[]): number;
}

/** Kind `badge`. A set of badges, apiVersion 1. It is headless. The app shows the tiers that a pilot reached. */
export interface BadgePlugin extends PluginBase {
  /** `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. */
  id: string;
  /** Must not be blank. */
  name: string;
  /** Must be `'badge'`. */
  kind: 'badge';
  /** Must be `1`. */
  apiVersion: 1;
  /** 1 or more. The ids must be unique within the plugin. */
  badges: BadgeDef[];
}

/** The four display units. Values from the studio are always SI. Convert them for display. */
export interface Units {
  /** Distances: kilometres, miles or nautical miles. */
  distance: 'km' | 'mi' | 'nm';
  /** Altitudes: metres or feet. */
  alt: 'm' | 'ft';
  /** Climb and sink rates: m/s, feet per minute or knots. */
  vario: 'ms' | 'fpm' | 'kt';
  /** Speeds: km/h, mph or knots. */
  speed: 'kmh' | 'mph' | 'kt';
}

/** One pilot in the studio. */
export interface PluginFlight {
  /** Flight id. It is the value for `StudioService.selectedId()` and `select()`. */
  readonly id: string;
  /** Pilot name. */
  readonly pilot: string;
  /** Glider, if the file has one. */
  readonly glider: string | null;
  /** The pilot colour as a CSS colour. */
  readonly color: string;
  /** Whether the pilot is shown. */
  readonly visible: boolean;
  /**
   * Track points sorted by time. `t` is in ms on the studio clock, so the time shifts of the pilot are already applied.
   * `lat` and `lon` are in degrees and `alt` is in metres. The studio shares this array. Do not modify it or its objects.
   */
  readonly fixes: readonly { t: number; lat: number; lon: number; alt: number }[];
}

/** Events of `StudioService.on`. */
export type StudioEvent =
  /** The playback time changed. */
  | 'time'
  /** The pilot list changed. A flight was added or removed, or a color, the visibility (also through `setVisible`) or a time shift changed. */
  | 'flights'
  /** The selected pilot changed. */
  | 'selection'
  /** The user changed the display units. */
  | 'units'
  /** The user changed the altitude reference. */
  | 'altRef'
  /** The scoring league changed. */
  | 'league'
  /** Playback started or stopped. */
  | 'playing'
  /** The effective range changed. Either the timeline marks changed, or the studio start and end changed while the marks are unset. */
  | 'range'
  /** The 3D view appeared or went away. `viewer()` now returns a different value. */
  | 'viewer';

/**
 * Service `updraft/studio@1`. The studio provides it while it is open. The planner does not.
 * You read every value through a function, so it is always current. Call the function again. Do not keep its result.
 */
export interface StudioService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe, so draw once yourself. Returns a function that stops the subscription. Inside a plugin, every
   * subscription made through a service from `ctx.use` also stops when the plugin unmounts. An unknown event
   * throws `Unknown event "x" of updraft/studio@1.`.
   */
  on(event: StudioEvent, fn: () => void): () => void;
  /** All pilots in the studio, in list order. The array stays the same frozen object until flights, colors or visibility change. */
  flights(): readonly PluginFlight[];
  /** Playback time in ms on the studio clock. */
  time(): number;
  /** Id of the selected pilot, or null. */
  selectedId(): string | null;
  /** The display units the user chose. The same frozen object until the user changes them. */
  units(): Readonly<Units>;
  /** The altitude reference the user chose for transition altitudes. */
  altRef(): AltRef;
  /**
   * Moves playback to `ms` on the studio clock. The studio clamps it to the playable range.
   * @write
   */
  seek(ms: number): void;
  /**
   * Selects the pilot with that flight id. An unknown id is ignored.
   * @write
   */
  select(id: string): void;
  /**
   * Shows or hides the pilot with that flight id. An unknown id is ignored. Any value other than a boolean throws
   * `Visible must be true or false.`. It fires `flights`.
   * @write
   */
  setVisible(id: string, visible: boolean): void;
  /** Id of the scoring league in use. Plugin leagues are `<plugin id>:<league id>`. The id is `XContest` when the chosen league was removed. */
  league(): string;
  /** All scoring leagues, bundled and from plugins. The same frozen array until the list changes. */
  leagues(): readonly Readonly<{ id: string; label: string }>[];
  /**
   * Switches the scoring league in the same way as the user. The scores of the old league are dropped and scoring restarts.
   * An unknown id throws `Unknown league "x".`. Setting the current league does nothing.
   * @write
   */
  setLeague(id: string): void;
  /**
   * Starts playback. It does nothing while playback runs. At the end, it starts again from the beginning.
   * @write
   */
  play(): void;
  /**
   * Stops playback. It does nothing while playback is paused.
   * @write
   */
  pause(): void;
  /** Whether playback is running. */
  playing(): boolean;
  /**
   * The in and out marks of the timeline, in ms on the studio clock. They set the video export range.
   * Unset marks read as the studio start and end. The object stays the same frozen object until a mark or the studio range changes.
   */
  range(): Readonly<{ start: number; end: number }>;
  /**
   * Sets both marks. Both must be finite numbers, and `start` must be before `end`. Otherwise it throws
   * `Range start and end must be finite numbers.` or `Range start must be before end.`.
   * The studio first clamps values outside the studio range into it. The clamped values must still be in order.
   * A range entirely outside the studio therefore also throws `Range start must be before end.`.
   * @write
   */
  setRange(start: number, end: number): void;
  /**
   * Removes both marks, so the export covers the whole studio range.
   * @write
   */
  clearRange(): void;
  /** The Cesium viewer. It is null while there is no 3D view, for example in the 2D map. The `viewer` event fires when it changes. */
  viewer(): Viewer | null;
}

/** Statistics of one flight. All values are SI. */
export interface FlightStats {
  /** Seconds. */
  duration: number;
  /** Metres along the track. */
  trackLength: number;
  /** Metres, in a straight line from takeoff to landing. */
  straightDistance: number;
  /** Metres, the furthest point from takeoff. */
  maxDistanceFromTakeoff: number;
  /** Highest altitude in metres. */
  maxAlt: number;
  /** Lowest altitude in metres. */
  minAlt: number;
  /** Altitude at takeoff in metres. */
  takeoffAlt: number;
  /** Altitude at landing in metres. */
  landingAlt: number;
  /** Best climb rate in m/s. */
  maxClimb: number;
  /** Worst sink rate in m/s, a negative number. */
  maxSink: number;
  /** Share of time per phase, 0..1. */
  phaseShare: Record<'thermalling' | 'gliding' | 'searching', number>;
  /** Average glide ratio over gliding phases, null if none. */
  glideRatio: number | null;
}

/** Transition altitudes: where the pilot left a climb and where the pilot found the next one. Glides only. */
export interface TransitionSummary {
  /** Number of glides. */
  count: number;
  /** Average altitude where the glides started, in metres. Null when there is none. */
  avgStartAlt: number | null;
  /** Average altitude where the glides ended, in metres. Null when there is none. */
  avgEndAlt: number | null;
  /** Lowest altitude where a glide ended, in metres. Null when there is none. */
  lowestArrival: number | null;
  /** Average glide ratio of the glides. Null when there is none. */
  avgGlideRatio: number | null;
  /** m/s. */
  avgSpeed: number | null;
}

/** How efficiently one flight used its time and the thermals of the day. All values are SI. */
export interface FlightEfficiency {
  /** Seconds per phase. */
  phaseTime: Record<'thermalling' | 'gliding' | 'searching', number>;
  /** Average climb in m/s over the thermals, weighted by time. Null without thermal time. */
  avgClimb: number | null;
  /** The best average climb in m/s of any thermal of the loaded flights. Null if there is none. */
  bestClimb: number | null;
  /** `avgClimb` as a share of `bestClimb`, 0..1. Null if either is missing. */
  climbEfficiency: number | null;
  /**
   * Average climb in m/s of the best lift that a straight glide passed without circling. Null if there is none.
   * Lift counts from 1 m/s for 15 seconds or more, not within 30 seconds of circling, and only where the track
   * was at least 20 m higher before, so that a launch does not count.
   */
  skippedLift: number | null;
  /** Ground speed in m/s over the gliding phases. Null if there are none. */
  glideSpeed: number | null;
  /** Track length divided by duration in m/s. Null for a zero duration. */
  overallSpeed: number | null;
  /** Seconds spent thermalling and searching. */
  timeLost: number;
}

/** Wind from the drift of one thermal circle. */
export interface WindSample {
  /** Middle of the circle, in ms on the studio clock. */
  t: number;
  /** Average altitude of the circle in metres. */
  alt: number;
  /** m/s. */
  speed: number;
  /** Degrees 0..360 that the wind comes from. 270 is a west wind. */
  direction: number;
  /** How well the circle fits, 0..1. The app drops circles below 0.8. */
  quality: number;
}

/** The median wind of the samples in one height band. */
export interface WindBand {
  /** Lower edge of the band in metres. */
  alt: number;
  /** m/s. */
  speed: number;
  /** Degrees 0..360 that the wind comes from. */
  direction: number;
  /** Number of samples in the band. */
  count: number;
}

/** Wind of a flight, estimated from the drift of its thermal circles. The values come from GPS only. */
export interface FlightWind {
  /** One sample per clean thermal circle, in time order. */
  samples: WindSample[];
  /** Bands of 250 m that have at least one sample, lowest first. */
  profile: WindBand[];
  /** The median wind of all samples. Null without samples. */
  average: { speed: number; direction: number } | null;
}

/** One full turn of a climb. */
export interface CircleStat {
  /** Index of the first fix of the turn. */
  start: number;
  /** Index of the last fix of the turn. It is also the first fix of the next turn. */
  end: number;
  /** Seconds. */
  duration: number;
  /** The turn direction. */
  direction: 'left' | 'right';
  /** Average climb in m/s. */
  climb: number;
  /** Airspeed in m/s from the circle fit. Null when the turn gave no clean fit. */
  airspeed: number | null;
  /** Radius in metres, from the airspeed and the duration. Null without an airspeed. */
  radius: number | null;
  /** Bank angle in degrees, from the airspeed and the duration. Null without an airspeed. */
  bank: number | null;
  /**
   * How far the centre moved toward the strongest lift of the turn before, with the wind drift taken out.
   * -1..1, 1 is a full move onto it. Null for the first turn of a climb.
   */
  centring: number | null;
}

/** The turns of every climb of a flight, and a summary of left against right turns. */
export interface FlightCircling {
  /** The turns of each climb. All climbs count, not only the ones that pass the thermal filter. */
  thermals: {
    /** Index of the first fix of the climb. */
    start: number;
    /** Index of the last fix of the climb. */
    end: number;
    /** The full turns of the climb, in time order. A part turn at the end is left out. */
    circles: CircleStat[];
  }[];
  /** Left against right turns over all climbs. */
  summary: {
    /** Share of the turning time in left turns, 0..1. */
    leftShare: number;
    /** Share of the turning time in right turns, 0..1. */
    rightShare: number;
    /** Average climb in m/s of the left turns, weighted by time. Null without left turns. */
    leftClimb: number | null;
    /** Average climb in m/s of the right turns, weighted by time. Null without right turns. */
    rightClimb: number | null;
    /** Average bank angle in degrees. Null without a clean fit. */
    avgBank: number | null;
    /** Average radius in metres. Null without a clean fit. */
    avgRadius: number | null;
  };
}

/** Safety figures of a flight. The values come from GPS only and are a guide. Times are in ms on the studio clock. */
export interface SafetyMargins {
  /** Lowest height above ground in flight, without the first and last 3 minutes. Null for a short flight. */
  lowest: {
    /** Metres above ground. */
    agl: number;
    /** When, in ms on the studio clock. */
    t: number;
  } | null;
  /** Climbs that started below 300 m above ground and gained more than 300 m. */
  lowSaves: {
    /** Start of the climb, in ms on the studio clock. */
    t: number;
    /** Metres above ground at the start of the climb. */
    startAgl: number;
    /** Metres gained in the climb. */
    gain: number;
  }[];
  /**
   * Seconds below 300 m above ground over a slope of at least 15 degrees that faces downwind, with at least 2 m/s
   * of wind. Null without a wind estimate or slope data.
   */
  leeTime: number | null;
  /** The strongest wind sample. Null without a wind estimate. */
  strongestWind: {
    /** m/s. */
    speed: number;
    /** Degrees 0..360 that the wind comes from. */
    direction: number;
    /** Middle of the circle, in ms on the studio clock. */
    t: number;
  } | null;
}

/** Events of `AnalysisService.on`. */
export type AnalysisEvent =
  /** Flights changed or ground heights arrived. Stats and transitions may therefore differ. */
  'changed';

/**
 * Service `updraft/flight-analysis@1`. The studio provides it while it is open. The planner does not.
 * Lookups use the flight id. An unknown id returns null. The results are objects of the studio. They are read only.
 */
export interface AnalysisService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe, so draw once yourself. Returns a function that stops the subscription. Inside a plugin, every
   * subscription made through a service from `ctx.use` also stops when the plugin unmounts. An unknown event
   * throws `Unknown event "x" of updraft/flight-analysis@1.`.
   */
  on(event: AnalysisEvent, fn: () => void): () => void;
  /** Duration, distances, altitudes, max climb and sink, glide ratio and phase shares of the flight. */
  stats(id: string): FlightStats | null;
  /**
   * Time per phase, average climb against the best climb, and glide against overall speed.
   * The best climb is the best average climb of any thermal of all loaded flights.
   * Thermals are the ones that pass the thermal filter.
   */
  efficiency(id: string): FlightEfficiency | null;
  /**
   * Summary of the glides between climbs, with altitudes in `'msl'` or `'agl'`.
   * AGL values are null until the ground heights load. Hold `ctx.need('ground')` while you ask for them.
   */
  transitions(id: string, ref: AltRef): TransitionSummary | null;
  /** Wind from the drift of the thermal circles, with a profile in height bands. All thermals count, not only filtered ones. */
  wind(id: string): FlightWind | null;
  /** The turns of every climb, with radius, bank, direction, climb and centring, plus a left against right summary. */
  circling(id: string): FlightCircling | null;
  /**
   * Lowest point, low saves, lee side time and strongest wind. Null until the ground heights load.
   * Hold `ctx.need('ground')` while you ask for it.
   */
  safety(id: string): SafetyMargins | null;
}

/** Events of `PlanService.on`. */
export type PlanEvent =
  /** The route changed. It fires once a dragged point is dropped, not during the drag. */
  | 'route'
  /** The route of `draft()` changed: during a point drag, on the drop and whenever `route` fires. */
  | 'draft'
  /** The user selected a route point on the map, also the same one again, or none. */
  | 'select'
  /** The planned speed changed. */
  | 'speed'
  /** The planned date changed. */
  | 'date'
  /** The user changed the display units. */
  | 'units'
  /** The XC scoring league changed. */
  | 'league';

/** A point of a planned route. */
export interface RoutePoint {
  /** Latitude in degrees, -90 to 90. */
  lat: number;
  /** Longitude in degrees, -180 to 180. */
  lon: number;
  /**
   * True when the leg that ends at this point is walked. Absent on a flown leg. The first point never has it. When
   * you pass a route in, a point without `walk` keeps the flag of a leg with the same start and end, and a new leg
   * is flown. Pass `false` to make a leg flown.
   */
  walk?: boolean;
}

/**
 * Service `updraft/plan@1`. The planner provides it while it is open. The studio does not.
 * You read everything through functions, so it is always current.
 */
export interface PlanService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe, so draw once yourself. Returns a function that stops the subscription. Inside a plugin, every
   * subscription made through a service from `ctx.use` also stops when the plugin unmounts. An unknown event
   * throws `Unknown event "x" of updraft/plan@1.`.
   */
  on(event: PlanEvent, fn: () => void): () => void;
  /** The route. The same frozen array until the route changes. */
  points(): readonly Readonly<RoutePoint>[];
  /**
   * The route as the map shows it. While the user drags a point, it has the point at the pointer. Otherwise it is
   * `points()`. Use it for a preview that follows the drag. The drag is not in the undo history until the drop.
   */
  draft(): readonly Readonly<RoutePoint>[];
  /** Index in `points()` of the route point the user selected on the map, or null. */
  selected(): number | null;
  /** Route length in m. */
  distance(): number;
  /** Planned speed in km/h. */
  speed(): number;
  /** Planned day as `YYYY-MM-DD`, or an empty string when the plan has none. */
  date(): string;
  /** The same frozen object until the user changes units. */
  units(): Readonly<Units>;
  /**
   * Replaces the whole route. The user can undo it in the planner as one step. An empty array clears the route.
   * It throws when the argument is not an array or has more than 100 points. It also throws when a point lacks
   * a finite `lat` in [-90, 90] or a finite `lon` in [-180, 180], or has a `walk` that is not a boolean. The function
   * copies the points.
   * @write
   */
  setRoute(points: readonly RoutePoint[]): void;
  /** Id of the active XC scoring league. Plugin leagues are `<plugin id>:<league id>`. The id is `XContest` when the chosen league was removed. */
  league(): string;
  /** The leagues the user can pick. The same frozen array until the list changes. */
  leagues(): readonly Readonly<{ id: string; label: string }>[];
  /**
   * Switches the XC league for the whole app. It is a global preference. An unknown id throws `Unknown league "x".`.
   * @write
   */
  setLeague(id: string): void;
}

/** Events of `MapService.on`. */
export type MapEvent =
  /** The map moved, zoomed or changed size. Positions from `project` changed. */
  | 'view'
  /** The user clicked the map. Read the place with `lastClick`. The planner also handles the click as usual, unless a plugin holds `claimClicks`. */
  | 'click'
  /** The pointer moved over the map or left it. Read the place with `pointer`. */
  | 'move';

/** A GeoJSON geometry. Coordinates are `[lon, lat]` like in GeoJSON. */
export interface MapGeometry {
  /** The geometry type. */
  type: 'Point' | 'MultiPoint' | 'LineString' | 'MultiLineString' | 'Polygon' | 'MultiPolygon';
  /** The coordinates, nested as GeoJSON says for the type. */
  coordinates: number[] | number[][] | number[][][] | number[][][][];
}

/** A GeoJSON feature. */
export interface MapFeature {
  /** Always `'Feature'`. */
  type: 'Feature';
  /** The shape. */
  geometry: MapGeometry;
}

/** GeoJSON data for a map layer: a feature or a feature collection. */
export interface MapData {
  /** `'Feature'` or `'FeatureCollection'`. */
  type: 'Feature' | 'FeatureCollection';
  /** The shape of a feature. */
  geometry?: MapGeometry;
  /** The features of a collection. */
  features?: MapFeature[];
}

/** How a layer looks. Lines and polygon outlines use `color`, `width`, `opacity` and `dash`. Polygons are filled when `fill` is set. Points are circles. */
export interface MapLayerStyle {
  /** CSS colour of lines, outlines and points. Default `#ffd400`. */
  color?: string;
  /** Line width in px, 0 to 20. Default 2. */
  width?: number;
  /** Opacity of lines and points, 0 to 1. Default 1. */
  opacity?: number;
  /** Dash pattern in line widths, for example `[2, 2]`. */
  dash?: number[];
  /** CSS colour of the polygon fill. No fill without it. */
  fill?: string;
  /** Opacity of the fill, 0 to 1. Default 0.2. */
  fillOpacity?: number;
  /** Radius of points in px, 1 to 30. Default 4. */
  radius?: number;
}

/**
 * Service `updraft/map@1`. The 2D map of the planner. The planner provides it while it is open. The studio does not.
 * Layers are drawn under the route. Each plugin has its own layer ids, and its layers go away when it unmounts.
 */
export interface MapService {
  /**
   * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe, so draw once yourself. Returns a function that stops the subscription. Inside a plugin, every
   * subscription made through a service from `ctx.use` also stops when the plugin unmounts. An unknown event
   * throws `Unknown event "x" of updraft/map@1.`.
   */
  on(event: MapEvent, fn: () => void): () => void;
  /**
   * Adds the layer `id` or replaces its data and style. It throws when `id` is not 1 to 80 characters, when
   * `data` is not a GeoJSON feature or feature collection, when `data` has more than 50000 positions, or when the
   * plugin already has 50 layers. Layers set before the map loads appear when it is ready.
   */
  setLayer(id: string, data: MapData, style?: MapLayerStyle): void;
  /**
   * Takes over map clicks, for example for a pick mode. While a claim is held, a click adds no route point and
   * moves no other planner state. `click` still fires. Returns a function that gives the clicks back. Inside a
   * plugin the claim also ends when the plugin unmounts.
   */
  claimClicks(): () => void;
  /** Removes the layer `id`. An unknown id does nothing. */
  removeLayer(id: string): void;
  /** Pixel position on the map of a place. `x` and `y` count from the top left corner of the map. Null until the map loads. */
  project(at: { lat: number; lon: number }): { x: number; y: number } | null;
  /** The place at a pixel position of the map. Null until the map loads. */
  unproject(at: { x: number; y: number }): { lat: number; lon: number } | null;
  /** The place of the last click on the map. Null before the first click. */
  lastClick(): { lat: number; lon: number } | null;
  /** The place under the pointer. Null when the pointer is not over the map. */
  pointer(): { lat: number; lon: number } | null;
}

/** A height limit of an airspace. */
export interface AirspaceLimit {
  /** Metres. Above the ground for `GND`, above sea level for `MSL`, pressure altitude for `STD`. */
  value: number;
  /** `'GND'`, `'MSL'` or `'STD'` (a flight level). */
  ref: 'GND' | 'MSL' | 'STD';
}

/** One airspace. */
export interface Airspace {
  /** Name as the source gives it. */
  name: string;
  /** ICAO class `A` to `G`, or `other`. */
  class: string;
  /** CSS colour the app draws it in. */
  color: string;
  /** Floor. */
  lower: AirspaceLimit;
  /** Ceiling. */
  upper: AirspaceLimit;
  /** Polygons as rings of `[lon, lat]`. The first ring of a polygon is its outline, the others are holes. */
  polygons: number[][][][];
}

/** Events of `AirspaceService.on`. */
export type AirspaceEvent =
  /** The user changed which airspaces are shown, the openAIP key, or the own OpenAir files. */
  'change';

/**
 * Service `updraft/airspace@1`. The airspaces the user shows: openAIP when a key is set and own OpenAir files.
 * The app provides it on every page.
 */
export interface AirspaceService {
  /**
   * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Returns a
   * function that stops the subscription. Inside a plugin, every subscription made through a service from
   * `ctx.use` also stops when the plugin unmounts. An unknown event throws `Unknown event "x" of updraft/airspace@1.`.
   */
  on(event: AirspaceEvent, fn: () => void): () => void;
  /**
   * The shown airspaces that touch the box `[west, south, east, north]` in degrees, with the same class and floor
   * filter as the map. Flight information regions are left out. It throws when a side of the box is more than
   * 3 degrees. The promise rejects when the openAIP tiles cannot load.
   */
  features(bbox: readonly number[]): Promise<Airspace[]>;
  /**
   * Height in m MSL of a limit over ground that is `ground` m MSL. Flight levels use `qnh`, the sea level pressure in
   * hPa. Without it, or outside 900 to 1100 hPa, they use the standard pressure of 1013.25 hPa.
   */
  height(limit: AirspaceLimit, ground: number, qnh?: number): number;
}

/** Glider and air of the Glide panel. SI units. */
export interface GlideInputs {
  /** Start height in m MSL. */
  altitude: number;
  /** Still air glide ratio. */
  ld: number;
  /** Trim airspeed in m/s. */
  airspeed: number;
  /** Wind speed in m/s. */
  windSpeed: number;
  /** Direction the wind blows from, degrees. */
  windFrom: number;
  /** Height to keep above the ground in m. */
  margin: number;
}

/** Events of `GlideService.on`. */
export type GlideEvent =
  /** The inputs or the chosen glider changed. */
  'change';

/** Service `updraft/glide@1`. The glide settings of the planner. The planner provides it while it is open. */
export interface GlideService {
  /**
   * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Returns a
   * function that stops the subscription. Inside a plugin, every subscription made through a service from
   * `ctx.use` also stops when the plugin unmounts. An unknown event throws `Unknown event "x" of updraft/glide@1.`.
   */
  on(event: GlideEvent, fn: () => void): () => void;
  /** The same frozen object until the inputs change. */
  inputs(): Readonly<GlideInputs>;
  /**
   * Metres over the ground per metre of height on a track in degrees (0 is north), with the wind and, when the
   * user picked a glider, its polar. 0 when the track cannot be flown.
   */
  ratio(track: number): number;
}

/** Events of `PlansService.on`. */
export type PlansEvent =
  /** Saved plans were added, changed or removed. */
  | 'list'
  /** Another plan was opened or closed, or the unsaved state of the open plan changed. */
  | 'open';

/** A saved planner plan. A frozen copy. */
export interface SavedPlanInfo {
  /** Plan id. */
  id: string;
  /** Name of the plan. */
  name: string;
  /** The route. */
  points: readonly Readonly<RoutePoint>[];
  /** Planned speed in km/h. */
  speed: number;
  /** Id of the XC scoring league. */
  league: string;
  /** The glide inputs of the plan in SI units. Altitude and margin are in metres, airspeed and wind speed in m/s, `ld` is the glide ratio and `windFrom` is the direction the wind blows from, in degrees. */
  glide: Readonly<{
    altitude: number;
    ld: number;
    airspeed: number;
    windSpeed: number;
    windFrom: number;
    margin: number;
  }>;
  /** The reach start point of the glide panel. Null when there is none. */
  start: Readonly<{ lat: number; lon: number }> | null;
  /** Free text note. */
  note: string;
  /** Planned flight date, ISO 8601 (YYYY-MM-DD). Empty when not set. */
  date: string;
  /** Time of creation in epoch milliseconds. */
  createdAt: number;
  /** Time of the last change in epoch milliseconds. */
  updatedAt: number;
}

/** The values of a new or changed saved plan. */
export interface PlanInput {
  /** Name of the plan, at most 200 characters. An empty name on `create` becomes "Plan YYYY-MM-DD" with the date of today. */
  name: string;
  /** The route, at most 100 points. Each point needs a finite `lat` in [-90, 90] and a finite `lon` in [-180, 180]. */
  points: readonly RoutePoint[];
  /** Planned speed in km/h. Must be finite and more than 0. The default is the current planner speed. */
  speed?: number;
  /** Free text note. The default is empty. */
  note?: string;
  /** Planned flight date as `YYYY-MM-DD`, or an empty string for none. The default is empty. */
  date?: string;
}

/**
 * Service `updraft/plans@1`. The saved plans of this browser. The planner provides it while it is open. The studio does not.
 * Plans sync to the server of the user like other data. Results are frozen copies.
 */
export interface PlansService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe, so draw once yourself. Returns a function that stops the subscription. Inside a plugin, every
   * subscription made through a service from `ctx.use` also stops when the plugin unmounts. An unknown event
   * throws `Unknown event "x" of updraft/plans@1.`.
   */
  on(event: PlansEvent, fn: () => void): () => void;
  /** All saved plans, most recently changed first. */
  list(): Promise<readonly SavedPlanInfo[]>;
  /** One saved plan by id, or null when there is none. */
  get(id: string): Promise<SavedPlanInfo | null>;
  /** Id of the plan that is open in the planner. Null when the planner shows a draft. */
  current(): string | null;
  /** True when the open plan has unsaved changes. A draft is never dirty. */
  dirty(): boolean;
  /**
   * Stores a new plan and resolves to its id. It does not open the plan.
   * The league, glide inputs and reach start point come from the planner now.
   * It rejects when `input` is not an object, `points` is not an array or has more than 100 points,
   * a point lacks a finite `lat` in [-90, 90] or a finite `lon` in [-180, 180], a `walk` is not a boolean,
   * `name` is not a string or has more than 200 characters, `speed` is not a finite number more than 0,
   * `note` is not a string, or `date` is not an empty string or `YYYY-MM-DD`.
   * @write
   */
  create(input: PlanInput): Promise<string>;
  /**
   * Changes the given fields of a saved plan. The input rules are the same as for `create`.
   * An unknown id rejects with `Unknown plan "x".`.
   * When the plan is open in the planner, the planner shows the new values.
   * The planner keeps the unsaved state: a plan with no other unsaved changes stays saved.
   * @write
   */
  update(id: string, patch: Partial<PlanInput>): Promise<void>;
  /**
   * Opens a saved plan in the planner. An unknown id rejects with `Unknown plan "x".`.
   * When the open plan has unsaved changes, the app asks the user first.
   * It rejects with `The user kept the unsaved changes.` when the user says no.
   * @write
   */
  open(id: string): Promise<void>;
  /**
   * Saves the planner like the Save button and resolves to the plan id.
   * It stores a new plan when none is open. It rejects with `The route is empty.` when the route has no points.
   * @write
   */
  save(): Promise<string>;
  /**
   * Deletes a saved plan. The app always asks the user first.
   * It rejects with `The user did not delete the plan.` when the user says no.
   * An unknown id rejects with `Unknown plan "x".`.
   * The route of a deleted open plan stays in the planner as a draft.
   * @write
   */
  delete(id: string): Promise<void>;
}

/** One track point. */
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

/** A parsed flight with its track. */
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
}

/** A logbook entry without its track, for listings. */
export interface FlightSummary {
  /** Flight id. */
  id: string;
  /** Name of the file or source the flight came from. Empty for a manual entry. */
  sourceName: string;
  /** Pilot name. */
  pilot: string;
  /** Glider, if known. */
  glider: string | null;
  /** Launch site, if known. */
  site: string | null;
  /** Flight date, ISO 8601 (YYYY-MM-DD). */
  date: string;
  /** Number of track points, 0 for a manual entry. */
  fixCount: number;
  /** Time of the first fix in epoch ms. For a manual entry, noon of the date. */
  startTime: number;
  /** Time of the last fix in epoch ms. */
  endTime: number;
  /** Free text notes. */
  notes?: string;
  /** Highest fix altitude in metres. */
  maxAlt?: number;
  /** Track length in km. */
  trackKm?: number;
  /** False for an entry that the user logged by hand. A flight from another device has `hasTrack` true before the app downloads its track. */
  hasTrack: boolean;
  /** Logged by hand, with no stored track. It is the same as `hasTrack` false. */
  manual?: true;
  /** Ids of the clubs of the server this entry is shared with. */
  clubs?: string[];
  /** Club members may download the original file. Off when missing. */
  allowOriginal?: boolean;
  /** `public` lists the flight for everyone on a server with the discover feature. Private when missing. */
  visibility?: 'public';
  /** Free labels of the entry, at most 32 characters each. */
  tags?: string[];
}

/** A flight logged by hand, without a track. */
export interface ManualEntry {
  /** An existing id replaces that entry. Omit it for a new entry. */
  id?: string;
  /** Flight date, ISO 8601 (YYYY-MM-DD). */
  date: string;
  /** Pilot name. */
  pilot: string;
  /** Glider, if known. */
  glider: string | null;
  /** Launch site, if known. */
  site: string | null;
  /** Airtime in minutes. */
  durationMin: number;
  /** Free text notes. */
  notes: string;
}

/** The fields of a logbook entry that can be changed. A field that is left out stays as it is. */
export interface MetaPatch {
  /** Flight date, ISO 8601 (YYYY-MM-DD). A value that is not a date is ignored. */
  date?: string;
  /** Pilot name. */
  pilot?: string;
  /** Glider, null clears it. */
  glider?: string | null;
  /** Launch site, null clears it. */
  site?: string | null;
  /** Free text notes. */
  notes?: string;
  /** Ids of the clubs to share the entry with. An empty list stops sharing. */
  clubs?: string[];
  /** Lets club members download the original file. */
  allowOriginal?: boolean;
  /** `public` lists the entry for everyone on a server with the discover feature, `private` removes it again. */
  visibility?: 'private' | 'public';
  /** Free labels, trimmed to 32 characters. Empty labels and case-insensitive duplicates are dropped. An empty list removes the labels. */
  tags?: string[];
}

/** Events of `FlightsService.on`. */
export type FlightsEvent =
  /** The logbook changed. A flight or manual entry was saved, edited, deleted, imported or restored, or a sync pulled changes. It also fires for other local writes that sync, such as camera paths. */
  'changed';

/**
 * Service `updraft/flights@1`. The logbook that this browser stores. The app provides it on every page.
 * Listings carry no track points. Read them with `track`.
 */
export interface FlightsService {
  /**
   * * Calls `fn` after the named event fires. `fn` gets no payload. Read the current values through the
   * functions of this service. It does not fire for the state at the time you subscribe. Returns a function that
   * stops the subscription. Inside a plugin, every subscription made through a service from `ctx.use` also stops
   * when the plugin unmounts. An unknown event throws `Unknown event "x" of updraft/flights@1.`.
   */
  on(event: FlightsEvent, fn: () => void): () => void;
  /** All entries, manual ones included, newest first. */
  list(): Promise<readonly FlightSummary[]>;
  /** One entry by id, or null when there is none. */
  get(id: string): Promise<FlightSummary | null>;
  /** The track points of a flight, sorted by time. The app downloads them from the server when this device has none yet. The result is null for a manual entry, for an unknown id, or when the download fails. */
  track(id: string): Promise<readonly Fix[] | null>;
  /**
   * Stores a flight, or replaces the one with the same id. Resolves to the flight id.
   * Rejects when the flight has no fixes.
   * With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first.
   * @write
   */
  save(flight: Flight): Promise<string>;
  /**
   * Stores a manual entry, or replaces the one with the same `id`. Resolves to the entry id.
   * With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first.
   * @write
   */
  saveManual(entry: ManualEntry): Promise<string>;
  /**
   * Changes the pilot, glider, site or notes of an entry. An unknown id does nothing.
   * With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first.
   * @write
   */
  updateMeta(id: string, patch: MetaPatch): Promise<void>;
  /**
   * Deletes a flight or manual entry with its cached scores. An unknown id does nothing.
   * With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first.
   * @write
   */
  delete(id: string): Promise<void>;
}

/** Events of `PrefsService.on`. */
export type PrefsEvent =
  /** The user or a plugin changed the display units. */
  | 'units'
  /** The altitude reference changed. */
  | 'altRef'
  /** The scoring league changed. */
  | 'league'
  /** The thermal columns or labels were switched on or off. */
  | 'thermals';

/**
 * Service `updraft/prefs@1`. The personal preferences of the user. This browser keeps them. The app provides them on every page.
 * The ion token and API keys are not part of it.
 */
export interface PrefsService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe. Returns a function that stops the subscription. Inside a plugin, every subscription made through
   * a service from `ctx.use` also stops when the plugin unmounts. An unknown event throws `Unknown event "x" of
   * updraft/prefs@1.`.
   */
  on(event: PrefsEvent, fn: () => void): () => void;
  /** The display units. The same frozen object until they change. */
  units(): Readonly<Units>;
  /**
   * Sets the display units. Throws `Invalid units.` when a field is not one of its allowed values.
   * @write
   */
  setUnits(units: Units): void;
  /** The altitude reference. */
  altRef(): AltRef;
  /**
   * Sets the altitude reference. Throws `Invalid altitude reference.` for any value other than `msl` or `agl`.
   * @write
   */
  setAltRef(ref: AltRef): void;
  /** Id of the active XC scoring league. The id is `XContest` when the chosen league was removed. */
  league(): string;
  /**
   * Switches the XC league for the whole app. An unknown id throws `Unknown league "x".`.
   * @write
   */
  setLeague(id: string): void;
  /** Whether the thermal columns are drawn in the 3D view. */
  thermalColumns(): boolean;
  /** Whether the thermal labels are drawn in the 3D view. */
  thermalLabels(): boolean;
  /**
   * Shows or hides the thermal columns and labels. A value that is left out stays as it is.
   * Throws `Thermal switches must be true or false.` for a value that is not a boolean.
   * @write
   */
  setThermals(prefs: { columns?: boolean; labels?: boolean }): void;
}

/** Events of `SyncService.on`. */
export type SyncEvent =
  /** The status changed. The user signed in or out, a server was chosen or forgotten, or a sync started or ended. */
  'status';

/** The state of the sync with a server. */
export interface SyncInfo {
  /** Whether the user is signed in to a server. */
  signedIn: boolean;
  /** Address of the chosen server, or null when none is chosen. */
  url: string | null;
  /** Time of the last finished sync in epoch ms, or null when none ran yet. */
  lastSyncAt: number | null;
  /** Whether a sync is running right now. */
  busy: boolean;
}

/** The ground under one point of a line. */
export interface TerrainSample {
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
  /** Distance from the start of the line in m. */
  distance: number;
  /** Ground height in m MSL. */
  height: number;
}

/**
 * Service `updraft/terrain@1`. Ground heights from the open terrain tiles of the app, about 10 m per pixel in the Alps.
 * The app provides it on every page. Methods return promises that reject when the tiles cannot load.
 */
export interface TerrainService {
  /**
   * Ground height in m MSL under each point, in the same order. It throws for more than 2000 points, for points
   * that cover more than 128 terrain tiles (a tile is about 3.5 km wide in the Alps), or for a point
   * without a finite `lat` in [-85, 85] and `lon` in [-180, 180).
   */
  heights(points: readonly { lat: number; lon: number }[]): Promise<number[]>;
  /**
   * The ground along the straight line from `a` to `b`, every `step` m (default 50, at least 10), both ends included.
   * At most 500 samples, so long lines get a wider step. It throws when the samples cover more than 128 terrain tiles.
   */
  profile(a: { lat: number; lon: number }, b: { lat: number; lon: number }, step?: number): Promise<TerrainSample[]>;
}

/**
 * Service `updraft/sync@1`. The sync of the logbook with a server. The app provides it on every page.
 * Only the user signs in or out.
 */
export interface SyncService {
  /**
   * * Calls `fn` after the named event fires, at most once per animation frame. `fn` gets no payload. Read the
   * current values through the functions of this service. It does not fire for the state at the time you
   * subscribe. Returns a function that stops the subscription. Inside a plugin, every subscription made through
   * a service from `ctx.use` also stops when the plugin unmounts. An unknown event throws `Unknown event "x" of
   * updraft/sync@1.`.
   */
  on(event: SyncEvent, fn: () => void): () => void;
  /** The current sync state. A new object on every call. */
  status(): SyncInfo;
  /**
   * Pulls the changes of the server now. It resolves when the pull ends. It also resolves when nothing ran, because the user is not signed in or a sync just ran.
   * Failures show in the sync panel of the app. They never reject.
   * @write
   */
  syncNow(): Promise<void>;
}
