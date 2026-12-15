# vendor/

`three.module.min.js` is a trimmed, minified ESM bundle of three.js **0.187.0** (MIT, see `LICENSE-three.txt`).
Only the classes listed in `three-entry.js` are exported, which keeps it small (about 140 KB gzipped).

Rebuild (or add a class to the export list):

```sh
npm pack three@0.187.0 && tar xzf three-0.187.0.tgz
npm i esbuild
npx esbuild vendor/three-entry.js --bundle --minify --format=esm \
  --alias:three=./package/build/three.module.js --legal-comments=none \
  --outfile=vendor/three.module.min.js
```

Pick a three.js release that is at least two weeks old when upgrading.
