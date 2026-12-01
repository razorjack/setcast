import type { z } from 'zod';

/** The message of anything thrown, which need not be an `Error` or have a string form. */
export function errorMessage(thrown: unknown): string {
  if (thrown instanceof Error) return thrown.message;
  if (typeof thrown === 'string') return thrown;
  return describeValue(thrown);
}

/** An error with a user-facing message and what to do about it. The CLI prints both. */
export interface SetcastErrorOptions extends ErrorOptions {
  /** 2 for usage or project configuration, 1 for a runtime failure. */
  exitCode?: 1 | 2;
}

export class SetcastError extends Error {
  readonly hint: string | undefined;
  readonly exitCode: 1 | 2;
  constructor(message: string, hint?: string, options?: SetcastErrorOptions) {
    super(message, options);
    this.name = 'SetcastError';
    this.hint = hint;
    this.exitCode = options?.exitCode ?? 2;
  }
}

export interface Issue {
  path: string;
  message: string;
}

export class ConfigError extends SetcastError {
  readonly file: string;
  readonly issues: Issue[];
  constructor(file: string, issues: Issue[]) {
    super(
      `${file} has ${issues.length} problem${issues.length === 1 ? '' : 's'}`,
      `Fix the entries above and run again. See ${file.split(/[\\/]/).at(-1) === 'live.yaml' ? 'docs/live-input.md' : 'the setcast.yaml reference in README.md'}.`,
    );
    this.name = 'ConfigError';
    this.file = file;
    this.issues = issues;
  }
}

/** Flattens Zod issues into `{ path: 'plays[2].at', message }` pairs. */
export function zodIssues(error: z.ZodError): Issue[] {
  return error.issues.map((issue) => ({
    path: issue.path.reduce(appendPath, ''),
    message: issue.message,
  }));
}

function appendPath(path: string, segment: PropertyKey): string {
  if (typeof segment === 'number') return `${path}[${segment}]`;
  if (!path) return String(segment);
  return `${path}.${String(segment)}`;
}

/**
 * A value as an error message shows it: JSON where it can, BigInts with their `n`, NaN and the
 * infinities by name, and a description where JSON has no form for the value (a function, a
 * structure that contains itself or is nested too deeply to serialize).
 */
export function describeValue(value: unknown): string {
  if (typeof value === 'function') return 'a function';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value, jsonValue) ?? typeof value;
  } catch (error) {
    // A cycle throws a TypeError; nesting deeper than the stack allows throws a RangeError.
    if (!(error instanceof TypeError) && !(error instanceof RangeError)) throw error;
    return Array.isArray(value) ? 'a list JSON cannot show' : 'an object JSON cannot show';
  }
}

function jsonValue(_key: string, member: unknown): unknown {
  if (typeof member === 'bigint') return `${member}n`;
  if (typeof member === 'number' && !Number.isFinite(member)) return String(member);
  return member;
}
