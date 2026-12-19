export type DeepReadonly<T> = T extends (...args: any[]) => any
    ? T
    : T extends object
      ? {
            readonly [K in keyof T]: DeepReadonly<T[K]>;
        }
      : T;

/**
 * Own data fields of `T`: everything except methods.
 * Methods live on the prototype, so they are never copied to the instance.
 *
 * Deliberately non-distributive: a class can only extend a constructor whose
 * instance type has statically known members, so a union output
 * (e.g. a discriminated union) collapses to its common keys here.
 * The precise union stays available through `snapshot`.
 */
export type DataFields<T> = OwnDataFields<Pick<T, keyof T>>;

type OwnDataFields<T> = {
    [K in keyof T as T[K] extends (...args: any[]) => any ? never : K]: T[K];
};

/**
 * Whether the output is spread into instance fields:
 * any non-array object. `any` keeps fields to stay permissive.
 */
export type HasFields<T> = 0 extends 1 & T
    ? true
    : [T] extends [readonly unknown[]]
      ? false
      : [T] extends [object]
        ? true
        : false;

/**
 * Output of `recursiveSnapshot`: every nested domain instance
 * (anything with `snapshot` and `of`) is replaced by its own
 * recursive snapshot. Arrays, tuples, `Map`, `Set` and objects are walked;
 * functions, primitives and `Date` stay as they are.
 */
export type RecursiveSnapshot<T> = T extends (...args: any[]) => any
    ? T
    : T extends {
            readonly snapshot: infer Snapshot;
            of: (...args: any[]) => any;
        }
      ? RecursiveSnapshot<Snapshot>
      : T extends Date
        ? T
        : T extends ReadonlyMap<infer Key, infer Value>
          ? Map<Key, RecursiveSnapshot<Value>>
          : T extends ReadonlySet<infer Value>
            ? Set<RecursiveSnapshot<Value>>
            : T extends object
              ? { [K in keyof T]: RecursiveSnapshot<T[K]> }
              : T;

type KeysOfUnion<T> = T extends unknown ? keyof T : never;

/**
 * The value at `K` in every union member, `undefined` where it is absent.
 */
type ValueAt<T, K extends PropertyKey> = T extends unknown
    ? K extends keyof T
        ? T[K]
        : undefined
    : never;

/**
 * Fields touched by updates, each with its `recursiveSnapshot` before them.
 * Keys come from every member of a union output; methods are skipped.
 * Value outputs (primitives, arrays) have no fields, so nothing is tracked.
 */
export type Changes<T> =
    HasFields<T> extends true
        ? {
              readonly [K in KeysOfUnion<T> as ValueAt<T, K> extends (
                  ...args: any[]
              ) => any
                  ? never
                  : K]?: {
                  readonly oldValue: RecursiveSnapshot<ValueAt<T, K>>;
              };
          }
        : {};

export type Metadata<T> = {
    readonly changes: {
        /** Fields touched by the update that created this instance. */
        readonly sinceLastUpdate: Changes<T>;
        /** Fields touched since `Class.of`, each with its value at creation. */
        readonly sinceCreation: Changes<T>;
    };
};
