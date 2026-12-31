# Features

This page lists what updraft can do today, grouped by area. [help.md](help.md) is a short guide to use the app.

## Start page

- The page has a top bar across the full width. It shows the logo, the page title, the language menu, the help link and the fullscreen button. Below it are two columns. A sticky sidebar with the navigation is on the left. The full logbook is on the right. The logbook is the start page. There is no separate logbook route.
- The sidebar has these entries: Studio (opens the last saved flight, disabled while there is none), Converter and XC planner.
- On narrow screens (800 px and below) the top bar sits next to the menu button and the sidebar is a navigation drawer. To close it, use the menu button, swipe it away, tap outside, press Escape or use the close button.
- Pages fade into each other when you navigate. This does not happen when the user asks for reduced motion.
- Demo flights let you try the app without your own files.

## Import and formats

- Drag and drop one or more files: IGC, GPX, KML (`gx:Track`), FIT, CompeGPS TRK, FlySight CSV or GeoJSON.
- Open from URL: a field on the start page and in the Add pilot picker loads a track from an `http` or `https` link. The studio also accepts a repeatable `?track=<url>` parameter, for example `/studio?track=https://example.com/flight.igc`. The app imports the track like a dropped file, then replaces the address with the normal studio link. The host must allow cross-origin requests (CORS). If it does not, the app shows a hint to download the file and drop it.
- If a file has no known extension, the app reads its first bytes to find the format. This works for bundled formats only.
- The app stores flights in the browser (IndexedDB). It opens several files from the same day together.
- Converter (`/convert`): write any imported track as IGC (unsigned), GPX, KML or GeoJSON. Write one file or all files at once. You can also save the tracks to the logbook.

## Studio

- The studio and the planner share one top bar. It has the logo and page title, page buttons, and at the right end the language menu, a help link and the full screen button.
- The 3D view uses CesiumJS. The 2D map uses MapLibre. A split view shows both. You can resize and collapse the panels. The browser keeps the sizes.
- Dockable panels: pilots, climbs, XC, stats, export, scene, track, settings, altitude chart and timeline. They sit in a left, right or bottom dock.
  - Drag a panel by its grip into any dock, also an empty one. Or move it from its actions menu (the keyboard alternative).
  - Hide a panel. Bring it back from the toolbar Panels button.
  - The altitude chart and timeline stay in the bottom dock.
  - The app does not load hidden panels. Hidden panels do no work. XC scoring and ground heights run only while a panel or an export needs them.
  - Click the title of a side panel to collapse it to its header.
  - XC and Settings start hidden. Turn them on from the Panels menu.
  - The browser keeps the layout.
- Plugin panels: add your own panel from the Panels menu. Use the URL of a plain JavaScript module.
  - The app loads a plugin only while its panel is shown.
  - A plugin gets read access to the flights, the playback time and the 3D viewer. It can draw an overlay over the views.
  - A plugin runs with full access to the page. Add only plugins that you trust.
  - The browser keeps the plugins. A plugin works offline after you add it. The file must be served with CORS and must be reachable when you add it.
  - A plugin can also draw into image and video exports. Each plugin gets its own checkbox in the export dialogs.
  - Authors find the details in [plugins/README.md](plugins/README.md).
