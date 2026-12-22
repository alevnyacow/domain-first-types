import { expect, test } from '@rstest/core';
import Joi from 'joi';
import * as v from 'valibot';
import z from 'zod';
import { domainType, recursiveDomainType } from './domain-type.js';
import { DirectConstructionError, TypeParsingError } from './errors/index.js';

test('zod', () => {
    class ZodNonEmptyString extends domainType(z.string().nonempty()) {}

    const nonEmptyString = ZodNonEmptyString.of('non-empty');
    expect(nonEmptyString.snapshot).toBe('non-empty');

    expect(() => ZodNonEmptyString.of('')).toThrowError(TypeParsingError);

    class ZodUserData extends domainType(
        z.object({
            firstName: z.instanceof(ZodNonEmptyString),
            lastName: z.instanceof(ZodNonEmptyString),
            age: z.int().positive()
        })
    ) {}

    const userData = ZodUserData.of({
        firstName: ZodNonEmptyString.of('John'),
        lastName: ZodNonEmptyString.of('Doe'),
        age: 30
    });

    expect(userData).toEqual({
        firstName: expect.any(ZodNonEmptyString),
        lastName: expect.any(ZodNonEmptyString),
        age: 30
    });

    expect(() =>
        ZodUserData.of({
            firstName: ZodNonEmptyString.of('John'),
            lastName: ZodNonEmptyString.of('Doe'),
            age: -30
        })
    ).toThrowError(TypeParsingError);
});

test('valibot', () => {
    class ValibotNonEmptyString extends domainType(
        v.pipe(v.string(), v.nonEmpty())
    ) {}

    const nonEmptyString = ValibotNonEmptyString.of('non-empty');
    expect(nonEmptyString.snapshot).toBe('non-empty');

    expect(() => ValibotNonEmptyString.of('')).toThrowError(TypeParsingError);

    class ValibotUserData extends domainType(
        v.object({
            firstName: v.instance(ValibotNonEmptyString),
            lastName: v.instance(ValibotNonEmptyString),
            age: v.pipe(v.number(), v.integer(), v.minValue(1))
        })
    ) {}

    const userData = ValibotUserData.of({
        firstName: ValibotNonEmptyString.of('John'),
        lastName: ValibotNonEmptyString.of('Doe'),
        age: 30
    });

    expect(userData).toEqual({
        firstName: expect.any(ValibotNonEmptyString),
        lastName: expect.any(ValibotNonEmptyString),
        age: 30
    });

    expect(() =>
        ValibotUserData.of({
            firstName: ValibotNonEmptyString.of('John'),
            lastName: ValibotNonEmptyString.of('Doe'),
            age: -30
        })
    ).toThrowError(TypeParsingError);
});

test('joi', () => {
    class JoiNonEmptyString extends domainType(
        Joi.string().min(1).required()
    ) {}

    const nonEmptyString = JoiNonEmptyString.of('non-empty');
    expect(nonEmptyString.snapshot).toBe('non-empty');

    expect(() => JoiNonEmptyString.of('')).toThrowError(TypeParsingError);

    class JoiUserData extends domainType(
        Joi.object({
            firstName: Joi.object().instance(JoiNonEmptyString).required(),
            lastName: Joi.object().instance(JoiNonEmptyString).required(),
            age: Joi.number().integer().positive().required()
        })
    ) {}

    const userData = JoiUserData.of({
        firstName: JoiNonEmptyString.of('John'),
        lastName: JoiNonEmptyString.of('Doe'),
        age: 30
    });

    expect(userData).toEqual({
        firstName: expect.any(JoiNonEmptyString),
        lastName: expect.any(JoiNonEmptyString),
        age: 30
    });

    expect(() =>
        JoiUserData.of({
            firstName: JoiNonEmptyString.of('John'),
            lastName: JoiNonEmptyString.of('Doe'),
            age: -30
        })
    ).toThrowError(TypeParsingError);
});

