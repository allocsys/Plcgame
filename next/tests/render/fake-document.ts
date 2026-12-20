// Import for its side effect: a bare `document` whose canvases are inert, so
// renderer tests can draw the village (its well and mine bake sprites).
const g = globalThis as { document?: unknown };
if (g.document === undefined) {
  const noop = new Proxy({} as Record<string, unknown>, {
    get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
    set: () => true,
  });
  g.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => noop }),
  };
}
export {};