- Task panel: load an XCTrack task from a saved plan, an `.xctsk` file or a QR code. The studio draws the cylinders in 2D and 3D, marks the start, end of speed section and goal, and shows the shortest route through the cylinders as a dashed line with its distance. The timeline marks the start gates and the goal deadline. The planner Task panel has a "Fly in studio" button. The browser keeps the task. The results table scores each pilot with unofficial GAP points for paragliding (FAI Section 7F 2026), with editable parameters and the day quality in the Task panel.
- Leaderboard panel: ranks the pilots at the playback time with status, next point, way to the next cylinder, way to the goal and running speed section time. "Follow leader" selects the leader for the camera, with a 10 second hysteresis.
- Several pilots share one clock, with live markers, trail and pilot names.
- Player: play and pause, 1× to 200× speed, scrubbing, jump to the next thermal and keyboard control.
- Timeline like a video editor: one clip per pilot. Drag clips to shift them in time with snapping. Use Ctrl+wheel to zoom. Quick alignment: real time, same day (keeps time of day) or aligned takeoffs. It works for flights from different days.
- Altitude chart for all pilots, with phase bands of the selected pilot. Click or drag to seek. A switch shows altitude, height above ground, ground speed, vario, glide ratio, total energy (altitude plus speed squared over 2g) or wind (speed over time with direction arrows, from the thermal circles, per visible pilot). An optional second value draws as a thin dashed line against its own axis on the right. Each axis auto-ranges or takes a typed min and max per value, kept in this browser. The hover lists all values of the selected pilot at that time, and the wind of each visible pilot when the chart shows wind. The Export menu saves the visible window as PNG and all values of the selected pilot as CSV, in your units. The choices stay in this browser. In altitude (MSL) the chart fills the ground under the selected pilot. The mouse wheel zooms the time axis, double-click resets it, and the window follows the playhead.
- Pilot list with altitude and height above ground (AGL).
- Add pilots without a switch of page. The "Add pilot" button opens a picker over the logbook (filter, multi-select, import files). You can also drop track files anywhere on the page.
- Track colour by vario, altitude, height above ground, ground speed, glide ratio, flight phase, climb and transition, or pilot. You can pick any pilot colour. Glide ratio uses a 20 s window over straight flight only (glides and straight parts of searching), circling, turns and climbs are grey. A colour legend shows the scale in your units in 2D and 3D, and it is an optional part of PNG and MP4 exports. The scale is automatic (2nd to 98th percentile of the visible flights) or a fixed range you type, kept per mode in this browser.
- Track style: solid, outline, dashed, curtain (3D wall down to the ground) or glow. Width 1 to 10 px. Smoothing (on by default).
- Scene panel with the view toggles: pilot names, height exaggeration 1× to 3×, sun lighting at the recorded time, thermal columns and labels, and optional wind arrows at each climb in 2D and 3D (length scales with the speed, points where the wind blows to). **Show wing** draws a 3D paraglider or hang glider at each visible pilot, 1× to 20× its real size. It takes the colours and pattern of the glider profile that matches the flight's glider name, else the pilot colour. It follows the track and pitches with the flight path. The bank is taken from the turn rate and speed, smoothed, and turns about the canopy. A standing pilot keeps the last heading. Club glider designs replace the colours, and their text uses bundled fonts (Sora, Barlow Condensed, Caveat, Anton). PNG and video exports include it. A full screen button is in the top bar.
- Terrain: free AWS Terrain Tiles, Cesium World Terrain with your own ion token, or flat. The app shifts each track so that takeoff is on the ground (at most ±150 m).
- Base maps in 3D and 2D: satellite (Esri), topo (OpenTopoMap), OSM with hillshade, or the national topo maps of France (IGN Plan IGN v2) and Spain (IGN España MTN).
- Thermals and skyways from thermal.kk7.ch, in 2D, 3D and the planner. Filter by season and time of day. Set the opacity of each layer.
- Airspaces from openAIP with your own free key, filtered by class and floor. Click for details in 2D. 3D shows translucent volumes. The altitude chart shows the airspaces the selected pilot flies through as boxes from floor to ceiling, and lists them on hover. Own OpenAir airspaces show there too, in the file colour. AGL limits follow the terrain and flight levels use the QNH of the flight day from Open-Meteo.
- Own airspace files in the OpenAir format (`.txt`, `.air`), added by the file button or by drag and drop in the Airspace panel. Each file has its own visibility, colour and delete button, and works without an openAIP key. They show in 2D (studio and planner) and in 3D. The files stay in this browser (IndexedDB) and are part of a backup. Lines that the parser cannot read are listed per file, the rest of the file still loads.
- Violation check in the studio: the Airspace panel lists where the selected flight was inside an airspace volume (between floor and ceiling), with time, altitude and limits. Select an entry to jump to that time. The chart marks the spans in red. It is a guide only, because it uses GPS altitude and a model QNH.
- The URL holds the studio view (flights, layout, track style, filters, alignment). A link restores the view in the same browser.
- A staged load screen shows while the studio opens.
- Undo and redo cover the scene settings, camera keys, XC league, export range, panel layout and selected pilot. Use the top bar buttons or Ctrl+Z and Ctrl+Shift+Z. Playback is not part of it.

