import { describe, expect, test } from '@rstest/core';
import z from 'zod';
import { domainType } from './domain-type.js';
import type { RecursiveSnapshot } from './utils/types.js';
import { recursiveSnapshotSchema } from './zod.js';

class UserId extends domainType(z.string().nonempty()) {}

class Day extends domainType(
    z
        .object({
            year: z.int().min(1970),
            month: z.int().min(1).max(12),
            day: z.int().min(1).max(31)
        })
        .refine(({ year, month, day }) => {
            const utc = new globalThis.Date(Date.UTC(year, month - 1, day));
            return utc.getUTCMonth() === month - 1;
        })
) {}

class TimeRange extends domainType(
    z
        .discriminatedUnion('mode', [
            z.object({
                mode: z.literal('all day'),
                beginsAt: z.instanceof(Day),
                endsAt: z.instanceof(Day)
            }),
            z.object({
                mode: z.literal('at time'),
                beginsAt: z.instanceof(Day),
                hour: z.int()
            })
        ])
        .refine(({ beginsAt }) => beginsAt.year >= 1970)
) {}

const eventSchema = z
    .object({
        id: z.instanceof(UserId),
        title: z.string().nonempty().describe('Event title'),
        range: z.instanceof(TimeRange),
        tags: z.array(z.instanceof(UserId)),
        note: z.string().nullable()
    })
    .describe('Event model');

class Event extends domainType(eventSchema) {}

const buildEvent = () =>
    Event.of({
        id: UserId.of('user-1'),
        title: 'Standup',
        range: TimeRange.of({
            mode: 'all day',
            beginsAt: Day.of({ year: 2026, month: 12, day: 1 }),
            endsAt: Day.of({ year: 2026, month: 12, day: 2 })
        }),
        tags: [UserId.of('tag-1')],
        note: null
    });

describe('recursiveSnapshotSchema', () => {
    test('builds a schema that accepts recursiveSnapshot and produces OpenAPI-ready JSON schema', () => {
        const event = buildEvent();
        const snapshotSchema = recursiveSnapshotSchema(z.array(Event.schema));

        const parsed = snapshotSchema.parse([event.recursiveSnapshot]);
        const typed: RecursiveSnapshot<z.output<typeof eventSchema>>[] = parsed;

        expect(typed).toEqual([
            JSON.parse(JSON.stringify(event.recursiveSnapshot))
        ]);
        expect(typed[0]?.id).toBe(event.id.snapshot);
        expect(typed[0]?.range).toEqual({
            mode: 'all day',
            beginsAt: { year: 2026, month: 12, day: 1 },
            endsAt: { year: 2026, month: 12, day: 2 }
        });

        const jsonSchema = z.toJSONSchema(snapshotSchema);
        const items = jsonSchema.items as {
            properties: Record<string, unknown>;
        };
        expect(Object.keys(items.properties)).toEqual([
            'id',
            'title',
            'range',
            'tags',
            'note'
        ]);
        expect(items.properties.title).toMatchObject({
            type: 'string',
            minLength: 1,
            description: 'Event title'
        });
        expect(
            (items.properties.range as { oneOf: unknown[] }).oneOf
        ).toHaveLength(2);

        expect(
            snapshotSchema.safeParse([
                { ...event.recursiveSnapshot, title: '' }
            ]).success
        ).toBe(false);
    });

    test('accepts z.instanceof(domainType) as the root schema and keeps described metadata', () => {
        const describedLeaf = domainType(
            z.object({ value: z.string() }).describe('Leaf description')
        );
        class Described extends describedLeaf {}

        const rootSchema = recursiveSnapshotSchema(z.instanceof(Described));
        const instance = Described.of({ value: 'ok' });

        expect(rootSchema.parse(instance.recursiveSnapshot)).toEqual({
            value: 'ok'
        });
        expect(rootSchema.description).toBe('Leaf description');
    });

    test('handles plain unions and optional fields inside snapshots', () => {
        const schema = z.object({
            value: z.union([z.instanceof(UserId), z.int().positive()]),
            extra: z.instanceof(UserId).optional()
        });
        class Model extends domainType(schema) {}

        const snapshotSchema = recursiveSnapshotSchema(schema);
        const first = Model.of({ value: UserId.of('u1') }).recursiveSnapshot;
        const second = Model.of({ value: 5 }).recursiveSnapshot;

        expect(snapshotSchema.parse(first)).toEqual(first);
        expect(snapshotSchema.parse(second)).toEqual(second);
    });

    test('handles tuples with and without rest schemas', () => {
        const schema = z.object({
            pair: z.tuple([z.instanceof(UserId), z.string()]),
            list: z.tuple([z.instanceof(UserId)]).rest(z.int())
        });
        class Model extends domainType(schema) {}

        const model = Model.of({
            pair: [UserId.of('u1'), 'label'],
            list: [UserId.of('u2'), 1, 2]
        });
        const snapshot = model.recursiveSnapshot;

        expect(recursiveSnapshotSchema(schema).parse(snapshot)).toEqual(
            snapshot
        );
    });

    test('handles maps, sets, records and default wrappers', () => {
        const schema = z.object({
            byKey: z.record(z.string(), z.instanceof(UserId)),
            counts: z.map(z.string(), z.instanceof(UserId)),
            unique: z.set(z.instanceof(UserId)),
            label: z.string().default('untitled')
        });
        class Model extends domainType(schema) {}

        const user = UserId.of('u1');
        const model = Model.of({
            byKey: { main: user },
            counts: new Map([['a', user]]),
            unique: new Set([user])
        });
        const snapshot = model.recursiveSnapshot;

        expect(recursiveSnapshotSchema(schema).parse(snapshot)).toEqual(
            snapshot
        );
    });

    test('reuses cached schemas for shared field definitions', () => {
        const shared = z.object({ nested: z.instanceof(UserId) });
        const schema = z.object({ first: shared, second: shared });

        const snapshotSchema = recursiveSnapshotSchema(schema);
        const fields = (snapshotSchema as unknown as z.ZodObject).shape;

        expect(fields.first).toBe(fields.second);
        expect(
            snapshotSchema.safeParse({
                first: { nested: 'u1' },
                second: { nested: 'u2' }
            }).success
        ).toBe(true);
    });

    test.each([
        z.string(),
        z.number(),
        z.boolean(),
        z.bigint(),
        z.date(),
        z.enum(['a', 'b']),
        z.literal('a'),
        z.null(),
        z.undefined(),
        z.unknown(),
        z.any(),
        z.never(),
        z.void()
    ])('passes leaf schema %# through unchanged', (leaf) => {
        expect(recursiveSnapshotSchema(leaf)).toBe(leaf);
    });

    test('rejects plain z.custom() schemas without a domain class', () => {
        expect(() =>
            recursiveSnapshotSchema(z.custom(() => true))
        ).toThrowError(/z\.instanceof\(\) only for domainType classes/);
    });

    test('rejects z.instanceof() of classes without a static schema', () => {
        class Plain {}

        expect(() => recursiveSnapshotSchema(z.instanceof(Plain))).toThrowError(
            /z\.instanceof\(\) only for domainType classes/
        );
    });

    test('rejects classes whose static schema is not a Zod schema', () => {
        // biome-ignore lint/complexity/noStaticOnlyClass: fixture of a non-domain class with a schema
        class NotZod {
            static schema = { type: 'object' };
        }

        expect(() =>
            recursiveSnapshotSchema(z.instanceof(NotZod))
        ).toThrowError(/z\.instanceof\(\) only for domainType classes/);
    });

    test.each([
        z.string().transform((value) => value.length),
        z.lazy(() => z.string())
    ])('rejects unsupported schema types (%s)', (unsupported) => {
        expect(() => recursiveSnapshotSchema(unsupported)).toThrowError(
            /recursiveSnapshotSchema does not support zod schema type/
        );
    });
});

