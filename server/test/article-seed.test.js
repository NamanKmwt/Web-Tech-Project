const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const Article = require('../models/Article');

const seedFile = join(__dirname, '../seed.js');
const publicDir = join(__dirname, '../../client/public');
const source = readFileSync(seedFile, 'utf8');

async function runSeed(t, failureAt) {
    const steps = [];
    const articles = [];
    const messages = [];
    const failures = [];
    const failure = new Error('Simulated seed failure');
    const uri = 'mongodb://unused.example.test/fixtures';
    let finish;

    const finished = new Promise(resolve => {
        finish = resolve;
    });

    function record(step) {
        steps.push(step);
        if (step === failureAt) {
            throw failure;
        }
    }

    function collection(name) {
        return {
            deleteMany: t.mock.fn(async filter => {
                record(`clear ${name}`);
                assert.deepEqual(Object.keys(filter), []);
            }),
        };
    }

    const dependencies = {
        dotenv: {
            config: () => record('load environment'),
        },
        mongoose: {
            connect: async db => {
                assert.equal(db, uri);
                record('connect');
            },
            connection: {
                close: () => {
                    record('close');
                    finish(0);
                },
            },
        },
        './models/Driver': collection('drivers'),
        './models/Article': {
            ...collection('articles'),
            insertMany: async records => {
                record('insert articles');
                articles.push(...records);
            },
        },
        './models/Race': collection('races'),
        './models/RaceTech': collection('race tech'),
    };

    runInNewContext(source, {
        require(name) {
            assert.ok(Object.hasOwn(dependencies, name), name);
            return dependencies[name];
        },
        console: {
            log: message => messages.push(message),
            error: (...args) => failures.push(args),
        },
        process: {
            env: { MONGODB_URI: uri },
            exit: status => finish(status),
        },
    }, { filename: seedFile });

    return {
        status: await finished,
        steps,
        articles,
        messages,
        failures,
        failure,
    };
}

test('article seed awaits its collection writes and closes the connection on success', {
    timeout: 2000,
}, async t => {
    const result = await runSeed(t);

    assert.equal(result.status, 0);
    assert.deepEqual(result.steps, [
        'load environment',
        'connect',
        'clear drivers',
        'clear articles',
        'clear races',
        'clear race tech',
        'insert articles',
        'close',
    ]);
    assert.ok(result.messages.some(message => message.includes('Seeding complete')));
    assert.deepEqual(result.failures, []);
});

test('seed articles validate as model documents and reference bundled banner images', {
    timeout: 2000,
}, async t => {
    const result = await runSeed(t);
    const titles = new Set();

    assert.equal(result.status, 0);
    assert.ok(result.articles.length > 0);

    for (const fixture of result.articles) {
        const document = new Article(fixture);

        assert.equal(document.validateSync(), undefined, document.title);
        assert.ok(document.content.trim().length > document.excerpt.length, document.title);
        assert.ok(document.category.trim(), document.title);
        assert.ok(!titles.has(document.title), document.title);
        titles.add(document.title);

        assert.match(document.imageUrl, /^\/images\//);
        assert.ok(existsSync(join(publicDir, document.imageUrl)), document.imageUrl);
    }
});

const failureCases = [
    {
        failureAt: 'connect',
        expectedSteps: ['load environment', 'connect'],
    },
    {
        failureAt: 'clear articles',
        expectedSteps: ['load environment', 'connect', 'clear drivers', 'clear articles'],
    },
    {
        failureAt: 'insert articles',
        expectedSteps: [
            'load environment',
            'connect',
            'clear drivers',
            'clear articles',
            'clear races',
            'clear race tech',
            'insert articles',
        ],
    },
];

for (const { failureAt, expectedSteps } of failureCases) {
    test(`article seed reports a failure at "${failureAt}" and stops the remaining work`, {
        timeout: 2000,
    }, async t => {
        const result = await runSeed(t, failureAt);

        assert.equal(result.status, 1);
        assert.deepEqual(result.steps, expectedSteps);
        assert.deepEqual(result.articles, []);
        assert.ok(result.messages.every(message => !message.includes('Seeding complete')));
        assert.equal(result.failures.length, 1);
        assert.equal(result.failures[0][1], result.failure);
    });
}