## Camera

- Modes: follow (smoothed chase cam), cockpit, orbit, free and keys.
- Keys mode: heading, pitch and range each have a lane in the timeline. You can add, move, copy, paste and delete keys. The interpolation is auto, linear, hold or ease.
- "Capture view" keys the current 3D camera at the playhead.
- "Auto" builds a shot list from the flight phases (establishing shot, chase on glides, orbits in thermals, pull-back). The key density is low, mid or high.
- The browser keeps the keys for each set of flights.

## Flight analysis

- Phases: thermalling, gliding and searching, with the time share of each phase.
- Thermal list with gain, average climb, duration and top altitude. The colour of a thermal shows the climb strength.
- Thermal filter by minimum gain and minimum average climb. The filter applies to the list, the map, the timeline and "next thermal".
- Transitions between the remaining thermals (launch, glide, final glide) with distance, altitude loss, glide ratio and speed.
- Stats: distance, takeoff and landing, altitudes, max climb and sink, glide ratio, speed made good, average leave and arrival altitude of climbs and lowest arrival.
- Transition altitudes in MSL or AGL.
- Efficiency panel: one column per pilot with the time per phase, average climb against the best climb of the day, the best lift passed on a straight glide without circling, glide speed against overall speed and the time lost climbing and searching. The Thermals list shows each climb as a share of the best climb.

## XC scoring

- Own XC panel in the studio: league, type (free distance, flat triangle, FAI triangle, out and return), distance, multiplier and points.
- Leagues: XContest, FFVL, FAI (also with cylinders and two out-and-return variants) and UK XC League.
- A points list shows when several pilots are loaded. The scored route shows in 2D and 3D, with the closing circle for triangles.
- "Make route" turns a flight into 1 to 30 turnpoints and opens them in the planner.

## Route planner