test('object root supports omit, pick, partial and extend with exact inferred types', () => {
    type EventOutput = RecursiveSnapshot<z.output<typeof eventSchema>>;
    const event = buildEvent();
    const snapshot = event.recursiveSnapshot;
    const converted = recursiveSnapshotSchema(Event.schema);

    const fullOutput: EventOutput = converted.parse(snapshot);
    const snapshotAsOutput: z.output<typeof converted> = snapshot;
    void fullOutput;
    void snapshotAsOutput;

    const omitted = converted.omit({ tags: true, note: true });
    const omittedExpected: Omit<EventOutput, 'tags' | 'note'> =
        omitted.parse(snapshot);
    const omittedBack: z.output<typeof omitted> = omittedExpected;
    void omittedBack;

    // @ts-expect-error omit mask rejects keys that do not exist on the object
    void converted.omit({ nonExistent: true });

    const picked = converted.pick({ title: true, id: true });
    const pickedExpected: { title: string; id: string } =
        picked.parse(snapshot);
    const pickedBack: z.output<typeof picked> = { id: 'u1', title: 'Hi' };
    void pickedBack;
    expect(pickedExpected.id).toBe('user-1');

    const partial = converted.partial();
    const partialFromEmpty: Partial<EventOutput> = {};
    const partialOut: z.output<typeof partial> = partialFromEmpty;
    void partialOut;

    const extended = converted.extend({ authorAlias: z.string() });
    const parsedExtended = extended.parse({
        ...snapshot,
        authorAlias: 'author'
    });
    expect(parsedExtended.title).toBe('Standup');
    expect(parsedExtended.authorAlias).toBe('author');

    const arrayResult = recursiveSnapshotSchema(z.array(Event.schema));
    const elementOutput: EventOutput = arrayResult.element.parse(snapshot);
    expect(elementOutput.id).toBe('user-1');
});