test('README example', () => {
    class UserId extends domainType(z.string().nonempty()) {
        static get randomId() {
            return UserId.of(Math.random().toString());
        }
    }

    class User extends domainType(
        z.object({
            id: z.instanceof(UserId),
            name: z.string().nonempty()
        })
    ) {
        withNewName = (name: string) => {
            return User.of({
                ...this.snapshot,
                name
            });
        };
    }

    const user = User.of({
        id: UserId.randomId,
        name: 'First User'
    });

    console.log(user.name); // 'First User'
    /**
     * Non-object domain types are exposed through the `snapshot` getter.
     */
    console.log(user.id.snapshot); // 'user-1'

    console.log(user.withNewName('Test Name').name); // 'Test Name'

    try {
        const _invalidUserId = UserId.of('');
    } catch (e: unknown) {
        if (e instanceof TypeParsingError) {
            console.error(e.details.parsingIssues);
            console.error(e.details.value);
        }
    }

    expect(true).toBe(true);
});

test('recursive', () => {
    class Node extends recursiveDomainType((isNode) => {
        return z.object({
            id: z.string().nonempty(),
            linkedNode: z.custom<Node>(isNode).optional()
        });
    }) {}

    const node = Node.of({ id: '1' });
    const nodeWithLink = Node.of({ id: '2', linkedNode: node });
    console.log(nodeWithLink);
    expect(true).toBe(true);
});

test('with', () => {
    class User extends domainType(
        z.object({
            name: z.string().nonempty(),
            age: z.int().positive()
        })
    ) {
        get isAdult() {
            return this.age >= 18;
        }
    }

    const user = User.of({ name: 'John', age: 17 });
    const olderUser = user.with({ age: 18 });

    expect(olderUser).toBeInstanceOf(User);
    expect(olderUser).not.toBe(user);
    expect(olderUser.isAdult).toBe(true);
    expect(olderUser).toEqual({ name: 'John', age: 18 });
    expect(user).toEqual({ name: 'John', age: 17 });

    expect(() => user.with({ age: -1 })).toThrowError(TypeParsingError);

    class Admin extends User {
        get role() {
            return 'admin' as const;
        }
    }

    const admin = Admin.of({ name: 'Jane', age: 30 }).with({ name: 'Ann' });

    expect(admin).toBeInstanceOf(Admin);
    expect(admin.role).toBe('admin');
    expect(admin.name).toBe('Ann');
});

test('built-in object outputs are available via snapshot', () => {
    class CreatedAt extends domainType(z.date()) {}
    class Tags extends domainType(z.map(z.string(), z.number())) {}
    class Names extends domainType(z.array(z.string())) {}

    const date = new Date(0);
    const createdAt = CreatedAt.of(date);
    expect(createdAt.snapshot).toBe(date);
    expect(createdAt.snapshot.getTime()).toBe(0);
    // @ts-expect-error methods are not copied to the instance
    expect(() => createdAt.getTime()).toThrowError(TypeError);

    const tags = Tags.of(new Map([['a', 1]]));
    expect(tags.snapshot.get('a')).toBe(1);

    const names = Names.of(['John', 'Jane']);
    expect(names.snapshot).toEqual(['John', 'Jane']);
    expect(Object.keys(names)).toEqual([]);
    // @ts-expect-error arrays are not spread into fields
    expect(names[0]).toBeUndefined();
    // @ts-expect-error arrays have no `with`
    expect(() => names.with([])).toThrowError(TypeParsingError);
});

test('null-prototype object outputs are spread into fields', () => {
    const model = Object.assign(Object.create(null), { name: 'John' });

    class User extends domainType(z.custom<{ name: string }>(() => true)) {}

    expect(User.of(model).name).toBe('John');
});