- `/plan`: click the map to add points. Drag a point to move it. Click a leg midpoint to insert a point. Undo, redo and clear are available.
- Total distance and distance per leg, XC score per league, and a duration estimate from a speed in km/h.
- Walk legs for hike and fly: "Walk to here" marks the leg that ends at the selected point. The map draws it dashed. For servers that announce `FEATURE_PATH_NETWORK` it follows the fastest path of OpenStreetMap between its ends, else it is a straight line. The path is computed in the browser and is not saved with the plan. The Legs panel shows its walking time, ascent and descent, and the totals. Walking speeds are editable and kept in this browser. The time follows DIN 33466. The duration estimate uses it, the route profile checks no glide on the leg, and XC scoring is unchanged. Saved plans, sync, backup, `updraft/plan@1` and `updraft/plans@1` keep the flag, and so does the URL. A GPX file holds flown stretches as routes and walk legs as tracks, KML draws them in their own color. A task file or a QR code holds one flight, so the Export panel lists the flown stretches to pick from.
- Hike and fly mode, for servers that announce `FEATURE_PATH_NETWORK` and `FEATURE_PLANNER_DATA`: a switch at the top of the planner opens a panel that searches a trip of up to 7 days. Inputs are the first day, the number of days, the night rest and the pilot level. The polar and the terrain clearance come from the Glide panel, the walking speeds from the Legs panel. The result is a fastest and a safest plan with arrival, distance and time on foot, ascent, distance flown, relaunches and nights. The map draws flights blue and walks green, with numbered climbs and night stops. A drag on the line forces a point and searches again. "Use this route" turns the plan into the route with its walk legs. The search runs in a worker in the browser. Launches are only at summits and takeoffs. It does not check airspace.
- The URL holds the route, with the name, radius and type of each point, the task settings and the speed. "Copy link" shares the URL. Remove point, clear and copy link are in the top bar.
- The Export panel downloads the route as an XCTrack task (`.xctsk`) with the names, radii, types and task settings or as a GPX route for other instruments. It also writes a SeeYou task (`.cup`), an XCSoar task (`.tsk`), a Google Earth KML file with the route and the cylinders, and a FormatGEO waypoint list (`.wpt`) for older Flytec and Brauniger instruments. A format list picks the file type. It also shows the task as an XCTrack QR code (version 2) with a PNG download.
- The Glide panel shows the reach from a start point. It can take glide ratio and airspeed from your logbook glides, and **Use wind of flight** fills the wind from the average thermal circle wind of a logbook flight you pick.
- The Saved plans panel keeps routes in this browser. They go to your server when you sign in. Backups include them. A plan stores the route, speed, league, glide inputs, the polar of the chosen glider, reach start point, a name, a note and a planned date. Save, save as new, open and delete are available. The URL holds `plan=<id>` while a plan is open. The planner warns before you leave with unsaved changes. Plugins can manage saved plans through `updraft/plans@1`.
- Points are task turnpoints. The Task panel imports an `.xctsk` file (version 1 or 2), or you drop the file on the planner. It also imports the XCTrack QR code (`XCTSK:` text) from pasted text, from a picture or from a live camera scan. The decoding happens on the device. It lists the points with name, type (takeoff, turnpoint, start of speed section, end of speed section) and radius in metres. The last point is the goal. It also sets the start (race or elapsed time, enter or exit, start times in UTC) and the goal (cylinder or line, deadline in UTC). The map shows a ring at the radius of each point, 400 m by default. Task edits can be undone. Saved plans keep them.
- A search box on the map finds places. Your logbook sites come first, then results from Photon. Pick a result to move the map there. It adds no route point. A button on the map shows your location. The map opens at the view that you left, unless the route has points.
- Thermal overlay and airspaces on the planner map.
- The route profile panel shows the terrain, airspace and glide line along the route. A click on the profile, or on the route line with "Pick on map", lists the airspace at that place.
- A measure tool on the 2D maps and in 3D shows the distance of each leg on the line. Points can be dragged.
- The sidebar holds panels in one column in the sidebar: Saved plans, Thermal overlay, XC score, Task, Airspace and Legs (only while the route has legs).
  - Drag a panel by its grip, fold it, or use the actions menu (Move up, Move down, Reset layout).
  - All panels start folded except Legs.
  - The browser keeps the layout.
- XC score has its own on/off switch. The studio shares this switch. While it is off, nothing is scored.
- Plugins whose `hosts` include `plan` appear after the bundled panels. In the Panels menu next to the title you can remove them, show them again and uninstall them. You also add plugins there.
- The controls are in a sidebar on the left. Drag its edge to resize it. Press Enter or click the chevron to collapse it. Double-click to reset it. The browser keeps the width and the state. On phones the map fills the screen. The controls open from the menu button as a swipeable drawer.

## Logbook

- `/`: every saved flight with totals, a Trends panel (airtime, distance or average flight per month and per year) and a breakdown by year, site or glider.
- Search and filters: a search box and a "Filters" section (dates, site, glider, minimum track length, minimum duration) narrow the totals, charts, XC panel and flight list. Chips show the active filters. Tags: add free labels to a flight in its edit form. They show as coloured chips in the list, the search finds them, a Tag filter picks one, and the breakdown has a Tags view. The filters stay in the address. The Achievements panel always counts all flights.
- You can edit date, pilot, site, glider and notes. The **Edit track** dialog trims a track to takeoff and landing, splits it at markers, removes GPS spikes and merges it with other flights. The app warns about another pilot, another date, an overlap or a gap over 1 hour. It saves the result as new flights and keeps the original. The studio pilot list opens the same dialog. You can enter flights by hand without a track.
- XC panel: league, XC points in total, and the scored flights with type, distance and points. The app scores them in the background for the chosen league.
- Pick flights and open them together in the studio.
- Coach panel: feedback on your own track flights from GPS only. It does not replace an instructor. Five parts, each folded until you open it. The logbook filters apply.
  - Thermalling profile: average bank angle, circle radius, centring score, left and right balance, climb by bank angle band.
  - Advice, safety first: low on the lee side in wind of 5 m/s or more (at least 1 minute), 5 or more circles and 20 % of all circles below 300 m above ground (low sinking circles in the last 5 minutes before the landing do not count), more than 42 days without a flight, circles with 40° bank or more that climb at least 0.2 m/s less, 40 % or more of climbing time in climbs below 0.5 m/s. Each item shows its numbers, the flights and one thing to practise.
  - Progress by month: centring, climb and bank, with the values as a table. A month needs 10 circles.
  - Time budget: thermalling, gliding and searching.
  - Flying calendar: one cell per day, shaded by airtime. Pick a day to filter the logbook to it.
  - Manual flights count for the flight break and the calendar. Demo flights count for nothing. Figures are computed in a worker and cached per flight. The advice loads ground heights from the terrain tiles for the 20 newest flights of the selection.
