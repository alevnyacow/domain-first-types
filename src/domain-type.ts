import type { StandardSchemaV1 } from '@standard-schema/spec';
import { DirectConstructionError } from './errors/index.js';
import {
    type DataFields,
    type DeepReadonly,
    type HasFields,
    type Metadata,
    parseSync,
    type RecursiveSnapshot
} from './utils/index.js';

const modelSymbol: unique symbol = Symbol('model');

/**
 * Not exported: only code in this module can call domain type constructors.
 */
const constructorToken: unique symbol = Symbol('constructor');

type UntypedChanges = Readonly<Record<string, { readonly oldValue: unknown }>>;

type UntypedMetadata = {
    readonly changes: {
        readonly sinceLastUpdate: UntypedChanges;
        readonly sinceCreation: UntypedChanges;
    };
};

const emptyMetadata: UntypedMetadata = Object.freeze({
    changes: Object.freeze({
        sinceLastUpdate: Object.freeze({}),
        sinceCreation: Object.freeze({})
    })
});

/**
 * Metadata of instances created by updates. Instances from `Class.of`
 * are absent and read `emptyMetadata`. A `WeakMap` adds no own keys.
 */
const metadataByInstance = new WeakMap<object, UntypedMetadata>();

/**
 * Fields of a parsed output: those of a non-array object, otherwise none.
 */
const fieldsOf = (output: unknown): Record<string, unknown> | undefined =>
    output && typeof output === 'object' && !Array.isArray(output)
        ? (output as Record<string, unknown>)
        : undefined;

/**
 * Metadata of `next`, created from `previous` by an update that
 * touched `touchedKeys`, or every field of both models when omitted.
 */
const metadataAfterUpdate = (
    previous: object,
    previousOutput: unknown,
    nextOutput: unknown,
    touchedKeys: readonly string[] | undefined
): UntypedMetadata => {
    const previousFields = fieldsOf(previousOutput);
    const nextFields = fieldsOf(nextOutput);

    if (!nextFields) {
        return emptyMetadata;
    }

    const keys = new Set(
        touchedKeys ?? [
            ...Object.keys(previousFields ?? {}),
            ...Object.keys(nextFields)
        ]
    );

    const sinceLastUpdate: Record<string, { readonly oldValue: unknown }> = {};
    for (const key of keys) {
        sinceLastUpdate[key] = Object.freeze({
            oldValue: unwrapSnapshots(previousFields?.[key], new Map())
        });
    }

    const previousSinceCreation = (
        metadataByInstance.get(previous) ?? emptyMetadata
    ).changes.sinceCreation;

    return Object.freeze({
        changes: Object.freeze({
            sinceLastUpdate: Object.freeze(sinceLastUpdate),
            sinceCreation: Object.freeze({
                ...sinceLastUpdate,
                ...previousSinceCreation
            })
        })
    });
};

const isDomainInstance = (
    target: unknown
): target is { readonly snapshot: unknown } =>
    !!target && typeof target === 'object' && modelSymbol in target;

const isPlainObject = (target: object): boolean => {
    const prototype = Object.getPrototypeOf(target);
    return prototype === Object.prototype || prototype === null;
};

/**
 * Replaces every domain instance reachable through arrays, plain objects,
 * `Map` and `Set` with its snapshot, until none is left.
 * `seen` keeps shared references shared and makes cycles terminate.
 */
const unwrapSnapshots = (
    value: unknown,
    seen: Map<object, unknown>
): unknown => {
    if (isDomainInstance(value)) {
        return unwrapSnapshots(value.snapshot, seen);
    }

    if (!value || typeof value !== 'object') {
        return value;
    }

    if (seen.has(value)) {
        return seen.get(value);
    }

    if (Array.isArray(value)) {
        const result: unknown[] = [];
        seen.set(value, result);
        for (const item of value) {
            result.push(unwrapSnapshots(item, seen));
        }
        return result;
    }

    if (value instanceof Map) {
        const result = new Map<unknown, unknown>();
        seen.set(value, result);
        for (const [key, item] of value) {
            result.set(key, unwrapSnapshots(item, seen));
        }
        return result;
    }

    if (value instanceof Set) {
        const result = new Set<unknown>();
        seen.set(value, result);
        for (const item of value) {
            result.add(unwrapSnapshots(item, seen));
        }
        return result;
    }

    if (isPlainObject(value)) {
        const result: Record<string, unknown> = {};
        seen.set(value, result);
        for (const [key, item] of Object.entries(value)) {
            result[key] = unwrapSnapshots(item, seen);
        }
        return result;
    }

    return value;
};

type DomainInstance<ModelSchema extends StandardSchemaV1> = {
    readonly snapshot: StandardSchemaV1.InferOutput<ModelSchema>;
    readonly recursiveSnapshot: RecursiveSnapshot<
        StandardSchemaV1.InferOutput<ModelSchema>
    >;
    readonly metadata: Metadata<StandardSchemaV1.InferOutput<ModelSchema>>;
    of: <Instance>(
        this: Instance,
        update: (
            current: StandardSchemaV1.InferOutput<ModelSchema>
        ) => StandardSchemaV1.InferInput<ModelSchema>
    ) => Instance;
} & (HasFields<StandardSchemaV1.InferOutput<ModelSchema>> extends true
    ? DeepReadonly<DataFields<StandardSchemaV1.InferOutput<ModelSchema>>> & {
          with: <Instance>(
              this: Instance,
              changes: Partial<StandardSchemaV1.InferInput<ModelSchema>>
          ) => Instance;
      }
    : {});

