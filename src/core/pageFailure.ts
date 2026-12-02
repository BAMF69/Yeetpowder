const EXTENSION_SOURCE = /^(?:chrome|moz|safari-web)-extension:\/\/[\w.-]+(?:[/?#:]|$)/i;

function firstStackSource(reason: unknown): string | undefined {
  if (typeof reason !== "object" || reason === null) return;

  try {
    const stack = (reason as { stack?: unknown }).stack;
    if (typeof stack !== "string") return;

    // Chromium includes the error message before its frames, even when it spans several lines.
    const header = Error.prototype.toString.call(reason) + "\n";
    const frames = stack.startsWith(header) ? stack.slice(header.length) : stack;
    for (const line of frames.split("\n")) {
      const frame = line.trim();
      if (frame.startsWith("at ")) {
        const location = frame.slice(3).replace(/^async /, "");
        return /^[\w+.-]+:\//.test(location) ? location : (location.split(" (")[1] ?? location);
      }
      // Firefox and Safari put the source after @, including an empty function name.
      const source = /^[^@]*@(.*)$/.exec(frame)?.[1];
      if (source !== undefined) return source;
    }
  } catch {
    // Some rejection values do not allow reading their properties.
  }
}

/** Ignore only failures with a browser-extension source, never a later caller in a mixed stack. */
export function isExtensionFailure(reason: unknown, filename = ""): boolean {
  if (filename && !EXTENSION_SOURCE.test(filename)) return false;
  const source = firstStackSource(reason);
  return EXTENSION_SOURCE.test(source ?? filename);
}