- Achievements panel: 15 tiered badges (Bronze to Legend), for example free distance, XC speed, longest flight, total airtime, max altitude and gain, sites and triangles.
  - One card for each badge shows the value in your units, the progress to the next tier, the date of the tier and a link to the flight that set it.
  - Every track flight counts. Manual entries and the demo flights do not count.
  - The app computes badges on the fly. The browser caches only the figures of each flight.
  - Height above ground counts only for flights that you shared with the club, because badges do not fetch terrain for the whole logbook.
  - You add and remove badge plugins in the panel.
- Glider profiles: name, brand, model, size, class (EN A to D, CCC, hang glider), main, accent and detail colour, a wing pattern (plain, chevron or stripes) with a small rotating preview, and a polar (speed at minimum sink, minimum sink, speed at best glide, best glide ratio, top speed). The app draws the polar as a parabola with its vertex at minimum sink through the best glide point, up to the top speed. An optional stall speed extends the curve down to the stall, where the sink rises steeply. **Fill from my flights** reuses the straight glides of the planner Glide panel. Flights link to a profile by glider name, and a rename can update the linked flights. Each profile shows flights, airtime, longest flight, best XC score and first and last flight. An optional check date shows a notice in the logbook from 30 days before, and a server can send a push or a mail 30 days before and on the date. Only the pilot sees it. Profiles sync and are part of a backup. The planner Glide panel offers the profiles, and a polar sets the Legs panel and the reach area to the best speed for the wind of each leg or direction.
- Panels like in the studio: Upload, Flights, Breakdown and Coach in the main column. Gliders, Sync, Backup, Airtime and Achievements in the side column.
  - Drag a panel by its grip or use its actions menu to move it between columns. Click its title to fold it. You can reset the layout.
  - Coach, Gliders, Sync and Backup start folded. Airtime, Breakdown and Achievements stay folded until there are flights to show.
  - The browser keeps the layout.

## Export

- PNG of the current 3D frame in 16:9, 9:16 or 1:1. Flight data, altitude graph, stats, minimap and map credits are optional.
- MP4 video (H.264) in 16:9, 9:16 or 1:1. The size is 720p, 1080p, 4K or a custom size. The frame rate is 30 or 60 fps. There are three quality levels. You can set in and out marks, a target length or a speed factor, and add music. Camera keys apply.
- With a server that offers it, **Render on the server** opens its web site to render synced flights there, without music.

## Backup

- Export everything that this browser keeps (flights, manual entries, camera keys, own airspace files, settings) to one JSON file. API keys are included only on request.
- Restore by a merge with the data in this browser, or by a replacement of that data.

## Sync

- Optional server for flights, manual entries, camera keys, saved plans and glider profiles. It uses a server that you host and that speaks the server spec v2. With a server, the server is the main copy and every write goes to it first.
- Password and OAuth sign in. The app pulls changes on start, on focus and when the network returns. When the server offers a change stream, the app also pulls as soon as another device writes, and the club page reloads when a club feed changes. "Sync now". Offline, the logbook is read-only. If another device changed an item first, the server version is loaded and you apply your change again. The app loads tracks on demand. Sign out wipes the cache of the device. When a sign in finds data on both sides, you choose which copy stays.
- Preferences, API keys, layouts and the plugin list stay on each device. A backup includes them.
- A hosted app can preset the server with `/config.json`.

