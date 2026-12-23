# Help

This page explains how to use updraft. [features.md](features.md) lists all features.

updraft runs fully in your browser. Without sync, there is no account. Your flights and settings stay in this browser until you delete them or clear the site data. See [Privacy](#privacy).

## Getting started

1. Open https://updraft.linogics.io. The start page shows a top bar, the navigation on the left and your logbook on the right. The same top bar and navigation stay in Club and Convert.
2. Drop one or more flight files on the drop zone (IGC, GPX, KML, FIT, TRK, FlySight CSV or GeoJSON). If you have no file, click "load demo flights".
3. The app saves the flights in the logbook. Files from the same day open together in the studio.

## Open from URL

- You can also load a track from a link. Type the link in the "Open from URL" field on the start page or in the Add pilot picker. Press Open.
- Only `http` and `https` links work. The app saves the track in the logbook like a dropped file. A track that is already stored is not added again.
- You can share a link to the studio with the track address in it. Add `?track=` and the address of the file. Repeat `track=` for more files. Example: `https://updraft.linogics.io/studio?track=https://example.com/flight.igc`. The app loads the files. It then replaces the address bar with the normal studio link, so a reload does not download them again.
- The host of the file must allow it. The browser blocks the download if the host does not send the `Access-Control-Allow-Origin` header. The app then shows a message. Download the file and drop it on the page instead.

The logo in the top left always takes you back to the start page. On a phone, the navigation is behind the menu button in the top bar.

## Studio

To open the studio, use the navigation ("Studio" opens the last flight). Or use the logbook: tick flights, then click "Open selected in Studio".

### Layout

- The toolbar switches between **3D**, **2D** and **Split**.
- The app has three docks: the left dock (pilots, climbs), the right dock (stats, efficiency, XC) and the bottom dock (altitude chart, timeline). Drag the edge of a dock to resize it. You can also collapse a dock.
- To use the keyboard, focus the edge. The arrow keys, Home and End resize the dock. Enter collapses it.
- A dock without panels disappears. The views use its space.

### Panels

- Drag a panel by its grip. The grip is in the panel header, or on its tab in the bottom dock. Drop the panel anywhere in any dock. The altitude chart and the timeline move only inside the bottom dock.
  - A marker shows where the panel will land.
  - While you drag, a dock without panels shows a drop strip at its edge.
  - Hold the panel near the top or bottom edge of a dock. The dock under the pointer scrolls.
  - Press Escape to cancel the drag.
- Every panel has an actions menu (the "..." button in its header or tab). In the menu you can do these actions:
  - Move the panel up, down, left or right inside its dock.
  - Move the panel to another dock. This does not apply to the altitude chart and the timeline.
  - Hide the panel.
  
  Screen readers announce each move. The focus stays on the menu button.
- Click the title of a panel in the left or right dock to collapse it to its header. Click again to expand it. A collapsed panel does no work.
- The icon-only toolbar **Panels** button opens a menu. The menu has a switch for each panel to show or hide it. XC and Settings start hidden. **Restore default layout** puts everything back.

### Plugins

- Click **Panels**, then **Add plugin...** to add a panel. Enter the URL of a JavaScript module (http or https).
- A plugin runs with full access to the page and your flights. Add only plugins that you trust.
- The studio checks the module. If it cannot use the module, the dialog shows what is wrong.
- A plugin appears in the Panels menu like any panel, with a **Remove** button. The studio loads a plugin only while its panel is shown. If a plugin fails, only its own panel shows an error. The rest of the studio keeps working. A plugin with a watch function also runs while its panel is folded and can show a short badge on the panel header, for example a foehn warning on the Forecast panel.
- To work offline, the plugin must be one bundled file served with CORS (the `Access-Control-Allow-Origin` header). The app stores only that file. The browser needs CORS to import it from another site. The app uses the stored copy only when the network is not reachable.
- To write your own plugin, see [plugins/README.md](plugins/README.md).
- The browser keeps the layout. The share link does not include the layout.

### Player

| Action | How |
|---|---|
| Play or pause | Play button or Space |
| Jump 30 s | ← and → |
| Seek | Drag the position slider, or click or drag in the altitude chart |
| Zoom the chart | Scroll the mouse wheel over the altitude chart. Double-click to reset |
| Speed | Playback speed menu, 1× to 200× |
| Next thermal | "Next thermal ⏭" jumps to the next climb of the selected pilot |

### Pilots

- Click a pilot in the pilot list to select the pilot. Stats, climbs and XC show the selected pilot.
- The checkbox shows or hides a pilot. Click the colour dot to pick a colour. The reset button restores the default colour.
- To add a pilot, click "Add pilot" below the list. This opens your logbook.
  1. Filter by pilot, site or date.
  2. Tick the flights.
  3. Press Add.
- "Import files" in the picker stores new track files and ticks them for you. The picker ticks and locks the flights that are already in the studio.
- "Open from URL" in the picker loads a track from a link and ticks it for you. See "Open from URL" below.
- Drop track files anywhere on the studio page to import them and add them as pilots. The URL then holds the new pilots. A reload keeps them.
- The list shows the current altitude and the height above ground. The app loads ground heights only in these cases:
  - The pilot list is shown.
  - The AGL altitude mode is on.
  - An export with the HUD needs them.
  - Airspaces from openAIP or own airspace files are shown.

  AGL shows a dash while the ground heights load, or when you are offline.

### Task

- The Task panel draws an XCTrack task. It starts collapsed in the right dock.
- Load a task with **From saved plan**, **Import task** (an `.xctsk` file), **Paste QR text** or **Scan QR code**. The planner Task panel has **Fly in studio**, which opens the studio with the task and your latest flight.
- The 2D map and the 3D view show each point as a cylinder. Green is the start of the speed section, orange is its end, red is the goal. A dashed line shows the shortest route that touches every cylinder. The panel shows its length.
- The timeline marks each start gate with a green line and the goal deadline with a red line. They show for the selected pilot, on the day of that flight.
- **Remove task** clears it. The browser keeps the task until you remove it.
- The Leaderboard panel sits below the Task panel. While the task plays it ranks the pilots at the playback time: pilots in goal first, then pilots past the end of speed section, then the others by task distance done. It shows the status, the next point, the way to the edge of its cylinder, the way to the goal along the shortest route and the running speed section time. Click a pilot to select it. The panel updates about four times per second.
- **Follow leader** in the Leaderboard panel selects the leading pilot, so the camera follows that pilot. A new leader must stay ahead for 10 seconds of playback before the camera switches, and after a jump in time it switches at once. A free camera changes to follow. Removing the task turns it off.
- **Task results** list each pilot against the task. The results are unofficial and come only from the track. Click a pilot to select it. Flags on the 3D view, the map and the timeline mark where the pilot reached each point.
  - Start: a start is a crossing of the start cylinder in the task direction, on or after the first start gate. A pilot can start again. The last start before the first turnpoint counts. In a race, the start time is the last gate before the crossing. With elapsed time, it is the crossing time. A task without a start uses the first fix.
  - Points: the pilot must reach the points in order. A point is reached at the first entry into its cylinder. A cylinder counts 0.1% larger than its radius. The takeoff is not tagged.
  - Goal: a cylinder goal is reached like a turnpoint. A line goal is reached when the track crosses the line. Nothing after the goal deadline counts.
  - Time: the speed section time is the time from the start to the end of speed section.
  - Distance: a pilot in goal gets the optimised task distance. Other pilots get the task distance minus the shortest way left to the goal. A pilot who did not start gets no distance.
  - Points: the results also show GAP points for paragliding. The app follows FAI Sporting Code Section 7F, XC scoring, 2026 edition V1.0. The points are unofficial. The pilots are the loaded flights, and all of them count as launched. Open **Scoring (GAP)** in the Task panel to set the parameters and to see the numbers of the day.
    - Parameters: nominal distance (0 takes 70% of the task distance), minimum distance (5 km), nominal time (90 minutes), leading time ratio (0 to 26%, default 26%), leading points on or off, and pilots present (0 takes the loaded flights). **Reset to defaults** restores them. The rules fix nominal launch at 96% and nominal goal at 30%. The browser keeps the parameters with the task.
    - Day quality is launch validity times distance validity times time validity. The day offers 1000 times the day quality in points. A share of those points goes to distance, time and leading. The share depends on the part of the pilots in goal. Nobody in goal means no time points. Paragliding has no arrival points.
    - Distance points: a pilot gets the share of the best distance of the day. A pilot who flew less than the minimum distance, or did not start, gets the minimum distance.
    - Time points: only pilots in goal get time points. The fastest pilot gets all of them. A pilot who is slower by the square root of the best time, in hours, gets none.
    - Leading points: the app builds the way left to the end of speed section along the shortest route for each pilot who started. It samples the track every 10 seconds and never lets the distance grow. The leading coefficient is the weighted area below that graph, counted from the first start gate. The pilot with the smallest coefficient gets all leading points. A pilot who lands before the end of speed section gets the area up to the end of the day as if the pilot stayed there.
    - Total: the sum of the three kinds, rounded to 0.1. Pilots who started rank by total.
    - Not implemented: stopped tasks, penalties, early start and jump the gun rules, elevated goal, and competition ranking over several tasks. The task distance comes from the app route, not from the geodesic algorithms of the rules.

### Several flights and the timeline

- Each pilot has a clip in the timeline. Drag a clip to shift it in time. The clip snaps to other clips and to the playhead. Hold Alt to turn snapping off.
- Ctrl+wheel zooms the timeline. "Fit" shows everything.
- Flight alignment:
  - **Real time** plays every flight at its recorded time.
  - **Same day** moves all flights onto one day and keeps their time of day.
  - **Align takeoffs** starts all flights together.

### Track and view

- **Track** panel: colour by vario, altitude, height above ground, ground speed, glide ratio, phase, climb / transition or pilot. The value modes have a scale: tick **Auto scale** (2nd to 98th percentile of the visible flights) or type a min and max. Height above ground needs the ground heights and stays grey until they load. Glide ratio shows straight flight only (glides and straight parts of searching), circling, turns and climbs are grey. The colour legend sits in the top left corner of the 2D and 3D view. Hide it with **Colour legend** in the **Scene** panel. The export dialogs have a **Colour legend** checkbox. Also style (solid, outline, dashed, curtain, glow), width and smoothing.
- **Scene** panel: the base map and terrain, pilot names, height exaggeration, sun lighting, thermal columns and labels, wind arrows, thermal overlay (thermals, skyways, season, time of day, opacity) and airspaces.
- The full screen button at the right end of the top bar hides the browser UI.

The studio URL holds the flights and most view settings. Bookmark it to come back to the same view in this browser.

### Undo and redo

The Undo and Redo buttons in the top bar undo and redo your changes. Ctrl+Z (Cmd+Z on a Mac) undoes. Ctrl+Shift+Z redoes. They cover the scene settings, camera keys, XC league, export range, panel layout and selected pilot. They do not cover playback. In a text field, the keys undo the typing instead.

## Camera

Pick a camera mode in the toolbar (3D only):

- **Follow**: a smooth chase cam behind the selected pilot.
- **Cockpit**: the view from the pilot.
- **Orbit**: the camera circles the selected pilot.
- **Free**: move the camera with the mouse.
- **Keys**: the camera follows the keys that you set in the timeline.

### Camera keys

The Camera row in the timeline has a lane for heading, pitch and range.

- Click the stopwatch of a lane to animate it. Then add keys at the playhead with the diamond button, or type a value.
- The previous and next buttons jump between keys.
- Click a key to select it. Drag it to move it in time or value. Set its interpolation to auto, linear, hold or ease.
- With the timeline in focus, use these shortcuts:
  - Ctrl+C and Ctrl+V copy and paste keys.
  - Delete removes the selected keys.
- **Capture view** keys the current 3D camera at the playhead. First move the camera in Free mode.
- **Auto** builds a full camera path from the flight phases of the selected pilot. The density setting decides how many keys it makes.
- **Clear** deletes all keys.

The browser saves the keys for each set of flights.

## Climbs and glides

The "Climbs & glides" panel has two tabs:

- **Thermals**: each climb with start time, gain, average climb, duration and top altitude. Click a row to jump to the climb.
- **Transitions**: the glides between the thermals with distance, glide ratio, altitudes, speed and duration.

The **Min gain** and **Min climb** sliders hide weak thermals. The filter applies to the list, the map, the timeline and "Next thermal".

The stats switch the transition altitudes between MSL and AGL. With AGL, the altitude chart plots the height above ground. The chart header switches the chart between altitude, height above ground (AGL), speed, vario, glide ratio, total energy and wind. The **Second axis** list adds a second value as a thin dashed line with its own axis on the right. The **Axes** menu keeps each axis on **Auto scale** or a min and max that you type in your units, kept per value, so pilots and flights compare on the same scale. AGL loads the ground heights and shows no line until they arrive. Total energy is the altitude plus speed squared over 2g. Wind shows the wind speed of each visible pilot at each thermal circle, joined by a line in the pilot colour, with an arrow that points where the wind blows to. The selected pilot is drawn bolder. The **Show wing** switch in the Scene panel draws a 3D wing at each visible pilot, and **Wing size** scales it from 1× to 20× the real size so it stays visible from far away. The wing takes the colours and pattern of the glider profile that matches the glider name of the flight, or the pilot colour without a profile. It turns with the track, pitches with the flight path and banks around its canopy in turns. While the pilot stands still, it keeps the last heading. A glider design of a club member replaces these colours. Its text uses fonts that come with the app, see [font licences](../static/font-licenses.txt). PNG and video exports include it. The **Wind arrows** switch in the Scene panel draws an arrow at each climb of the selected pilot in 2D and 3D. It points where the wind blows to. The length shows the speed, and 3D adds the speed in your units and the direction. The hover lists all values of the selected pilot at the cursor time. When the chart shows wind, it lists the wind of each visible pilot near the cursor. The **Export** menu has **Save as PNG** (the visible window with axes) and **Save as CSV** (time and all values of the selected pilot, in your units). The chart keeps your choices in this browser. With MSL, the altitude view fills the ground under the selected pilot.

### Efficiency

The "Efficiency" panel compares the loaded pilots. It has one column for each visible pilot. The column of the selected pilot has a light background.

- **Time per phase**: a bar with the share of thermalling, gliding and searching.
- **Average climb**: total gain of the thermals divided by total thermal time.
- **Climb vs best**: the average climb divided by the best climb of the day. The best climb is the highest average climb of any thermal of any loaded pilot. The panel shows it below the table.
- **Lift passed**: the best lift that you flew through without a turn. Compare it with Average climb above it. A stretch of a straight glide counts when the vario stays at 1 m/s or more for at least 15 seconds. Its value is the height gained divided by the time. Lift within 30 seconds before or after circling belongs to that thermal and does not count. A stretch counts only when you were at least 20 m higher at some earlier time, so a winch launch, a tow or a cable car does not count, and neither does lift that you fly into straight from a hill launch. Average climb is an average over whole climbs and Lift passed is the best single stretch, so Lift passed is often higher. Lift that you fly straight through on a ridge counts as passed too. It uses your own track only, not the glider polar. A dash means that there was no such lift.
- **Glide speed**: distance in the gliding phases divided by the time in the gliding phases.
- **Overall speed**: track length divided by flight duration.
- **Time climbing** and **Time searching**: the time in these phases.
- **Time lost**: time climbing plus time searching.

Average climb and Climb vs best use only the thermals that pass the Min gain and Min climb filter. The phase times use all detected phases. The Thermals list shows the same percentage next to each climb. A dash means that the value does not exist, for example when a pilot has no thermal.

## XC score

The XC panel scores the flight of the selected pilot. Scoring runs only while the panel is shown. Hide the panel if you do not need XC. A spinner shows while the app scores flights.

Pick a league: XContest, FFVL, FAI, FAI with cylinders, FAI out-and-return or UK XC League. The app keeps the choice for the whole app. The maps show the scored route after the XC panel scored the flight.

**Open in planner** turns the flight into a route with the number of turnpoints that you chose. Then it opens the route in the planner.

## XC planner

Open "XC Planner" in the navigation.

- Click the map to add points. Drag a point to move it. Click a leg midpoint to insert a point.
- Use Undo, Redo and Clear to fix mistakes. The Undo and Redo buttons are in the top bar. Ctrl+Z and Ctrl+Shift+Z do the same.
- Set a speed in km/h to get a duration estimate.
- To plan a part on foot, select a route point and press **Walk to here** in the top bar. The leg that ends at this point becomes a walk leg, and the map draws it dashed. Press the button again to fly it. The first point has no leg before it, so the button is disabled there.
  - The Legs panel shows the distance, the walking time and the ascent and descent of each walk leg, and the totals on foot. When your server has path data, the leg follows the fastest path between its two points. A point can be up to 300 m from a path. Without path data the leg is a straight line over the terrain, and you can add points to follow a valley or a ridge. When the terrain cannot load, the app shows no walking time and no duration estimate.
  - Set your speeds below the legs: uphill in metres of ascent per hour (400), flat in km/h (4.5) and downhill in metres of descent per hour (600). This browser keeps them. The time follows the DIN 33466 hiking rule: take the time for the distance and the time for ascent plus descent, then add half of the smaller one to the larger one.
  - The duration estimate uses the walking time for walk legs. The route profile does not check a glide on a walk leg. The next flight starts on the ground where the walk ends. The XC score still counts the whole route.
  - A saved plan, a draft after a reload and **Copy link** keep the walk legs. A link from an older version of the app shows every leg as flown.
  - The GPX export writes the flown parts as routes and the walk legs as tracks, with the points of the path. A task file or a QR code holds one flight. When the route has more than one, pick it in the **Flight** list of the Export panel.
- The panels Saved plans, Thermal overlay, XC score, Task, Airspace and Legs are in the sidebar. Drag a panel by its grip, fold it, or open its actions menu to move it or to reset the layout.
- The Saved plans panel keeps your routes in this browser. They go to your server when you sign in. Backups include them. Enter a name, a planned date and a note. Then use **Save**. **Save as new** makes a copy. **New plan** clears the route. Select a plan in the list to open it, or select the delete button to remove it. A dot next to the name shows unsaved changes. The planner asks before it discards them.
- With a server that offers it, you can give a saved plan to your club. Open the plan and select **Share with club** in the Saved plans panel. If you are in several clubs, pick the club first. Save your changes before you share. See [Club](#club).
- The Task panel turns the route into a task. Use **Import task** or drop an `.xctsk` file on the planner to load a task. Each row is a point. Set its name, its type and its radius in metres. The last point is the goal. Below the table, set the start type, the direction and the start times in UTC, and the goal shape and its deadline. The map shows a ring at the radius of each point. Undo also reverts task edits. The Export panel writes everything to an `.xctsk` file.
- The Task panel also reads the QR code of an XCTrack task. **Paste QR text** takes the text that starts with `XCTSK:`. **Scan QR code** uses the camera of your device, or an image of the code with **Pick image**. The task replaces the route, and Undo reverts it.
- The Glide panel shows where you can glide to. To set the start point, click the crosshair button, then click the map.
  1. Enter the start altitude (MSL). The height above ground follows.
  2. Enter the glide ratio, the trim airspeed, the wind speed and the direction that the wind comes from. **Use wind of flight** fills the wind from a logbook flight you pick, using the average wind of its thermal circles.
  3. Enter a safety margin.

  The blue area is the ground that you reach with that margin above terrain. To fill the glide ratio and the airspeed, pick a glider. A glider with a polar (see Gliders in the logbook) gives its best glide ratio and its speed at best glide. Other glider names from your logbook give the median of their straight glides. **Use logbook values** takes the logbook median instead. You can still edit the values, and then the polar is no longer used. With a polar, the Legs panel flies each leg at the speed that suits the wind along that leg, and the blue reach area does the same for each direction. A saved plan keeps the polar, so opening it flies the same curve. It shows the height that you need at the start of each leg, over flat ground.
- The XC score panel starts switched off. Turn on "Score flights" to see the score for the chosen league.
- The Panels menu in the top bar adds plugins. It also lists the plugins that you added.
- **Remove point**, **Clear** and **Copy link** are in the middle of the top bar. **Copy link** copies a URL with the route. Use it to share the route.
- **XCTrack QR code** shows the task as a QR code that XCTrack scans. **Download PNG** saves it as an image. It needs at least 2 points.
- Pick a format in the export list and press **Download**. The list has XCTrack task, GPX route, SeeYou task, XCSoar task, Google Earth KML and FormatGEO waypoints. The app remembers your choice on this device. XCTrack, SeeYou and XCSoar get the cylinder of each point, 400 m by default. FormatGEO has only the points.
- The planner map has the same base maps, thermal overlay and airspaces as the studio.
- The route profile draws the route from the side. To see the airspace at one place, click the profile. With **Pick on map**, a click on the route line does the same and adds no point.
- Press M for the measure tool. Click the map to add points and drag them to move them. Each leg shows its distance. In the 3D view of the studio you can drag the points too.
- On a phone, the panels are in a drawer. Tap the menu button or swipe to open it. The top bar stays at the top.

## Logbook

The logbook is the start page.

- The Gliders panel keeps a profile for each wing. It starts folded. A profile has a name, brand, model, size, class (EN A to D, CCC or hang glider), three colours (main, accent and detail), a pattern (plain, chevron or stripes) and an optional polar. A small preview shows the wing in 3D. Drag it to rotate and use the wheel or the zoom slider to zoom. The preview shows a hang glider when the class is hang glider. Use **Add glider**, then **Save**. The name links your flights to the profile, with no difference for case. Pick it from the list of glider names in your flights. The profile list shows flights, airtime, longest flight, best XC score, and the first and last flight. If you rename a profile that has flights, the app asks to rename these flights too. **Cancel** keeps the profile as it is. **Next check due** is optional. From 30 days before that date, the logbook shows a notice at the top, and it stays after the date has passed until you change the date. A server can also send you a push message or a mail 30 days before and on the date. Clubs do not see the date. Deleting a profile keeps the glider name on your flights.
- The polar has five values: speed at minimum sink, minimum sink, speed at best glide, best glide ratio and top speed. The app draws the curve from them. A sixth value, the stall speed, is optional. It must be below the speed at minimum sink. With it, the curve starts at the stall and the sink rises steeply below the speed at minimum sink. The sink at the stall is an estimate. **Fill from my flights** sets the best glide ratio and its speed from the straight glides of the flights of this glider. Profiles go to your server with your other data, and backups include them.
- It shows totals and the longest track. The Trends panel shows airtime, distance or average flight length per month and per year. It also shows a breakdown by year, site or glider.
- The table lists every flight. Use the edit button to edit date, pilot, site, glider and notes. You can also delete a flight.
- To find flights, type in the search box (site, glider, pilot or notes). Open **Filters** to set a date range, a site, a glider, a minimum track length in km or a minimum duration in minutes. A chip appears for each active filter. Click a chip to remove it. The totals, charts, XC panel and table show only the matching flights. The Achievements panel always counts all flights. The address keeps the filters, so you can bookmark a view. To tag a flight, click **Edit** on its row, type a tag in the Tags field and press Enter or comma. Tags show as coloured chips next to the pilot. The search box also matches tags, **Filters** has a Tag field, and the Breakdown panel has a **Tags** view where a flight counts in each of its tags.
- Use **Edit track** on a flight with a track to trim it, split it or remove spikes. The dialog shows the altitude over time. Drag the two handles, or focus a handle and use the arrow keys, to set the start and the end. The handles start at the detected takeoff and landing. Click the chart, or focus it and press Enter, to add a split. Use the **✕** next to a split to remove it. **Remove spikes** drops fixes that jump more than 100 m/s sideways or 50 m/s up or down, and shows how many it removed. **Save** adds one new flight for each part. The original flight stays unchanged. The new flights keep pilot, glider, site and notes. Their date is the date of the first fix. Use **Merge with…** to add other flights with a track. The list shows flights of the same date first. The app joins all fixes by time. If two tracks overlap, it keeps the fixes of the earlier flight. You can remove an added flight again. The app warns about another pilot, another date, an overlap or a gap of more than 1 hour. The warnings never block **Save**. Spike removal, the handles and the splits then work on the merged track. An edited track is unsigned, so the G record of the original IGC file no longer validates. Each part needs at least 2 fixes. You can also open the dialog with the pencil button in the pilot list of the studio.
- "Add flight without a track" logs a flight for which you have no file.
- Tick flights and click "Open selected in Studio" to open them together.
- The XC panel picks the league and lists the XC type, distance and points of each flight. The app scores them in the background.
- The Coach panel looks at your own track flights. It uses GPS only and does not replace an instructor. Open the panel, then open a part: **Thermalling profile**, **Advice**, **Progress by month**, **Time budget** or **Flying calendar**. The logbook filters apply, so you can compare gliders or periods. Demo flights do not count. Circles that sink faster than 3 m/s, such as a spiral dive, do not count as climbing. A centring score below 0 % means that your circles moved away from the best lift. Low sinking circles in the last 5 minutes before the landing belong to the approach and do not count as circles close to the ground.
  - **Advice** needs a connection for the rules about height above ground and the lee side. It loads the ground for the 20 newest flights of the selection. No advice does not mean that your flying was safe.
  - In the **Flying calendar**, pick a day to show only its flights. Pick it again to show all.
- The Achievements panel shows tiered badges from Bronze to Legend, for example for distance, speed, airtime and altitude.
  - Each card shows your best value, the progress to the next tier and the flight that set the value.
  - While the app analyses the flights, the panel shows its progress.
  - Manual entries and the demo flights do not count.
  - Height above ground counts only for flights that you shared with the club.
- Click "Add badge plugin" at the bottom of the panel to add more badges from a plugin URL. Click "Uninstall" to remove the plugin again.

## Discover

Discover shows public flights. It needs a server that offers them, otherwise the page and the link in the navigation do not show.

### Make a flight public

1. Sign in to the server.
2. In the logbook, click **Edit** on a flight with a track.
3. Set **Visibility** to **Public** and click **Save**. The app computes the figures of the flight, so this can take a few seconds.
   - **Private** is the default. Only you see the flight.
   - **My clubs** shares the flight with your clubs, see [Club](#club).
   - **Public** lists the flight for everyone. A public flight can also stay shared with your clubs.
4. To take a flight back, set **Visibility** to **Private**. This also unshares it from your clubs.

You cannot make a flight public that you logged by hand.

### Find flights

1. Open **Discover** in the navigation.
2. In **Area**, pick **Crossed**, **Takeoff** or **Landing**. Type the four edges, click **Draw on map** and drag a box, or click **Use map view**. The crossed box spans at most 5 degrees each way.
3. Set months, years, glider class and a distance range if you want them.
4. Click **Search flights**. The list shows the newest first. The map shows the tracks. Click a row or a track to select it.
5. Click **Open in studio** to see the flight. Click **Use as route** to open its route in the planner. Click **Report** to tell the server about a flight. You must be signed in to report.

**Stats** shows counts and distances per month for a takeoff area, years and glider class. **Latest scenes** lists scenes that pilots published as listed.

### Publish a scene

1. Make every flight of the scene public.
2. In the studio, open the **Scene** panel and scroll to **Publish scene**.
3. Type a title, pick **Link only** or **Listed on Discover** and click **Publish scene**.
4. Click **Copy link**. Anyone with the link sees the scene in the studio without an account. They cannot change it, and a later change in your studio does not change it.
5. To take the scene back, click **Unpublish**. The panel lists the scenes you published in this browser.

## XC zones and valley winds

The **XC zones and valley winds** panel in the planner shows prepared forecast data. It needs a server that offers it. You do not need to sign in. Other servers do not show the panel.

1. Open the planner and find the panel in the side bar.
2. Switch on **XC zones**. The map shows 25 km cells coloured by the possible distance. Pick a day. The data loads for the map view and again when you move the map far.
3. Pick your level. A glider with a polar changes the result.
4. Click a zone in the list, or click **Pick a zone on the map** and then a zone. The panel shows the open distance, the triangle (0.7 times the open distance), the flyable window, climbs, ceiling and the hourly bars with the three cloud layers.
5. Click **Launch here** to set the route start. The app uses the highest takeoff from your logbook in the zone, else the zone center.

A high distance does not mean a safe day. The numbers do not know your site, the airspace or the local weather. Check them before you fly.

Switch on **Valley winds** to see arrows along the valleys. Move the hour slider and hover a line to read the speed. The arrows point up valley in the afternoon and down valley at night. A strong ridge wind makes them fade. When the app has no ridge wind for the hour, the arrows are dashed and pale, and the panel says that the ridge wind is unknown. The hour is the clock of the place at the map center. The model is a simple approximation and has not been validated against high resolution models yet.

## Hike and fly trips

The planner can search a trip that flies where flying works and walks where walking is faster. It needs a server that has path data and forecast data. Other servers do not show the switch.

1. Set a start and a goal on the map. The start must be less than 300 m from a path. The trip passes each point between them.
2. Select **Hike and fly** at the top of the side bar.
3. Set the first day, the number of days, the night rest and your level. The forecast covers 7 days.
4. Press **Find routes**. The panel shows two plans, **Fastest** and **Safest**. Press a plan to see it on the map. Flights are blue, walks are green and dashed. The numbers are climbs, a moon is a night stop.
5. Drag the line to force a pass or a valley. The search runs again. You can also insert a route point and press **Find routes**.
6. Press **Use this route**. The plan becomes your route, with its walk legs. Undo brings your own points back.

How the search works:

- You launch only at a summit or a takeoff, from OpenStreetMap or your logbook. You climb only there. The lift and the ceiling come from the forecast zone of 25 km around it, not from measured thermals.
- You fly only in daylight and in hours that are flyable for your level. You walk at any time outside of the night rest.
- You land only on flat ground next to a path. The search adds 15 minutes to launch and 15 minutes to pack.
- Glides use your glider from the Glide panel, or a typical EN-B wing, with the wind of the hour. They keep the terrain clearance of the Glide panel.

| | Fastest | Safest |
| --- | --- | --- |
| Wind and climb | Your level | Relaxed |
| Storm risk | Below 40 | Below 20 |
| Terrain clearance | Your clearance | Twice your clearance |
| Hardest path | T4 | T2 |
| Last landing | Sunset | 1 hour before sunset |
| Landing place in reach of each climb | Not checked | Required |

A path without a difficulty in OpenStreetMap counts as easy. The plans come from models. The search does not know airspace, power lines, landing bans, local winds or snow on the paths. After **Use this route**, check the route profile, the airspace and the weather before you go. "Safest" compares the two plans, it does not mean that a flight is safe.

## Live tracking

Live tracking shows where pilots are now. It needs a server that offers it and a signed in account, otherwise the page and the link in the navigation do not show.

### Add a tracker

1. Sign in to the server.
2. In the logbook, open the account settings and find **Live trackers**.
3. Click **Add tracker** and pick the tracker type:
   - **Garmin inReach**: type the MapShare name. If the feed has a password, type it too. The server stores it encrypted and the app never shows it again. If the server address starts with `http://` and not `https://`, the password crosses the network in clear text, so use an `https://` server.
   - **SPOT**: type the feed id of the shared page.
   - **OGN (FLARM)**: type the device id, 6 hex digits.
4. Type a name for the map. Tick the clubs that may see the tracker. If you tick none, only you see it.
5. Click **Add**.

You can have at most 5 trackers. If the server cannot read a feed, the list shows the last poll error. Click **Edit** to change the name or the clubs. Click **Remove** to delete the tracker and its stored positions.

### Watch pilots

1. Open **Live** in the navigation.
2. Pick a club to see only its trackers, or keep **All clubs**.
3. Click **Use my location** to see the distance and bearing to each pilot. The app does not send your location to the server.
4. Click a pilot in the list or on the map to select it. Click **Navigate here** to open the map app of your phone.

The page refreshes every 30 seconds while the tab is visible. A pilot without a fix for 30 minutes is faded. A pilot with an active SOS is red and listed first.

### Save a trail as a flight

1. On the Live page, find one of your trackers. Only your own trackers have the button.
2. Click **Save trail as flight**. The app reads the last 24 hours before the last fix. A gap of more than 30 minutes ends a flight, so the app keeps only the last flight and adds it to your logbook. If a flight with the same start time is already there, the app does not add it again, also when the tracker sent more fixes since.

The altitude is the one the tracker reported. A fix without an altitude takes the last known altitude. If the tracker sent no altitude at all, the app does not save the flight.

## Community

The community shows what other pilots fly. It needs a server that offers it, otherwise the link in the navigation does not show. Highlights need no account. The other tabs need you to sign in.

### Get a public profile

1. Open **Community** in the navigation and click **Profile**.
2. Tick **Public profile** and type the name that others see, 1 to 40 characters.
3. Click **Save profile**.

Only flights you made public show your name. Without a public profile, your public flights stay anonymous and are in no feed. To leave, untick **Public profile** and save.

Some servers also offer **Show my club flights to followers in the same club**. It is off until you tick it and save. Followers who are in a club with you then see the flights that you shared with that club in their **Feed**. They see that your public name and your name in the club belong to the same person. Your flights in a club where only admins see you stay hidden from the other members.

### Follow pilots, clubs and sites

1. In **Feed**, click **+** next to a pilot name to follow the pilot.
2. In **Following**, type a site name and click **Follow site**. The name must match the site of the flights, without regard to case.
3. Click **Unfollow** in **Following** to stop.

You can follow at most 200 pilots, clubs and sites.

### Read the feed and the highlights

**Feed** lists the public flights of what you follow, newest first. It also lists club flights of followed pilots who show them to you, marked with the club name. Kudos and comments on a club flight stay in the club. Click **Load more** for older flights. A flight has highlight chips when it is special: the longest of its day in the area, a personal best of the pilot, the first flight of the pilot from a site, or the first flight of 100 km or more. **Highlights** lists such flights from all pilots, and the chips filter by kind.

Click the star to give kudos. Click **Comments** to read and add comments. You delete your own comments. The owner of a flight deletes every comment on it.

### Report and block

Click **Report** on a public flight and give a reason. Click **Block** to hide a pilot. You no longer see the flights and comments of a blocked pilot, and the pilot cannot react to your flights. The pilot is not told. To undo it, open **Following** and click **Unblock**.

## Convert

Open "Convert" in the navigation. Drop files and pick an output format (IGC, GPX, KML or GeoJSON). Then download one file or all files. The app does not sign the IGC files that it writes here. Competitions and XContest do not accept them.

## Export images and videos

Export works in the 3D and Split layout. Open the **Export** panel in the right dock of the studio.

- **Download PNG** saves the current 3D frame. Pick the aspect (16:9, 9:16, 1:1), the size and the overlays.
- **Export video…** renders an MP4.
  1. Set in and out marks at the playhead. To export the whole flight, do not set marks.
  2. Pick the aspect, the resolution, the frame rate and the quality.
  3. Choose a target length or a speed factor.
  4. Optional: add music. The video can fit the music length. Or the app trims the music to the video.
  5. Click "Render MP4". Keep the tab open until the render is complete.
- The app uses the current camera mode. Camera keys work in videos.
- Video export needs Chrome, Edge or Safari 17+.
- Map providers require attribution when you publish an image or a video. Keep the map credits overlay on.

## Backup

The Backup section is at the bottom of the logbook.

- **Export backup** saves flights, manual entries, glider profiles, saved plans, camera keys, own airspace files, settings and the list of installed plugins to one JSON file. To also save your Cesium ion and openAIP keys, tick "Include API keys". Do not share such a file.
- **Import backup** reads a file. Choose **Merge with this browser** to add the data to what is there. Choose **Replace everything** to start fresh. Reload the page to apply the restored settings.
- After an import, the logbook lists the plugins that are not installed yet. Tick the ones to install and click **Install selected**. A plugin runs with full access, so nothing installs without your tick. Grant write permissions again in the plugin settings.

Make a backup now and then. When you clear the browser data, you lose all flights.

## Sync

Sync keeps your logbook the same on several devices. It needs a server that you run yourself, see [self-hosting](self-hosting.md). Sync is off until you connect.

1. Open the logbook and find the **Sync** section above Backup.
2. Enter the server address and click **Connect**. Use `https`. Plain `http` works only for `localhost`. If the site that you use already has a server set up, the app fills in the address.
3. Sign in with your email or username and password. Or use one of the providers that the server offers. If the server has a web site, click **Create account** to sign up there.
4. The status line shows the last sync. With a server, every change goes to the server first. The app checks the server for new changes when it starts, when you return to the tab and when the network comes back. Click **Sync now** to check at once.

With a server, the server holds the main copy. Your browser keeps a copy for reading. If the server cannot be reached, the logbook is read-only. A banner tells you. Import, add, edit, delete, restore and plan saving are off until the server is back. If another device changed an item first, the app loads the new version and shows a message. Make your change again.

What syncs:

- Flights, manual entries, camera keys, saved plans and glider profiles.
- Some preferences: units, XC league and XC switch, altitude reference, glide inputs, thermal settings, airspace settings and thermal overlay settings. A change on one device shows on the others after their next sync. If two devices changed the same setting, the newer change wins. A server that cannot store preferences is skipped without a message.

What does not sync: your layouts, the language, the sync settings, your API keys and the list of installed plugins stay on each device. A backup includes them, so you can move them to another device.

**Sign out** removes your flights, camera keys and plans from this device. They stay on the server. The app asks first. Click **Export backup** in the question if you want a copy. **Disconnect** forgets the server. Your data stays on this device as local data.

When you sign in, the app compares this device with the server. If only one side has data, the app uploads or downloads it. If both sides have data, the app asks which copy to keep. **Keep this device** uploads your data and deletes the other items on the server. **Keep the server** removes the data on this device and downloads the server copy. There is no merge. **Cancel** signs you out and keeps the data on this device. If another device changed a record first, the app loads that version and you apply your change again.

### Your account

When you are signed in, the Sync section shows your account.

- **Usage:** If the server reports it, the app shows how much storage and how many flights you use. It also shows the limit. No limit is shown when the server has none. When a write goes over a limit, the app does not retry. It shows "Server storage limit reached" and keeps your flights on this device. Delete flights on the server or ask the server admin for more room.
- **Export account data:** Click it to save everything the server holds for you as `updraft-account-<date>.json`. It is the same format as a backup, so you can import it in the logbook. A server may not offer it. Then the app says so.
- **Delete account:** Type your email to confirm. The server deletes your account and all your data, including shared flights and comments. The app signs you out and keeps all data on this device as local data. If you own a club, hand it off or delete it first. The app shows a message until you do.

## Club

A club is a group on your server. You can be in several clubs. Club admins manage a club on the server's admin site. A server without one, such as the self-hosted kit, uses the `club` commands in its container. The club page needs [Sync](#sync) and a server with clubs, see [Clubs](self-hosting.md#clubs). The app shares nothing until you choose to share.

- To share a flight, click **Share** on a flight with a track in the logbook.
  - If you are in one club, the button changes to **Shared**. The flight goes to that club at once. Click the button again to unshare.
  - If you are in several clubs, **Share** opens a list. Tick **Share with** a club to share the flight with that club. Clear the tick to unshare. A flight can go to several clubs.
  - You cannot share flights that you logged by hand.
- Other members of the club see the flight in the club list. They see your pilot name, date, site, glider and the figures that the app computed from the track. They can also open the full track in the studio, read-only. The app saves nothing from the club in their logbook.
- Open **Club** from the start page. If you are in several clubs, pick the club at the top.
  - **Rankings** show gold, silver and bronze for these categories: XC points in your league, free distance, XC speed, longest flight, total airtime, most flights, highest altitude, biggest gain above takeoff, highest above ground, strongest thermal and biggest thermal gain.
  - **Flights** lists everything that is shared, newest first. Click a pilot name in a flight to open the flight in the studio. In total airtime and most flights, click the pilot name to see only the flights of that pilot. Click "Show all" to clear the filter.
  - **Badges** shows, for each pilot, a medal for every badge reached from Bronze up. Hover over a medal or focus it to see the tier and the value. The tab sorts pilots by their badge score. Only flights shared with the club count. Only the badges that you installed count.
  - **Manage** shows the club and its members. See below.
- Servers can offer shared routes. **Routes** lists the planner routes and tasks that members shared, newest first, with the author, the date, the distance and the number of points.
  - To share a route, save it in the [XC planner](#xc-planner) and select **Share with club**. The club gets a copy of the points, the task, the speed and the league. It does not get your note, date, glide settings or start point. Later changes of your plan do not change the copy.
  - **Open in planner** opens the route as a new draft. It takes the speed and the league of the route. Save it to keep it in your plans.
  - **Delete** removes a route from the club. You can delete your own routes. Admins and the owner can delete any route. Your routes also go when you leave the club.
  - Members who may not see you in the club see your route without your name.
  - On servers with club tasks, admins and the owner see **Use as task** on a route with at least 2 points. It does not show when a point after the first is a takeoff or when the last point is the start. Pick the **First day** and the **Last day**, then select **Create task**. The app proposes today and six days later. A task lasts at most 31 days. To change a task, delete it and create it again.
- Servers can offer club tasks. **Tasks** lists the tasks with their days, whether they have not begun, run or are over, the distance and the number of points.
  - Every flight that members share with the club and that was flown in these days counts. **Results** ranks the best flight of each pilot. Pilots in goal come first, by their time from the start to the end of the speed section, or to goal. Without a start cylinder the time counts from takeoff. The others follow by distance. Pilots who did not start are not listed.
  - Gates and the deadline are UTC times. A gate is the one nearest to takeoff, the deadline is the first one after takeoff. A takeoff up to 6 hours after the deadline does not count.
  - Select a pilot name to open the flight in the studio. A new flight can take some time to show. Close and open **Results** to read them again.
  - **Open in planner** opens the task as a new draft. Admins and the owner can **Delete** a task.
- Servers can offer kudos, comments and notifications. Without them, none of the following shows.
  - In **Flights**, **☆** gives kudos to a flight. Click it again to take them back. **Comments** opens the comments of the flight, oldest first. Type a comment and click **Send**. Type **@** and pick a member to mention that member. You can edit and delete your own comments. The owner of the flight and the admins of the club can delete any comment. A comment of a pilot who left the club shows **Former member**.
  - A flight opened from the club in the studio shows the same kudos and comments in the **Kudos and comments** panel, for the selected pilot.
  - A notification opens the flight in the studio when it has a track, else the club page.
  - The bell at the top of the club page shows how many notifications you have not read. Open it to read them, newest first. Clicking one opens the flight, the club page for a new application, or the logbook for a glider check. Opening the list marks everything as read.
  - In [Sync](#sync), **Notifications** lists which events the server may tell you about, for each channel the server offers. **Push notifications on this device** asks your browser for permission when you tick it. Clear it to stop push messages on this device.
- Rankings count all time. Categories for single flights show each pilot once with their best flight. The app marks your own entries with **You**.
- When you unshare a flight, the app removes it at once from the club list and the rankings. Nobody can open it any more. When you delete a flight, the same happens.

### Your club

Roles are owner, admin and member. A club has one owner. Club admins manage the club on the server's admin site, not in the app. This covers creating clubs, invite links, roles, removing members, applications, tags and ownership.

- To join, open the invite link. If you are signed out, sign in with **Sync** first. The page then shows the club. Click **Join**. If the club asks questions, answer them and click **Send application**. An admin of the club reviews it on the admin site.
- **Members** lists all pilots of the club.
- **Club tags** (servers with club tags): members see the list. The tag field of a flight in the logbook suggests these tags. In **Flights**, the **Tag** list shows only the flights with a tag.
- **Leave club** removes you from the club and your shared flights from its list. The owner cannot leave. Hand off the club first on the admin site or with the `club owner` command of the kit.

## Settings

### Units and language

The **Units** section of the **Settings** panel picks a preset (metric, imperial, aviation) or each unit on its own. Turn Settings on from the Panels menu. The language button in the top bar picks the language. The browser keeps both choices.

### Terrain and the Cesium ion token

| Terrain | Needs | Notes |
|---|---|---|
| AWS Terrain Tiles | nothing | Default without a token. Free global elevation up to zoom 15 |
| Cesium World Terrain | a free [Cesium ion](https://ion.cesium.com) token | Higher resolution. Default after you set a token. Falls back to AWS Terrain Tiles if ion fails |
| Flat | nothing | No relief |

To add a token, open the **Settings** panel, paste the token and click "Save and reload". To remove the token, leave the field empty. The browser keeps the token. It does not leave this browser.

### Airspaces and the openAIP key

Airspaces need a free key from [openaip.net](https://www.openaip.net). Enter the key under Airspaces in the Scene panel or in the planner. Then pick the classes, hide airspaces with high floors and set the opacity. Airspaces start hidden in every new session. The other settings stay.

Airspace limits in 3D follow the data:

- AGL limits follow the terrain. The terrain comes from coarse height tiles, so the volume edge can differ from the real ground by some metres.
- Flight levels use the air pressure (QNH) of the selected flight at the time of the flight. The Airspace panel shows the QNH. If the pressure cannot be loaded, the standard pressure of 1013 hPa applies. The route profile in the planner uses the pressure at the middle of the route and shows it under the chart. It takes the value at 12:00 UTC of the plan date, or the value for now when the plan has no date. The forecast reaches 16 days. For a later date the standard pressure applies. The other planner views use the standard pressure.
- FIR and UIR are not shown.

The altitude chart shows the airspaces that the selected pilot flies through, only in the altitude view. Each box spans the floor to the ceiling over the time inside the airspace. In the AGL view, the limits are drawn as height above ground. The hover lists the airspaces at the cursor time. The chart uses the same classes, floor filter and key as the 3D view. Own airspace files show in the chart in their file colour, also without a key.

#### Airspace violations

In the studio, the Airspace panel lists each time the selected flight was inside an airspace: above the floor, below the ceiling and inside the outline. Each entry shows the time, the GPS altitude, the airspace name and its limits. Select an entry to jump to that time. In the altitude chart, a red band along the bottom marks the time spans of violations.

- Airspaces from openAIP count when they are shown, except class G. Own airspace files always count while they are visible.
- Limits above ground need ground heights. While they load, or when you are offline, only a floor at the ground counts.
- Treat the list as a guide only. It uses the GPS altitude of the track and the modelled air pressure (QNH), so it is not legal proof.

### Own airspace files

Use the **Own airspace files** section in the Airspace panel to add airspaces from OpenAir files (`.txt` or `.air`). Select the file button or drop one or more files on the section. No openAIP key is needed.

- Each file has a checkbox to show or hide it, a colour, the number of airspaces and a delete button.
- The files show in the studio map, in 3D and on the planner map. The class filter and the floor filter of openAIP do not apply to them. The opacity does.
- Click the map to see the name, class and limits.
- Lines that cannot be read are listed under the file name, for example "2 lines skipped: line 14: bad coordinate". An airspace with such a line is left out. The other airspaces of the file stay.
- The files stay in this browser and never leave it. A backup includes them.

Always check the official charts.

## Install and offline use

- To install updraft, use the address bar or the menu of the browser ("Install app" or "Add to home screen").
- After the app loads, the logbook, the converter and the stored flights work offline. With a server, the logbook is read-only while offline. Maps, terrain and the 3D view need the network.
- When a new version is out, a banner offers to reload.
- On Chromium, the installed app can open track files from the desktop.

## Privacy

- Without sync, updraft runs fully in your browser on your device. No server stores your data.
- Without sync, the app reads and analyses flight files on your device. It never uploads them.
- The browser keeps flights, settings, API keys and your own airspace files (IndexedDB and local storage).
- With [Sync](#sync) on, the data in the picture below goes to the server that you connect to. This includes the original flight file. Flights that you share go to a club on that server.
- There is no updraft account, no tracking and no analytics. The server has its own accounts. Its admin runs it.
- Backups and exports are files that you save yourself.
- The camera image of the QR scanner never leaves your device. The app reads the code on your device and keeps no picture.
- The position from the my-location button of the planner map stays on your device.

![Data on the device and on the server.](diagrams/local-vs-server.svg)

A text version is in [What stays on the device](self-hosting.md#what-stays-on-the-device).

The map needs tiles from public servers. These servers see your IP address and the map area that you look at. They never see your flight track, except Open-Meteo, which gets one position and date:

- Satellite imagery: Esri (ArcGIS Online)
- Street map: OpenStreetMap
- Terrain heights: AWS open data (Terrarium tiles). The Coach advice in the logbook loads the tiles under the 20 newest flights of the selection. The server sees those areas.
- Airspaces: OpenAIP
- Air pressure for flight levels: Open-Meteo, while airspaces are shown in the studio or the route profile is open. It sees the rough position and the date of the selected flight or of the plan.
- Thermals and skyways: thermal.kk7.ch
- 3D terrain and imagery: Cesium ion, only if you add an ion token
- Place search: Photon (photon.komoot.io), only while you type in the planner search box. It sees what you type.

The Forecast panel tells the lee side of a foehn by the river basin of a place. Places in the basins of the north, like Rhône, Rhine, Inn, Salzach and Enns, are in the lee of a south foehn. Places in the basins of the south, like Po, Adige, Drau and Mur, are in the lee of a north foehn. A place next to a pass can count on either side. The basin grid ships with the app and needs no request. It comes from the AWS Terrarium tiles (Terrain: Mapzen, AWS Terrain Tiles).

## Troubleshooting

- **Flights are gone**: The browser data was cleared, or you use another browser, profile or private window. Restore a backup.
- **The 3D view does not load**: The browser needs WebGL. Try another browser or update the graphics driver. 2D still works.
- **The track floats or sinks into the ground**: Some loggers record a different height reference. updraft shifts each track by at most ±150 m so that takeoff is on the ground.
- **The API key is not saved**: The browser blocks site storage. Allow storage for the site.
- **A studio link shows no flights**: Studio links work only in the browser that holds the flights.
