import z from 'zod';
import type { RecursiveSnapshot } from './utils/types.js';

type AnyZodSchema = z.ZodType;

type InnerZodSchema<T> = T extends z.ZodType ? T : never;

type RecursiveSnapshotZodSchema<S extends z.ZodType> =
    S extends z.ZodObject<infer Shape>
        ? z.ZodObject<{
              [K in keyof Shape]: RecursiveSnapshotZodSchema<
                  InnerZodSchema<Shape[K]>
              >;
          }>
        : S extends z.ZodArray<infer Element>
          ? z.ZodArray<RecursiveSnapshotZodSchema<InnerZodSchema<Element>>>
          : S extends z.ZodOptional<infer Inner>
            ? z.ZodOptional<RecursiveSnapshotZodSchema<InnerZodSchema<Inner>>>
            : S extends z.ZodNullable<infer Inner>
              ? z.ZodNullable<RecursiveSnapshotZodSchema<InnerZodSchema<Inner>>>
              : S extends z.ZodDefault<infer Inner>
                ? z.ZodDefault<
                      RecursiveSnapshotZodSchema<InnerZodSchema<Inner>>
                  >
                : z.ZodType<RecursiveSnapshot<z.output<S>>>;

type SchemaDef = {
    type: string;
    shape: Record<string, AnyZodSchema>;
    element: AnyZodSchema;
    items: AnyZodSchema[];
    rest: AnyZodSchema | null;
    keyType: AnyZodSchema;
    valueType: AnyZodSchema;
    options: AnyZodSchema[];
    discriminator: unknown;
    innerType: AnyZodSchema;
    defaultValue: unknown;
};

const domainModelSchemaOf = (value: unknown): AnyZodSchema | undefined => {
    if (typeof value !== 'function' || !('schema' in value)) {
        return undefined;
    }
    const schema = (value as { schema: unknown }).schema;
    return schema instanceof z.ZodType ? schema : undefined;
};

const withMeta = (source: AnyZodSchema, target: AnyZodSchema): AnyZodSchema =>
    target.meta({ ...source.meta() });

const buildSchema = (
    schema: AnyZodSchema,
    cache: Map<AnyZodSchema, AnyZodSchema>
): AnyZodSchema => {
    const cached = cache.get(schema);
    if (cached) {
        return cached;
    }

    const def = schema.def as unknown as SchemaDef;
    let result: AnyZodSchema;

    switch (def.type) {
        case 'custom': {
            const model = domainModelSchemaOf(schema._zod.bag.Class);
            if (!model) {
                throw new Error(
                    'recursiveSnapshotSchema supports z.instanceof() only for domainType classes'
                );
            }
            result = buildSchema(model, cache);
            break;
        }
        case 'object': {
            const shape = Object.fromEntries(
                Object.entries(def.shape).map(([key, field]) => [
                    key,
                    buildSchema(field, cache)
                ])
            );
            result = withMeta(schema, z.object(shape));
            break;
        }
        case 'array':
            result = withMeta(schema, z.array(buildSchema(def.element, cache)));
            break;
        case 'tuple':
            result = withMeta(
                schema,
                z.tuple(
                    def.items.map((item) => buildSchema(item, cache)) as never,
                    (def.rest
                        ? buildSchema(def.rest, cache)
                        : undefined) as never
                )
            );
            break;
        case 'map':
            result = withMeta(
                schema,
                z.map(def.keyType, buildSchema(def.valueType, cache))
            );
            break;
        case 'set':
            result = withMeta(schema, z.set(buildSchema(def.valueType, cache)));
            break;
        case 'record':
            result = withMeta(
                schema,
                z.record(
                    def.keyType as never,
                    buildSchema(def.valueType, cache)
                )
            );
            break;
        case 'union': {
            const options = def.options.map((option) =>
                buildSchema(option, cache)
            );
            result = withMeta(
                schema,
                typeof def.discriminator === 'string'
                    ? z.discriminatedUnion(def.discriminator, options as never)
                    : z.union(options)
            );
            break;
        }
        case 'optional':
            result = withMeta(
                schema,
                buildSchema(def.innerType, cache).optional()
            );
            break;
        case 'nullable':
            result = withMeta(
                schema,
                buildSchema(def.innerType, cache).nullable()
            );
            break;
        case 'default':
            result = withMeta(
                schema,
                buildSchema(def.innerType, cache).default(
                    def.defaultValue as never
                )
            );
            break;
        case 'string':
        case 'number':
        case 'boolean':
        case 'bigint':
        case 'date':
        case 'enum':
        case 'literal':
        case 'null':
        case 'undefined':
        case 'unknown':
        case 'any':
        case 'never':
        case 'void':
            return schema;
        default:
            throw new Error(
                `recursiveSnapshotSchema does not support zod schema type "${def.type}"`
            );
    }

    cache.set(schema, result);
    return result;
};

/**
 * Builds a Zod schema for `instance.recursiveSnapshot` from a schema built with
 * domain types (e.g. `z.instanceof(Model)` or `Model.schema`).
 *
 * Nested domain instances are unwrapped through their static `.schema` until
 * only plain data remains. Field-level constraints and `.describe()` metadata
 * are kept, while object and union `.refine()` checks are dropped on purpose:
 * they may expect domain instances rather than plain snapshot values.
 */
export function recursiveSnapshotSchema<S extends z.ZodType>(
    schema: S
): RecursiveSnapshotZodSchema<S> {
    return buildSchema(schema, new Map()) as RecursiveSnapshotZodSchema<S>;
}
