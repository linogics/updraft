# Plugins

This page explains how to write a plugin. To use plugins as a user, see [help.md](../help.md#plugins). For the feature list, see [features.md](../features.md).

![Plugins in the app: the app imports a plugin module from its URL and keeps a copy of the code in the Cache API. The plugin list and grants stay in localStorage. Each kind of plugin has its own host page. Service plugins provide services and other plugins require them through the service registry. The app provides the core services. Calls to write methods need a grant.](../diagrams/plugins.svg)

<details>
<summary>Text version</summary>

1. A plugin is an ES module at a URL. The app imports it with `import()` when a host needs it.
2. The app stores a copy of the plugin code in the Cache API, for offline use.
3. The app keeps the plugin list and the grants in `localStorage`, on each device. They are never synced.
4. Each kind has its own host. A `studio` plugin shows in the studio page and in the planner. An `xc-planner` plugin adds export buttons to the planner. Its leagues apply app wide. A `converter` plugin shows in the converter page. A `badge` plugin shows in the logbook Achievements panel. A `service` plugin is imported when the app starts and works on any page.
5. A plugin lists services in `provides`. Each service has a JSON Schema and a factory. The service registry holds them. Other plugins list services in `requires` and call them with `ctx.use`.
6. The app provides the core services `updraft/flights@1`, `updraft/prefs@1` and `updraft/sync@1` on every page.
7. A call to a write method needs a grant. The user gives consent when the plugin is added and can revoke it later.

</details>

## What a plugin is

A plugin is one ES module in plain JavaScript. Its default export describes what the plugin adds to the app. There is no build step and no package to install. You can write the file by hand. You can also bundle your own code into one file with any tool you like.

The app imports the module into the app page with `import()`. The plugin runs inside the page with full trust. It can read everything that the page can read, including all your flights. See [Security](#security).

## Kinds

The `kind` field says what a plugin extends. Each kind has its own guide, its own generated API reference, runnable examples and its own `apiVersion`.

| Kind         | Adds                                            | Guide                                | API reference                           |
| ------------ | ----------------------------------------------- | ------------------------------------ | --------------------------------------- |
| `studio`     | A panel in a dock of the studio or the planner. | [studio](studio/README.md)           | [api](studio/api.md)                    |
| `service`    | A headless service other plugins can use.       | [service](service/README.md)         | [api](service/api.md)                   |
| `converter`  | A track file format the app can read or write.  | [converter](converter/README.md)     | [api](converter/api.md)                 |
| `xc-planner` | Export buttons and scoring leagues.             | [xc-planner](xc-planner/README.md)   | [api](xc-planner/api.md)                |
| `badge`      | Tiered achievements for the logbook.            | [badge](badge/README.md)             | [api](badge/api.md)                     |

A server is not a plugin. Any server that follows the [server spec v2](../server/README.md) works with the app as it is.

The full typed contract is `/updraft-plugin.d.ts` on the deployed app. Its source is `src/lib/plugins/api.d.ts`. JavaScript plugins can use it in JSDoc, for example `/** @param {import('./updraft-plugin.d.ts').PluginContext} ctx */`. The API reference pages are generated from it, so they cannot differ from the contract.

## Quick start

Save this as `hello.js`:

```js
export default {
  id: 'me/hello',
  name: 'Hello',
  kind: 'studio',
  apiVersion: 2,
  dock: 'right',
  requires: ['updraft/studio@1'],
  mount(el, ctx) {
    const studio = ctx.use('updraft/studio@1');
    const draw = () => {
      el.textContent = `Time ${studio.time()} ms, ${studio.flights().length} flights`;
    };

    const stop = studio.on('time', draw);
    draw();
    return stop;
  }
};
```

Serve the file from any static host that sends CORS headers, see [Hosting and CORS](#hosting-and-cors). To serve it locally, run this command:

```sh
npx serve --cors
```

This command serves the current folder at `http://localhost:3000`. GitHub Pages also works, because it sends `Access-Control-Allow-Origin: *`.

Then add the plugin:

1. Open the studio.
2. Choose **Panels**, then **Add plugin...**.
3. Paste `http://localhost:3000/hello.js`.
4. Press **Add**.

The panel appears in the dock that you named.

## Example plugins

The app serves one or more examples for each kind. Use them to try the plugin dialog or to test a change to the app. Copy a URL into **Add plugin...** on a page that takes the kind:

| Kind       | URL                                                      | Source                                                                   |
| ---------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| studio     | `https://updraft.linogics.io/plugins/studio/example.js`  | [studio/example.js](../../static/plugins/studio/example.js)              |
| studio     | `https://updraft.linogics.io/plugins/studio/compass.js`  | [studio/compass.js](../../static/plugins/studio/compass.js)              |
| service    | `https://updraft.linogics.io/plugins/service/wind.js`    | [service/wind.js](../../static/plugins/service/wind.js)                  |
| converter  | `https://updraft.linogics.io/plugins/converter/csv.js`   | [converter/csv.js](../../static/plugins/converter/csv.js)                |
| xc-planner | `https://updraft.linogics.io/plugins/xc-planner/csv-route.js`   | [xc-planner/csv-route.js](../../static/plugins/xc-planner/csv-route.js)     |
| xc-planner | `https://updraft.linogics.io/plugins/xc-planner/club-league.js` | [xc-planner/club-league.js](../../static/plugins/xc-planner/club-league.js) |
| badge      | `https://updraft.linogics.io/plugins/badge/long-flights.js`     | [badge/long-flights.js](../../static/plugins/badge/long-flights.js)         |

- The files are in `static/plugins/<kind>/`. A release deploys them with the app. A change goes live with the next release.
- A self-hosted app or `npm run dev` serves the same files at `/plugins/<kind>/<name>.js` on its own origin.
- The guide of each kind explains its examples.
- The unit tests load every file in `static/plugins/` and check the contract. Add a new example to the folder of its kind and the tests check it too.

## Module contract

The default export is an object. The app checks it when you add the plugin. It shows the message of the first problem in the dialog.

Fields of every kind:

| Field      | Type                                                                           | Rule                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | `string`                                                                       | `vendor/name`, each part matches `[a-z0-9-]{1,40}`, for example `acme/wind-panel`. Unique among plugins of all kinds and bundled plugins. Stable. The vendor `updraft` is reserved for bundled plugins. Added plugins cannot use it. |
| `name`     | `string`                                                                       | Not blank. Shown to the user, for example as the panel title.                                                                                                                                                          |
| `kind`     | `'studio' \| 'service' \| 'converter' \| 'xc-planner' \| 'badge'` | What the plugin extends.                                                                                                                                                                                               |
| `apiVersion` | `number`                                                                     | Per kind, see [Versioning](#versioning).                                                                                                                                                                               |
| `provides` | `Record<string, { schema, create }>`                                           | Optional. Services that this plugin offers, see [service](service/README.md).                                                                                                                                               |
| `requires` | `string[]`                                                                     | Optional. Services that this plugin uses. `ctx.use` gives only these services.                                                                                                                                                   |

The guide of each kind lists the fields of that kind. These checks apply to all kinds:

- `"id" must look like "vendor/name", each part 1 to 40 characters from a-z, 0-9 and "-".`
- `"name" must be a non-empty string.`
- `"kind" must be one of "studio", "service", "converter", "xc-planner", "badge".`
- `"provides" must be an object of services, each with a schema and a create factory.` and `The factory "create" of "x" must be a function.`
- `The service name "x" must look like "vendor/service@1", with a-z, 0-9 and "-".`
- `"requires" must be a list of service names like "vendor/service@1".`

## ctx

Only a studio panel gets a full `ctx`. It has `use(name)`, `overlay` and `need(kind)`, see [studio](studio/README.md#ctx-reference). A service factory gets a smaller context with `use(name)` only, see [service](service/README.md). Headless kinds without services have no `ctx`.

## Lifecycle

- The app knows an added plugin by its URL, id, name and the fields that it needs to list the plugin. Examples are the dock of a panel and the extensions of a converter. The app imports the module when it needs it, so an unused plugin costs nothing. The app imports service plugins when it starts. Each guide gives the details.
- The app imports the module once per page load. After you change the file, reload the page to get the new version.
- When you remove a plugin, the app removes its entry, its layout slot, its services and its stored copy.

## Errors

The app never lets a plugin break other panels. This table lists the errors that can occur while you add a plugin:

| Failure                                    | What the user sees                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Bad URL                                    | In the dialog: "The address must be a valid http or https URL."                                                               |
| Same URL added twice                       | In the dialog: "This plugin is already added."                                                                                |
| Import error (network, CORS, syntax error) | In the dialog: "Could not load the plugin." followed by the browser message. Nothing is added.                                |
| Contract error (missing or bad field)      | In the dialog, the message of the first problem, for example `"dock" must be "left", "right" or "bottom".`. Nothing is added. |
| Page does not accept the kind              | In the dialog: "This page only accepts X plugins."                                                                            |
| Id already used                            | In the dialog: `The id "..." is already in use.`                                                                              |
| Reserved `updraft/` id or service          | In the dialog: `The id "..." is reserved, "updraft/" is for bundled plugins.`                                                 |
| Service name already provided              | In the dialog: `Service "..." is already provided by "...".`                                                                  |

The app shows runtime errors where the plugin works, see the guide of the kind. The app also logs every error to the browser console with the plugin id.

A plugin that was added earlier can fail to load later. For example, the host can be gone or the `id` in the file can change. Such a plugin fails in its own place only. The rest of the app keeps working.

## Offline and hosting

- Serve the plugin as one bundled file. The app stores only that file for offline use. A plugin that imports other files from the network does not work offline.
- The host must send CORS headers and a JavaScript content type, see [Hosting and CORS](#hosting-and-cors).
- The app stores a copy of the file in the browser when you add the plugin. The service worker loads plugins network first. An update on your host is used as soon as the host is reachable. The service worker uses the stored copy only when the network is not available. The app refreshes the copy on every successful load. It deletes the copy when you remove the plugin.
- The app makes the copy on a best effort basis. If the copy fails, the plugin still works online and a warning goes to the console.
- Files in the `static/plugins/` folder of the app are part of the app. They are available offline with the app.
- The app accepts only `https` URLs. It accepts plain `http` only for `localhost` and `127.0.0.1`.

## Hosting and CORS

The app loads a plugin with `import(url)`. The browser applies two checks to a module from another origin:

1. CORS. The response must have the header `Access-Control-Allow-Origin: *` or the origin of the app.
2. Content type. The response must have a JavaScript type, for example `Content-Type: text/javascript`. With `X-Content-Type-Options: nosniff`, the browser refuses any other type.

The host of the plugin controls these headers. The app cannot change them. The browser has no setting that trusts a domain for CORS.

| Host                           | Result | What to do                                                                                                |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------- |
| `raw.githubusercontent.com`    | Fails  | It sends `text/plain` with `nosniff`. Use jsDelivr or GitHub Pages instead.                               |
| jsDelivr, files from GitHub    | Works  | Use `https://cdn.jsdelivr.net/gh/<user>/<repo>@<tag>/<file>.js`. Use a tag, a branch URL is cached.       |
| GitHub Pages                   | Works  | It sends `Access-Control-Allow-Origin: *` and the correct type.                                           |
| Your own server                | Works  | Add `Access-Control-Allow-Origin: *` for the file. Make sure the server sends `text/javascript` for `.js`. |
| The origin of the app          | Works  | Put the file in `static/plugins/` of a self-hosted app. Files from the same origin need no CORS header.   |
| Your machine                   | Works  | Run `npx serve --cors` and use `http://localhost:3000/<file>.js`.                                         |

Header examples for your own server:

```nginx
location ~ \.js$ {
    add_header Access-Control-Allow-Origin *;
}
```

```caddy
@plugins path *.js
header @plugins Access-Control-Allow-Origin *
```

### Find the cause

The dialog shows "Could not load the plugin." followed by the browser message. Open the browser console for the full error:

- "blocked by CORS policy" or "No 'Access-Control-Allow-Origin' header": the host does not send the CORS header.
- "Expected a JavaScript module script" or "disallowed MIME type": the host sends a wrong content type.
- "Failed to fetch dynamically imported module" with no other message: the URL is wrong, the host is down or the network blocks it. Open the URL in a new tab to check.

To test the response headers, run this command:

```sh
curl -sI -H 'Origin: https://updraft.linogics.io' https://example.com/plugin.js
```

The output must have `access-control-allow-origin` and a `content-type` with `javascript`.

### Workarounds for tests only

Use these only on a test machine. They turn off a protection of the browser.

- A browser extension that adds CORS headers. Limit it to the plugin host.
- Chrome started with `--disable-web-security --user-data-dir=<new empty folder>`. This turns off the same-origin policy for that browser profile.

Do not ask users to do this. Fix the host instead.

## Versioning

Every kind of plugin has its own `apiVersion`. The studio kind is at `2`. The service, converter, xc-planner and badge kinds are at `1`. The app supports exactly these values. The app refuses a plugin with any other value, or with no value. An example message is "Unsupported apiVersion X, this studio supports 2." The app does not mount the plugin. Version 2 of the studio kind replaced the data members of `ctx` (`flights`, `time`, `selectedId`, `units`, `seek`, `select`, `viewer`) with `ctx.use('updraft/studio@1')`. The app does not support version 1 studio plugins.

## Permissions

An installed plugin can read every service in its `requires` without asking. A call to a method that writes (`access: 'write'` in the service schema) needs the consent of the user. When you add a plugin that requires services with write methods, the dialog lists them. Each service has one checkbox, and all boxes are checked. You confirm or cancel. The app stores the allowed services with the plugin. You can change them at any time in the plugin settings next to Uninstall. The change applies on the next call. A write call without a grant throws `Error('<plugin id> may not change <service>. Allow it in the plugin settings.')`. A plugin that has no grants can still read. An example is a plugin that was stored before grants existed. Bundled plugins (ids under `updraft/`) and the app are exempt. A plugin that calls a service that it provides itself is also exempt.

## Security

A plugin is code from the internet that runs in the app page. There is no sandbox. It has the same access as the app itself. This includes every flight stored in this browser, the network and the page content. The app cannot see what a plugin does.

- Add only plugins from authors that you trust. Ideally, you or someone that you trust has read the source.
- A URL that points to a mutable file can change at any time. The app loads the current version on every load. To keep the file as you reviewed it, copy it to a host that you control.
- Subresource Integrity cannot protect a URL that the user types in, so the app does not check a hash.
- Plugin authors must not send flight data anywhere without telling the user.

The dialog shows a warning before you add a plugin. When you remove a plugin, the app removes its entry, its layout slot and its stored copy.
