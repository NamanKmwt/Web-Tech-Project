const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const axios = require('axios');
const { startServer } = require('./start-server');

const prefix = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const page = 'https://en.wikipedia.org/wiki/Lewis_Hamilton';
const extract = 'Lewis Hamilton is a British racing driver.';
const unavailable = {
    bio: 'Biography currently unavailable.',
    sourceUrl: null,
};

let get;

before(async t => {
    get = await startServer(t);
});

test('driver biography normalizes the name and exposes the extract and source link', async t => {
    const wiki = t.mock.method(axios, 'get', async () => ({
        data: {
            type: 'standard',
            extract,
            content_urls: {
                desktop: { page },
                mobile: { page: 'https://en.m.wikipedia.org/wiki/Lewis_Hamilton' },
            },
        },
    }));

    const result = await get('/api/f1/bio/lewis%20HAMILTON');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { bio: extract, sourceUrl: page });
    assert.equal(wiki.mock.callCount(), 1);
    const [url, options] = wiki.mock.calls[0].arguments;
    assert.equal(url, `${prefix}Lewis_Hamilton`);
    assert.match(options.headers['User-Agent'], /^F1WebProjectApp\/1\.0/);
});

const titles = [
    ['Carlos SAINZ', 'Carlos_Sainz_Jr.'],
    ['Sergio PEREZ', 'Sergio_Pérez'],
    ['Nico HULKENBERG', 'Nico_Hülkenberg'],
    ['Zhou GUANYU', 'Zhou_Guanyu'],
    ['Guanyu ZHOU', 'Zhou_Guanyu'],
    ['Kimi ANTONELLI', 'Andrea_Kimi_Antonelli'],
];

for (const [name, title] of titles) {
    test(`driver biography resolves ${name} to its specific Wikipedia title`, async t => {
        const wiki = t.mock.method(axios, 'get', async () => ({
            data: { type: 'standard', extract: 'Driver biography.' },
        }));

        const result = await get(`/api/f1/bio/${encodeURIComponent(name)}`);

        assert.equal(result.status, 200);
        assert.deepEqual(result.body, { bio: 'Driver biography.' });
        assert.equal(wiki.mock.callCount(), 1);
        assert.equal(wiki.mock.calls[0].arguments[0], prefix + encodeURIComponent(title));
    });
}

test('driver biography leaves the source absent when Wikipedia provides no desktop link', async t => {
    t.mock.method(axios, 'get', async () => ({
        data: {
            type: 'standard',
            extract,
            content_urls: {
                mobile: { page: 'https://en.m.wikipedia.org/wiki/Lewis_Hamilton' },
            },
        },
    }));

    const result = await get('/api/f1/bio/Lewis%20Hamilton');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { bio: extract });
});

test('a Wikipedia disambiguation page triggers the unavailable response', async t => {
    t.mock.method(axios, 'get', async () => ({
        data: {
            type: 'disambiguation',
            extract: 'A list of people with the same name.',
        },
    }));

    const result = await get('/api/f1/bio/Alex%20Smith');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, unavailable);
});

test('a Wikipedia HTTP failure keeps the biography fallback response', async t => {
    t.mock.method(axios, 'get', async () => {
        throw Object.assign(new Error('Page not found'), {
            response: { status: 404 },
        });
    });

    const result = await get('/api/f1/bio/Unknown%20Driver');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, unavailable);
});

test('a network failure without an HTTP status also returns the biography fallback', async t => {
    t.mock.method(axios, 'get', async () => {
        throw new Error('Request timed out');
    });

    const result = await get('/api/f1/bio/Lewis%20Hamilton');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, unavailable);
});