test('class instance outputs are spread into fields', () => {
    class Point {
        constructor(
            public x: number,
            public y: number
        ) {}

        get length() {
            return Math.hypot(this.x, this.y);
        }

        scale(factor: number) {
            return new Point(this.x * factor, this.y * factor);
        }
    }

    class Position extends domainType(z.instanceof(Point)) {}

    const position = Position.of(new Point(1, 2));
    expect(position.x).toBe(1);
    expect(position.y).toBe(2);
    expect(position.snapshot).toBeInstanceOf(Point);
    expect(position.snapshot.scale(2).x).toBe(2);
    // @ts-expect-error methods are not copied to the instance
    expect(() => position.scale(2)).toThrowError(TypeError);
});

test('snapshot getter', () => {
    class Age extends domainType(z.number().int()) {}
    class User extends domainType(z.object({ name: z.string() })) {}

    const age = Age.of(30);
    expect(age.snapshot).toBe(30);
    expect(Object.keys(age)).toEqual([]);

    const user = User.of({ name: 'John' });
    expect(user.snapshot).toEqual({ name: 'John' });
    expect(Object.keys(user)).toEqual(['name']);
});

test('instance exposes only data fields', () => {
    class User extends domainType(z.object({ name: z.string() })) {}

    const user = User.of({ name: 'John' });
    expect(Object.getOwnPropertyNames(user)).toEqual(['name']);
    expect(Reflect.ownKeys(user)).toHaveLength(3);
});

test('static and instance of', () => {
    class Counter extends domainType(z.number().int().nonnegative()) {
        get incremented() {
            return this.of((x) => x + 1);
        }
    }

    const counter = Counter.of(1);
    expect(counter.incremented).toBeInstanceOf(Counter);
    expect(counter.incremented.snapshot).toBe(2);
    expect(Counter.of(10).snapshot).toBe(10);
    expect(Counter.of(10)).toBeInstanceOf(Counter);
    expect(counter.snapshot).toBe(1);
    expect(() => counter.of((x) => x - 2)).toThrowError(TypeParsingError);

    class Names extends domainType(z.array(z.string())) {}
    const names = Names.of(['a']).of((current) => [...current, 'b']);
    expect(names.snapshot).toEqual(['a', 'b']);

    class User extends domainType(z.object({ name: z.string() })) {}
    class Admin extends User {
        get role() {
            return 'admin' as const;
        }
    }

    const admin = Admin.of({ name: 'John' }).of(({ name }) => ({
        name: name.toUpperCase()
    }));
    expect(admin).toBeInstanceOf(Admin);
    expect(admin.role).toBe('admin');
    expect(admin.name).toBe('JOHN');
});

test('constructor is private', () => {
    class Age extends domainType(z.number()) {}

    // @ts-expect-error the constructor requires a private token
    expect(() => new Age(30)).toThrowError(DirectConstructionError);
    // @ts-expect-error the constructor requires a private token
    expect(() => new Age(Symbol('constructor'), 30)).toThrowError(
        DirectConstructionError
    );
});

test('discriminated union', () => {
    class PostCreationWay extends domainType(
        z.discriminatedUnion('way', [
            z.object({ way: z.literal('from-scratch') }),
            z.object({ way: z.literal('copy'), sourceId: z.string() })
        ])
    ) {}

    const copy = PostCreationWay.of({ way: 'copy', sourceId: '42' });
    expect(copy).toBeInstanceOf(PostCreationWay);
    expect(copy.way).toBe('copy');

    const snapshot = copy.snapshot;
    if (snapshot.way === 'copy') {
        expect(snapshot.sourceId).toBe('42');
    }

    const fromScratch = copy.of(() => ({ way: 'from-scratch' }));
    expect(fromScratch.way).toBe('from-scratch');
});

