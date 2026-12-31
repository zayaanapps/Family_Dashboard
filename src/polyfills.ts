// Lightweight compatibility polyfills for Android System WebView versions
// that predate ES2024–ES2026 APIs used by dependencies such as pdfjs-dist.

const MapProto = Map.prototype as unknown as {
  getOrInsert?: (key: unknown, defaultValue: unknown) => unknown;
  getOrInsertComputed?: (key: unknown, callbackfn: (key: unknown) => unknown) => unknown;
};

if (typeof MapProto.getOrInsert !== 'function') {
  Object.defineProperty(Map.prototype, 'getOrInsert', {
    configurable: true,
    writable: true,
    value: function <K, V>(this: Map<K, V>, key: K, defaultValue: V): V {
      if (this.has(key)) {
        return this.get(key) as V;
      }
      this.set(key, defaultValue);
      return defaultValue;
    },
  });
}

if (typeof MapProto.getOrInsertComputed !== 'function') {
  Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
    configurable: true,
    writable: true,
    value: function <K, V>(this: Map<K, V>, key: K, callbackfn: (key: K) => V): V {
      if (this.has(key)) {
        return this.get(key) as V;
      }
      const value = callbackfn(key);
      this.set(key, value);
      return value;
    },
  });
}

const WeakMapProto = WeakMap.prototype as unknown as {
  getOrInsert?: (key: object, defaultValue: unknown) => unknown;
  getOrInsertComputed?: (key: object, callbackfn: (key: object) => unknown) => unknown;
};

if (typeof WeakMapProto.getOrInsert !== 'function') {
  Object.defineProperty(WeakMap.prototype, 'getOrInsert', {
    configurable: true,
    writable: true,
    value: function <K extends object, V>(this: WeakMap<K, V>, key: K, defaultValue: V): V {
      if (this.has(key)) {
        return this.get(key) as V;
      }
      this.set(key, defaultValue);
      return defaultValue;
    },
  });
}

if (typeof WeakMapProto.getOrInsertComputed !== 'function') {
  Object.defineProperty(WeakMap.prototype, 'getOrInsertComputed', {
    configurable: true,
    writable: true,
    value: function <K extends object, V>(this: WeakMap<K, V>, key: K, callbackfn: (key: K) => V): V {
      if (this.has(key)) {
        return this.get(key) as V;
      }
      const value = callbackfn(key);
      this.set(key, value);
      return value;
    },
  });
}

const PromiseCtor = Promise as unknown as {
  withResolvers?: <T>() => {
    promise: Promise<T>;
    resolve: (value: T | PromiseLike<T>) => void;
    reject: (reason?: unknown) => void;
  };
  try?: <T>(fn: (...args: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) => Promise<T>;
};

if (typeof PromiseCtor.withResolvers !== 'function') {
  PromiseCtor.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return {promise, resolve, reject};
  };
}

if (typeof PromiseCtor.try !== 'function') {
  PromiseCtor.try = function <T>(
    fn: (...args: unknown[]) => T | PromiseLike<T>,
    ...args: unknown[]
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(fn(...args));
    });
  };
}

const URLCtor = URL as unknown as {
  parse?: (url: string, base?: string) => URL | null;
};

if (typeof URLCtor.parse !== 'function') {
  URLCtor.parse = function (url: string, base?: string): URL | null {
    try {
      return base !== undefined ? new URL(url, base) : new URL(url);
    } catch {
      return null;
    }
  };
}
