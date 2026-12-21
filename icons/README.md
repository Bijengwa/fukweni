# Icons

We use our own copy of **Lucide** icons (https://lucide.dev), ISC licence (free to use, including in a paid app;
keep `LICENSE-lucide.txt`). Nothing is loaded from the internet at run time.

- Source: npm package `lucide-static` 1.94.0, checked against its published integrity hash
  `sha512-g/BZwgqPboPZwtf7CUJgHCK//zBBzVB4xbFRSBEgY6vad5fFY+YkgIWvRtsxQHnW8QM1WlAkrL/wD48xk8QmuQ==`.
- `icons.txt` lists the icons we use. `lucide/` holds the cleaned SVG files.
- `build.mjs` checks every file against a strict allowlist: only `<svg>` with Lucide's fixed settings, and only
  path, circle, rect, line, polyline, polygon and ellipse with number-only values. Scripts, styles, links, images,
  events, comments and anything unknown stop the build.
- The app does not parse SVG text. `build.mjs` turns the icons into plain data (`mobile/src/components/icon-data.ts`),
  drawn by `<Icon name="church" />` in `mobile/src/components/icon.tsx`.

To add an icon: add its Lucide name to `icons.txt`, then

```
npm pack lucide-static@1.94.0
tar -xzf lucide-static-1.94.0.tgz
node icons/build.mjs ./package
```
