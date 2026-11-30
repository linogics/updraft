import { type TaskMeta, writeRouteGpx, writeXctsk } from '#lib/domain/task';
import { writeCup, writeFormatGeo, writeKmlTask, writeXcsoarTask } from '#lib/domain/taskFormats';
import { m } from '#lib/paraglide/messages';

import type { XcPlannerPlugin } from '../xcPlannerKind';

export default {
  id: 'updraft/tasks',
  name: 'Task files',
  kind: 'xc-planner',
  apiVersion: 1,
  exports: [
    {
      label: 'XCTrack task',
      extension: 'xctsk',
      mime: 'application/json',
      write: (r) => writeXctsk([...r.points], r.task as TaskMeta)
    },
    {
      label: 'GPX route',
      extension: 'gpx',
      mime: 'application/gpx+xml',
      write: (r) => writeRouteGpx([...r.points], m.home_planner_title())
    },
    {
      label: 'SeeYou task',
      extension: 'cup',
      mime: 'text/plain',
      write: (r) => writeCup([...r.points], r.task as TaskMeta, m.home_planner_title())
    },
    {
      label: 'XCSoar task',
      extension: 'tsk',
      mime: 'application/xml',
      write: (r) => writeXcsoarTask([...r.points], r.task as TaskMeta, m.home_planner_title())
    },
    {
      label: 'Google Earth KML',
      extension: 'kml',
      mime: 'application/vnd.google-earth.kml+xml',
      write: (r) => writeKmlTask([...r.points], r.task as TaskMeta, m.home_planner_title())
    },
    {
      label: 'FormatGEO waypoints',
      extension: 'wpt',
      mime: 'text/plain',
      write: (r) => writeFormatGeo([...r.points], r.task as TaskMeta, m.home_planner_title())
    }
  ]
} satisfies XcPlannerPlugin;