test('recursive snapshot', () => {
    class Email extends domainType(z.email()) {}
    class Tag extends domainType(z.string()) {}
    class Tags extends domainType(z.array(z.instanceof(Tag))) {}
    class User extends domainType(
        z.object({
            email: z.instanceof(Email),
            tags: z.instanceof(Tags),
            meta: z.object({ aliases: z.array(z.instanceof(Email)) }),
            scores: z.map(z.string(), z.instanceof(Tag)),
            labels: z.set(z.instanceof(Tag)),
            createdAt: z.date()
        })
    ) {}

    const createdAt = new Date(0);
    const user = User.of({
        email: Email.of('john@example.com'),
        tags: Tags.of([Tag.of('a'), Tag.of('b')]),
        meta: { aliases: [Email.of('j@example.com')] },
        scores: new Map([['x', Tag.of('c')]]),
        labels: new Set([Tag.of('d')]),
        createdAt
    });

    const snapshot = user.recursiveSnapshot;
    expect(snapshot).toEqual({
        email: 'john@example.com',
        tags: ['a', 'b'],
        meta: { aliases: ['j@example.com'] },
        scores: new Map([['x', 'c']]),
        labels: new Set(['d']),
        createdAt
    });
    const labels: Set<string> = snapshot.labels;
    expect(labels.has('d')).toBe(true);
    expect(snapshot.createdAt).toBe(createdAt);

    const email: string = snapshot.email;
    const tags: string[] = snapshot.tags;
    const alias: string | undefined = snapshot.meta.aliases[0];
    const score: string | undefined = snapshot.scores.get('x');
    expect([email, tags, alias, score]).toEqual([
        'john@example.com',
        ['a', 'b'],
        'j@example.com',
        'c'
    ]);

    expect(user.snapshot.email).toBeInstanceOf(Email);
    expect(Tag.of('a').recursiveSnapshot).toBe('a');
});

test('recursive snapshot of a recursive type', () => {
    class Node extends recursiveDomainType((isNode) =>
        z.object({
            id: z.string(),
            next: z.custom<Node>(isNode).optional()
        })
    ) {}

    const list = Node.of({ id: '1', next: Node.of({ id: '2' }) });
    expect(list.recursiveSnapshot).toEqual({ id: '1', next: { id: '2' } });
    expect(list.recursiveSnapshot.next?.id).toBe('2');
});

test('recursive snapshot handles cycles in nested data', () => {
    class Graph extends domainType(z.object({ data: z.any() })) {}

    const data: Record<string, unknown> = {};
    data.self = data;
    const snapshot = Graph.of({ data }).recursiveSnapshot;
    expect(snapshot.data.self).toBe(snapshot.data);
    expect(snapshot.data).not.toBe(data);
});

test('metadata changes', () => {
    class Tag extends domainType(z.string()) {}
    class Counter extends domainType(
        z.object({
            count: z.number(),
            name: z.string(),
            tag: z.instanceof(Tag).optional()
        })
    ) {}

    const a = Counter.of({ count: 0, name: 'x', tag: Tag.of('t') });
    expect(a.metadata.changes.sinceLastUpdate).toEqual({});
    expect(a.metadata.changes.sinceCreation).toEqual({});

    const b = a.with({ count: 1 });
    expect(b.metadata.changes.sinceLastUpdate).toEqual({
        count: { oldValue: 0 }
    });
    expect(b.metadata.changes.sinceCreation).toEqual({
        count: { oldValue: 0 }
    });

    const c = b.with({ count: 2, name: 'y', tag: undefined });
    expect(c.metadata.changes.sinceLastUpdate).toEqual({
        count: { oldValue: 1 },
        name: { oldValue: 'x' },
        tag: { oldValue: 't' }
    });
    expect(c.metadata.changes.sinceCreation).toEqual({
        count: { oldValue: 0 },
        name: { oldValue: 'x' },
        tag: { oldValue: 't' }
    });

    const oldCount: number | undefined =
        c.metadata.changes.sinceCreation.count?.oldValue;
    const oldTag: string | undefined =
        c.metadata.changes.sinceLastUpdate.tag?.oldValue;
    expect([oldCount, oldTag]).toEqual([0, 't']);

    // no comparison: passed keys are tracked even when the value is the same
    const d = c.with({ name: 'y' });
    expect(d.metadata.changes.sinceLastUpdate).toEqual({
        name: { oldValue: 'y' }
    });
    expect(d.metadata.changes.sinceCreation).toEqual(
        c.metadata.changes.sinceCreation
    );

    // instance.of tracks every field of both models
    const e = d.of(({ count }) => ({ count: count + 1, name: 'z' }));
    expect(e.metadata.changes.sinceLastUpdate).toEqual({
        count: { oldValue: 2 },
        name: { oldValue: 'y' },
        tag: { oldValue: undefined }
    });
    expect('tag' in e.metadata.changes.sinceLastUpdate).toBe(true);

    // the original instance is not changed, and Class.of starts over
    expect(a.metadata.changes.sinceCreation).toEqual({});
    expect(Counter.of(e.snapshot).metadata.changes.sinceCreation).toEqual({});
});