/**
 * A named type literal, so that the `@deprecated` tag on the constructor
 * survives formatting and declaration emit.
 */
type DomainClass<ModelSchema extends StandardSchemaV1> = {
    /**
     * @deprecated Use `Class.of()` instead: the constructor is private.
     */
    new (
        privateConstructor: typeof constructorToken,
        model: StandardSchemaV1.InferInput<ModelSchema>
    ): DomainInstance<ModelSchema>;
    schema: ModelSchema;
    of: <Class extends abstract new (...args: any) => any>(
        this: Class,
        model: StandardSchemaV1.InferInput<ModelSchema>
    ) => InstanceType<Class>;
};

const createDomainType = <ModelSchema extends StandardSchemaV1>(
    getModelSchema: (
        isCurrentEntity: (target: unknown) => boolean
    ) => ModelSchema
): DomainClass<ModelSchema> => {
    const classSymbol = Symbol();

    const isInstanceOfThisType = (target: unknown): boolean => {
        return !!target && typeof target === 'object' && classSymbol in target;
    };

    class DomainType {
        public static readonly schema = getModelSchema(isInstanceOfThisType);

        private declare readonly [modelSymbol]: StandardSchemaV1.InferOutput<ModelSchema>;

        get snapshot(): StandardSchemaV1.InferOutput<ModelSchema> {
            return this[modelSymbol];
        }

        get recursiveSnapshot(): RecursiveSnapshot<
            StandardSchemaV1.InferOutput<ModelSchema>
        > {
            return unwrapSnapshots(this, new Map()) as RecursiveSnapshot<
                StandardSchemaV1.InferOutput<ModelSchema>
            >;
        }

        get metadata(): Metadata<StandardSchemaV1.InferOutput<ModelSchema>> {
            return (metadataByInstance.get(this) ?? emptyMetadata) as Metadata<
                StandardSchemaV1.InferOutput<ModelSchema>
            >;
        }

        static of<Instance>(
            this: new (
                privateConstructor: typeof constructorToken,
                model: StandardSchemaV1.InferInput<ModelSchema>
            ) => Instance,
            model: StandardSchemaV1.InferInput<ModelSchema>
        ): Instance {
            // biome-ignore lint/complexity/noThisInStatic: `this` is the subclass `of` was called on
            return new this(constructorToken, model);
        }

        of(
            update: (
                current: StandardSchemaV1.InferOutput<ModelSchema>
            ) => StandardSchemaV1.InferInput<ModelSchema>
        ): this {
            return this.#update(update, undefined);
        }

        with(changes: Partial<StandardSchemaV1.InferInput<ModelSchema>>): this {
            return this.#update(
                (current) =>
                    ({
                        ...(current as object),
                        ...changes
                    }) as StandardSchemaV1.InferInput<ModelSchema>,
                Object.keys(changes)
            );
        }

        #update(
            update: (
                current: StandardSchemaV1.InferOutput<ModelSchema>
            ) => StandardSchemaV1.InferInput<ModelSchema>,
            touchedKeys: readonly string[] | undefined
        ): this {
            const Constructor = this.constructor as typeof DomainType;
            const next = Constructor.of.call(
                Constructor,
                update(this[modelSymbol])
            ) as this;

            metadataByInstance.set(
                next,
                metadataAfterUpdate(
                    this,
                    this[modelSymbol],
                    next[modelSymbol],
                    touchedKeys
                )
            );

            return next;
        }

        constructor(
            privateConstructor: typeof constructorToken,
            model: StandardSchemaV1.InferInput<ModelSchema>
        ) {
            if (privateConstructor !== constructorToken) {
                throw new DirectConstructionError({
                    className: new.target.name
                });
            }

            const schema = (this.constructor as typeof DomainType).schema;

            const parsedModelData = parseSync(schema, model);

            Object.defineProperty(this, modelSymbol, {
                value: parsedModelData,
                configurable: false
            });

            if (
                parsedModelData &&
                typeof parsedModelData === 'object' &&
                !Array.isArray(parsedModelData)
            ) {
                for (const [key, value] of Object.entries(parsedModelData)) {
                    Object.defineProperty(this, key, {
                        value,
                        writable: false,
                        configurable: false,
                        enumerable: true
                    });
                }
            }

            Object.defineProperty(this, classSymbol, {
                value: true,
                writable: false,
                configurable: false
            });
        }
    }

    return DomainType as unknown as DomainClass<ModelSchema>;
};

export const domainType = <ModelSchema extends StandardSchemaV1>(
    modelSchema: ModelSchema
): DomainClass<ModelSchema> => {
    return createDomainType(() => modelSchema);
};

export const recursiveDomainType = <ModelSchema extends StandardSchemaV1>(
    modelSchema: (isCurrentType: (target: unknown) => boolean) => ModelSchema
): DomainClass<ModelSchema> => {
    return createDomainType(modelSchema);
};
