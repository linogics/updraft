# Converter plugins

A `converter` plugin teaches the app one track file format. It can read files (`read`), write files (`write`), or do both. The app converts through its own flight model, so a plugin never talks to another format directly. The app loses all data that `PluginTrack` has no field for.

- Where it runs: wherever the app opens or writes track files. These places are the converter page and the logbook and studio import.
- How to load it: use **Add format** on the converter page. That page accepts only converter plugins.
- Reference: [API reference](api.md).

## Fields

`apiVersion` is `1`. Every field of [every kind](../README.md#module-contract) applies as well.

| Field        | Type                                                    | Rule                                                                                                                                 |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `kind`       | `'converter'`                                           | Required.                                                                                                                            |
| `apiVersion` | `1`                                                     | Required.                                                                                                                            |
| `label`      | `string`                                                | Required. Format name shown to the user, for example `IGC`. Not blank.                                                               |
| `extensions` | `string[]`                                              | Required. Lower case, without the dot, 1 to 10 characters from `[a-z0-9]`, no duplicates. Written files use the first one.            |
| `mime`       | `string`                                                | Optional, not blank. Media type of written files. Defaults to `application/octet-stream`.                                            |
| `read`       | `(file: File) => PluginTrack \| Promise<PluginTrack>`   | Optional.                                                                                                                            |
| `write`      | `(track: PluginTrack) => string \| Uint8Array`          | Optional. At least one of `read` and `write` is needed.                                                                              |

Validation messages:

- `Unsupported apiVersion X, converters support 1.`
- `"label" must be a non-empty string.`
- `"extensions" must be a list of unique lower case extensions, 1 to 10 characters from a-z and 0-9.`
- `"mime" must be a non-empty string.`
- `"read" must be a function.` and `"write" must be a function.`
- `A converter must have "read" or "write".`
- `The extension ".x" is already handled by NAME.` The app shows this message when another converter handles the extension. That converter can be a bundled converter or an earlier added converter.

## Behaviour

- Readers run wherever the app opens track files. Writers appear in the target list of the converter page. They write with the first extension.
- `read` gets a `File` and returns a `PluginTrack`, or a promise of a `PluginTrack`. When the file is not valid, throw an `Error` with a message for the user.
- The app checks every reader result. `date` must be `YYYY-MM-DD`. There must be at least one fix. All numbers must be finite. `lat` and `lon` must be in range. `t` must never decrease. The app copies the fields that it knows. It assigns `id` and the file name itself. A bad result becomes an error for that file.
- `write` returns a string (stored as UTF-8) or a `Uint8Array`.
- Times are Unix ms, altitude is in metres and positions are in degrees.
- The bundled formats (IGC, GPX, KML, GeoJSON, TRK, FIT, FlySight) are converters too. They cannot be removed.
- If a file has no known extension, the app reads its first 1 KB to find a bundled format. Installed converters match by extension only.
- Users remove converters on the converter page.

## Example

[static/plugins/converter/csv.js](../../../static/plugins/converter/csv.js) reads and writes a plain CSV with the columns `t, lat, lon, alt` and no header.

- `label`, `extensions: ['csv']` and `mime: 'text/csv'` describe the format.
- `read(file)` splits the text into rows of numbers. The pilot is the file name without its extension. Glider and site are `null`. The date comes from the first fix. Every row becomes a fix.
- `write(track)` joins the fixes back into the same four columns.

The test `src/lib/plugins/examples.test.ts` checks that the example validates and that a written track reads back unchanged.
