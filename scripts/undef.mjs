// A capitalized name used as Name. or Name( must be imported, declared in the file, or a known
// global. Module imports are file-scoped, so a name another file imports does not exist here.
// A light scan, not a parser: no dependencies, used by check.mjs.
const GLOBALS = new Set(["Math", "JSON", "Object", "Array", "String", "Number", "Boolean", "Promise", "Set", "Map", "WeakMap", "WeakSet", "Date", "RegExp", "Error", "TypeError", "RangeError", "Symbol", "BigInt", "Intl", "URL", "URLSearchParams", "Blob", "File", "FileReader", "Image", "Audio", "AudioContext", "CanvasRenderingContext2D", "HTMLElement", "Event", "CustomEvent", "KeyboardEvent", "PointerEvent", "TouchEvent", "MutationObserver", "ResizeObserver", "IntersectionObserver", "DOMParser", "XMLHttpRequest", "FormData", "Headers", "Request", "Response", "AbortController", "TextEncoder", "TextDecoder", "Uint8Array", "Uint16Array", "Uint32Array", "Int8Array", "Int16Array", "Int32Array", "Float32Array", "Float64Array", "ArrayBuffer", "DataView", "Reflect", "Proxy", "NaN", "Infinity", "Option", "Node", "Element", "EventTarget", "DocumentFragment", "HTMLCanvasElement", "Path2D", "DOMRect", "Worker", "BroadcastChannel", "MessageChannel", "Performance", "Crypto", "Storage", "Location", "History", "Navigator", "Screen", "Window"]);

// Comments and strings are matched in one pass, left to right, so a quote inside a comment
// ("what's") does not open a string and hide the code after it. Template ${...} parts stay.
const SKIP = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;
const blank = m => m[0] == "/" ? " " : m[0] == "`" ? '""' + (m.match(/\$\{[^{}]*\}/g) || []).join(";") : '""';

export function undefinedNames(source) {
  const code = source.replace(SKIP, blank);
  const declared = new Set(GLOBALS);
  const add = name => { if (/^[A-Za-z_$][\w$]*$/.test(name)) declared.add(name) };
  const list = (body, pick) => body.split(",").forEach(part => add(pick(part).trim()));
  const target = part => part.split(":").pop().split("=")[0];
  for (const m of code.matchAll(/\bimport\s+([A-Za-z_$][\w$]*)\s*(?:,|from)/g)) add(m[1]);
  for (const m of code.matchAll(/\bimport\s*\{([^}]*)\}/g)) list(m[1], p => p.trim().split(/\s+as\s+/).pop());
  for (const m of code.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
  // Destructuring, including a second one after a comma: const a = x, { B } = y;
  for (const m of code.matchAll(/(?:\b(?:const|let|var)\s*\{([^}]*)\}|,\s*\{([^{}]*)\}\s*=(?!=))/g)) list(m[1] ?? m[2], target);
  for (const m of code.matchAll(/\(\{([^}]*)\}\)\s*=>/g)) list(m[1], target);
  for (const m of code.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/g)) list(m[1], p => p.split("=")[0]);
  for (const line of code.split("\n")) if (/\b(?:const|let|var)\b/.test(line))
    for (const m of line.matchAll(/(?:^|[,;])\s*([A-Z][\w$]*)\s*=(?!=)/g)) add(m[1]);
  const used = [...code.matchAll(/(?<![\w$.])([A-Z][\w$]*)\s*(?=[.(])/g)].map(m => m[1]);
  return [...new Set(used.filter(name => !declared.has(name)))];
}