## Club

- Opt-in sharing for each flight with a club on your server. You can unshare a flight again.
- Club page with all-time rankings (gold, silver, bronze) in eleven categories and a list of shared flights.
- Badges tab: every pilot with shared flights and a medal for each badge reached (Bronze or better, from your installed badge plugins). The tab sorts pilots by badge score. Only shared flights count.
- Shared flights open read-only in the studio. The app saves nothing locally.
- With servers that offer it: share a saved plan of the planner with a club. The Routes view of the club page lists the shared routes with name, author, date, distance and number of points. **Open in planner** loads a route as an unsaved draft. The author, admins and the owner delete it.
- With servers that offer it: club tasks. Admins and the owner turn a shared route into a task with a first and a last day, at most 31 days. The Tasks view shows the days, whether the task runs, its distance and points, and a ranked list of the flights shared with the club in those days. Each entry links to the flight in the studio.
- A pilot can allow club members to download the original file of a shared flight. It is off for each flight until the pilot turns it on.
- Club membership: join from an invite link, see the member list, leave a club. Club admins manage the club on the server's admin site. A pilot in several clubs picks one at the top.
- With servers that offer them: questions for new members, and club tags (admins manage them on the server's admin site, suggested in the logbook, filter in the club flight list).
- With servers that offer them: kudos and comments on shared flights (plain text, up to 2000 characters, edit and delete your own, `@` mentions of club members), a notification bell with an unread count in the club page (its links open the flight in the studio when it has a track), a Kudos and comments panel in the studio for a flight opened from a club, and notification settings and Web Push in Sync. The app hides all of it when the server does not offer it.

## Discover

For servers that offer public flights. The app shows nothing of it on other servers.

- Visibility of a flight in the logbook editor: private (default), club or public. A public flight is listed for everyone, also without an account.
- Discover page, linked from the navigation. Search public flights by the area the track crossed, the takeoff area, the landing area, months, years, glider class and distance. Results show in a list and on a map with all tracks. Click a result to open it in the studio, or use it as a route in the planner.
- Stats tab: counts and distance per month, and flights over 50, 100 and 200 km, for an area, years and glider class.
- Latest scenes tab: scenes that pilots published as listed.
- Publish a scene from the Scene panel in the studio: the flights, alignment, camera keys and colours. The panel shows the link and an **Unpublish** button. Every flight in the scene must be public. The link opens the scene read-only without an account.
- Report a public flight or a scene when you are signed in.

## Live tracking

For servers that offer live tracking. The app shows nothing of it on other servers.

- Tracker settings in the account area of the logbook: add a tracker of type Garmin inReach, SPOT or OGN (FLARM), with an identifier, an optional feed password for inReach, a name and the clubs that may see it. Edit the name and clubs, remove a tracker, and read the last poll error of the server. The app never shows the password again after it sent it.
- Live page, linked from the navigation. The map shows your trackers and the trackers shared with your clubs, each with a short trail. The list shows the time of the last fix, altitude, ground speed and climb rate. Pilots without a fix for 30 minutes are faded. A pilot with an active SOS is red and listed first.
- With your location, the list shows distance and bearing to each pilot. A **Navigate here** link opens the map app of the phone.
- A club filter limits the page to the trackers shared with one club.
- The page refreshes every 30 seconds while the tab is visible.
- **Save trail as flight** turns the trail of one of your trackers into a logbook flight. The source of the flight reads "Live tracker" and the name of the tracker.
- Follow up: a live layer in the studio is not part of this.

## Community

For servers that announce `FEATURE_COMMUNITY`, which needs `FEATURE_DISCOVER`. The link in the navigation shows only there.

- Public profile: turn it on in the **Profile** tab and pick a public name of 1 to 40 characters. Without a profile your public flights stay anonymous. They show in search and stats, but they are in no feed and no highlight. Turning the profile off takes you from every feed and highlight again.
- Feed tab: the public flights of the pilots, clubs and sites you follow, newest takeoff first. Each item shows the pilot, date, site, distance, glider class and highlight chips, with a kudos button, the comment count and a link to the track. Comments open below the item. You delete your own comments, and the owner of a flight deletes any comment on it. The list loads more on request.
- Club flights in the feed, on servers that offer it: a pilot turns on **Show my club flights to followers in the same club** in the **Profile** tab. Followers who share that club then see those flights in the feed, marked with the club name, with the kudos and comments of the club.
- Highlights tab: public flights with at least one highlight, newest first. It needs no sign in. Filter chips pick the kinds: longest of the day, personal best, first at this site and first 100 km.
- Following tab: unfollow a pilot, a club or a site, and follow a site by its name. A **+** button next to a pilot name in the feed follows that pilot.
- Report a flight, or block its pilot. A blocked pilot disappears from your feed, highlights and comments, cannot react to your flights and is not told. The Following tab lists the blocked pilots and unblocks them.
- Kudos and comments on a public flight need a signed in account and `FEATURE_SOCIAL`.

## Planner data

For servers that announce `FEATURE_PLANNER_DATA`. The data is public, so the panel needs no sign in. The planner shows nothing of it on other servers.

- The **XC zones and valley winds** panel in the planner has two layer switches and a picker for the next 7 days.
- XC zones: a grid of 0.25 degree cells (about 25 km) coloured by the possible open distance of the picked day. The distance comes from the prepared forecast of each hour (thermal strength, ceiling, wind, rain and storm risk) and the polar of the chosen glider, or a typical EN-B polar without one. A thin working band, strong wind and the pilot level (relaxed, skilled, expert) lower the speed. An hour with rain, storm risk, a ceiling below 1000 m above ground or too much wind does not count. The triangle distance is 0.7 times the open distance.
- The panel lists the best zones with the flyable window and warnings. A zone shows open and triangle distance, climbs, ceiling, and hourly bars with the low, mid and high cloud layers. **Launch here** sets the route start to the highest known takeoff of your logbook in the zone, or to the zone center.
- A high distance does not mean a safe day. The panel says so.
- Valley winds: arrows along the valley lines, coloured from light yellow to strong red. The hour comes from a slider, the ridge wind from the 700 hPa forecast at the map center. By day the air moves up valley some time after sunrise, by night down valley. A strong ridge wind fades it. Hover a line to read the speed. The slider is the clock of the place of the map center, and the app turns it into solar time with the offset from UTC of the forecast and the longitude. When the ridge wind is not known, the arrows are dashed, pale and never strong colors, and the panel says so.
- The valley model is a simple approximation and has not been validated against high resolution models yet. A hit rate report is an open follow up.

## Settings and app

- Units: metric, imperial or aviation preset, or each unit on its own (distance, altitude, vario, speed).
- Languages: English, German and French. The default is the browser language.
- Installable app (PWA). The logbook, converter and stored flights work offline. With a server, the logbook is read-only offline. Map tiles, terrain and 3D assets need the network.
- Update banner when a new version is deployed.
- On Chromium the installed app opens track files from the desktop.

## Not implemented

### Possible in the browser

- Load tracks by URL.
- More task and waypoint export: SeeYou `.cup`, XCSoar `.tsk`, KML, FormatGEO.
- National topo maps such as IGN France (incl. the OACI chart) and IGN Spain.
- Place search and "my location".

### Needs a backend

- Accounts and cloud storage that the app itself runs.
- XContest import.
- Public shareable scenes, latest scenes and rankings.
- Flight database search by area, takeoff, landing, period or glider class.
- Aggregate stats across all pilots.
- Weather of the flight day and atmospheric soundings.
- Live tracking (inReach, SPOT, SkyLines, FlyMe, Flymaster, OGN, ZOLEO).
- Community and highlights feed.