test('metadata is hidden and frozen', () => {
    class User extends domainType(z.object({ name: z.string() })) {}

    const user = User.of({ name: 'John' }).with({ name: 'Jane' });
    expect(Object.keys(user)).toEqual(['name']);
    expect(JSON.stringify(user)).toBe('{"name":"Jane"}');
    expect(Reflect.ownKeys(user)).toHaveLength(3);
    expect(Object.isFrozen(user.metadata)).toBe(true);
    expect(Object.isFrozen(user.metadata.changes)).toBe(true);
    expect(Object.isFrozen(user.metadata.changes.sinceLastUpdate)).toBe(true);
    expect(Object.isFrozen(user.metadata.changes.sinceCreation)).toBe(true);
    expect(Object.isFrozen(user.metadata.changes.sinceLastUpdate.name)).toBe(
        true
    );
});

test('metadata of value outputs and unions', () => {
    class Age extends domainType(z.number()) {}
    const age = Age.of(1).of((x) => x + 1);
    expect(age.metadata.changes.sinceLastUpdate).toEqual({});
    expect(age.metadata.changes.sinceCreation).toEqual({});

    class PostCreationWay extends domainType(
        z.discriminatedUnion('way', [
            z.object({ way: z.literal('from-scratch') }),
            z.object({ way: z.literal('copy'), sourceId: z.string() })
        ])
    ) {}

    const copy = PostCreationWay.of({ way: 'copy', sourceId: '42' });
    const fromScratch = copy.of(() => ({ way: 'from-scratch' }));
    const oldSourceId: string | undefined =
        fromScratch.metadata.changes.sinceLastUpdate.sourceId?.oldValue;
    expect(oldSourceId).toBe('42');
    expect(fromScratch.metadata.changes.sinceLastUpdate).toEqual({
        way: { oldValue: 'copy' },
        sourceId: { oldValue: '42' }
    });

    const backToCopy = fromScratch.of(() => ({ way: 'copy', sourceId: '7' }));
    expect(backToCopy.metadata.changes.sinceLastUpdate).toEqual({
        way: { oldValue: 'from-scratch' },
        sourceId: { oldValue: undefined }
    });
    expect(backToCopy.metadata.changes.sinceCreation).toEqual({
        way: { oldValue: 'copy' },
        sourceId: { oldValue: '42' }
    });
});

test('metadata when the output switches between value and object', () => {
    class Amount extends domainType(
        z.union([z.number(), z.object({ value: z.number() })])
    ) {}

    const asObject = Amount.of(1).of((x) => ({ value: Number(x) }));
    expect(asObject.metadata.changes.sinceLastUpdate).toEqual({
        value: { oldValue: undefined }
    });

    const asNumber = asObject.of(() => 2);
    expect(asNumber.metadata.changes.sinceLastUpdate).toEqual({});
});
