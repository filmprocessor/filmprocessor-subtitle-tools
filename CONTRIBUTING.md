# Contributing

Run `npm ci --ignore-scripts`, `npm test`, and `node examples/convert.js`.
Use synthetic fixtures. Keep this package limited to general format handling.
Do not add product policies, QC verdicts, automatic cue repair, display tolerances,
processing presets or application integration. Document unsupported constructs
and reject unsupported timing instead of silently changing its meaning.
