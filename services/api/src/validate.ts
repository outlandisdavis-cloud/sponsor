/**
 * Minimal schema validator. No dependency, no magic: every route declares its
 * shape, unknown keys are dropped, and every failure carries a path.
 */

export class ValidationError extends Error {
  path: string;

  constructor(message: string, path = '$') {
    super(`${path}: ${message}`);
    this.name = 'ValidationError';
    this.path = path;
  }
}

export interface Schema<T> {
  parse(value: unknown, path?: string): T;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

export function object<T extends Record<string, Schema<unknown>>>(
  shape: T,
): Schema<{ [K in keyof T]: Infer<T[K]> }> {
  return {
    parse(value, path = '$') {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new ValidationError('expected object', path);
      }
      const source = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [key, schema] of Object.entries(shape) as [keyof T & string, Schema<unknown>][]) {
        out[key] = schema.parse(source[key], `${path}.${key}`);
      }
      return out as { [K in keyof T]: Infer<T[K]> };
    },
  };
}

export function string(options: { min?: number; max?: number } = {}): Schema<string> {
  return {
    parse(value, path = '$') {
      if (typeof value !== 'string') throw new ValidationError('expected string', path);
      if (options.min !== undefined && value.length < options.min) {
        throw new ValidationError(`expected at least ${options.min} characters`, path);
      }
      if (options.max !== undefined && value.length > options.max) {
        throw new ValidationError(`expected at most ${options.max} characters`, path);
      }
      return value;
    },
  };
}

export function number(options: { min?: number; max?: number; int?: boolean } = {}): Schema<number> {
  return {
    parse(value, path = '$') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new ValidationError('expected finite number', path);
      }
      if (options.int && !Number.isInteger(value)) {
        throw new ValidationError('expected integer', path);
      }
      if (options.min !== undefined && value < options.min) {
        throw new ValidationError(`expected >= ${options.min}`, path);
      }
      if (options.max !== undefined && value > options.max) {
        throw new ValidationError(`expected <= ${options.max}`, path);
      }
      return value;
    },
  };
}

export function boolean(): Schema<boolean> {
  return {
    parse(value, path = '$') {
      if (typeof value !== 'boolean') throw new ValidationError('expected boolean', path);
      return value;
    },
  };
}

export function oneOf<const T extends readonly string[]>(values: T): Schema<T[number]> {
  return {
    parse(value, path = '$') {
      if (typeof value !== 'string' || !values.includes(value as T[number])) {
        throw new ValidationError(`expected one of ${values.join(', ')}`, path);
      }
      return value as T[number];
    },
  };
}

export function optional<T>(schema: Schema<T>): Schema<T | undefined> {
  return {
    parse(value, path = '$') {
      if (value === undefined || value === null) return undefined;
      return schema.parse(value, path);
    },
  };
}

export function arrayOf<T>(item: Schema<T>, options: { max?: number } = {}): Schema<T[]> {
  return {
    parse(value, path = '$') {
      if (!Array.isArray(value)) throw new ValidationError('expected array', path);
      if (options.max !== undefined && value.length > options.max) {
        throw new ValidationError(`expected at most ${options.max} items`, path);
      }
      return value.map((entry, index) => item.parse(entry, `${path}[${index}]`));
    },
  };
}
