function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function toIpcSafeValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;

  const valueType = typeof value;
  if (valueType === 'string' || valueType === 'number' || valueType === 'boolean') return value;
  if (valueType === 'bigint') return value.toString();
  if (valueType === 'symbol' || valueType === 'function') return String(value);

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }

  if (Buffer.isBuffer(value)) {
    return `[Buffer ${value.byteLength} bytes]`;
  }

  if (value instanceof ArrayBuffer) {
    return `[ArrayBuffer ${value.byteLength} bytes]`;
  }

  if (ArrayBuffer.isView(value)) {
    return `[${value.constructor.name} ${value.byteLength} bytes]`;
  }

  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => toIpcSafeValue(item, seen));
  }

  if (value instanceof Map) {
    return Object.fromEntries(
      Array.from(value.entries()).map(([key, mapValue]) => [
        String(key),
        toIpcSafeValue(mapValue, seen),
      ]),
    );
  }

  if (value instanceof Set) {
    return Array.from(value.values()).map((item) => toIpcSafeValue(item, seen));
  }

  const source = isPlainObject(value) ? value : Object.fromEntries(
    Object.entries(value as Record<string, unknown>),
  );

  return Object.fromEntries(
    Object.entries(source).map(([key, objectValue]) => [
      key,
      toIpcSafeValue(objectValue, seen),
    ]),
  );
}

export function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(toIpcSafeValue(value));
  } catch {
    return String(value);
  }
}
