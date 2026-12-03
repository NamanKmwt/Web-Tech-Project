const assert = require('node:assert/strict');
const { test } = require('node:test');
const axios = require('axios');
const { startServer } = require('./start-server');
const Track = require('../models/Track');

const meetingsUrl = 'https://api.openf1.org/v1/meetings?year=2026&country_name=Japan';
const driversUrl = 'https://api.openf1.org/v1/drivers?session_key=9693';
const teamsUrl = 'https://api.openf1.org/v1/championship_teams';
const sessionsUrl = 'https://api.openf1.org/v1/sessions?year=2026';

const map = {
    locationName: 'Japan',
    svgPath: 'M 1 5 L 10 18 Z',
    nodes: {
        start: { x: 1, y: 5 },
        finish: { x: 10, y: 18 },
    },
};

const norris = {
    driver_number: 4,
    full_name: 'Lando NORRIS',
    team_name: 'McLaren',
    session_key: 9693,
};

const piastri = {
    driver_number: 81,
    full_name: 'Oscar PIASTRI',
    team_name: 'McLaren',
    session_key: 9693,
};

test('track lookup normalizes the URL location and combines the two data sources', async t => {
    const get = await startServer(t);
    const find = t.mock.method(Track, 'findOne', async () => map);
    const upstream = t.mock.method(axios, 'get', async () => ({
        data: [{ meeting_official_name: 'FORMULA 1 JAPANESE GRAND PRIX 2026' }],
    }));

    const result = await get('/api/f1/track-info/jAPAN');

    assert.equal(result.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments, [{ locationName: 'Japan' }]);
    assert.deepEqual(upstream.mock.calls[0].arguments, [meetingsUrl]);
    assert.equal(result.body.circuitName, 'FORMULA 1 JAPANESE GRAND PRIX 2026');
    assert.match(result.body.trackIconUrl, /Track%20icons%204x3\/Japan%20carbon\.png$/);
    assert.deepEqual(result.body.mapData, {
        svgPath: map.svgPath,
        nodes: map.nodes,
    });
});

test('track lookup keeps the normalized country when no meetings or map are available', async t => {
    const get = await startServer(t);
    t.mock.method(Track, 'findOne', async () => null);
    t.mock.method(axios, 'get', async () => ({ data: [] }));

    const result = await get('/api/f1/track-info/united%20states');

    assert.equal(result.status, 200);
    assert.equal(result.body.circuitName, 'United States');
    assert.equal(result.body.mapData, null);
    assert.match(result.body.trackIconUrl, /United%20States%20carbon\.png$/);
});

test('track lookup uses the country when the meeting record has no official name', async t => {
    const get = await startServer(t);
    t.mock.method(Track, 'findOne', async () => map);
    t.mock.method(axios, 'get', async () => ({
        data: [{ meeting_key: 42 }],
    }));

    const result = await get('/api/f1/track-info/japan');

    assert.equal(result.status, 200);
    assert.equal(result.body.circuitName, 'Japan');
    assert.equal(result.body.mapData.svgPath, map.svgPath);
});

test('track lookup returns its sync error when OpenF1 rejects the request', async t => {
    const get = await startServer(t);
    t.mock.method(Track, 'findOne', async () => map);
    t.mock.method(axios, 'get', async () => {
        throw new Error('Meeting feed unavailable');
    });

    const result = await get('/api/f1/track-info/japan');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to sync track data.' });
});

test('track lookup returns the same sync error when MongoDB is unavailable', async t => {
    const get = await startServer(t);
    t.mock.method(Track, 'findOne', async () => {
        throw new Error('Track collection unavailable');
    });
    t.mock.method(axios, 'get', async () => ({ data: [] }));

    const result = await get('/api/f1/track-info/japan');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to sync track data.' });
});

test('driver grid returns the archive payload and reuses it for five minutes', async t => {
    const get = await startServer(t);
    let now = Date.UTC(2026, 0, 1);
    t.mock.method(Date, 'now', () => now);
    const upstream = t.mock.method(axios, 'get', async () => ({
        data: [norris, piastri],
    }));

    const initial = await get('/api/f1/current-grid');
    now += 5 * 60 * 1000 - 1;
    const cached = await get('/api/f1/current-grid');

    assert.equal(initial.status, 200);
    assert.deepEqual(initial.body, {
        session_name: '2025 Season Archive (Live 2026 Data coming March 6!)',
        drivers: [norris, piastri],
    });
    assert.equal(cached.status, 200);
    assert.deepEqual(cached.body, initial.body);
    assert.equal(upstream.mock.callCount(), 1);
    assert.deepEqual(upstream.mock.calls[0].arguments, [driversUrl]);
});

test('driver grid refreshes at the cache boundary and serves the refreshed payload', async t => {
    const get = await startServer(t);
    let now = Date.UTC(2026, 0, 1);
    t.mock.method(Date, 'now', () => now);
    let drivers = [norris];
    const upstream = t.mock.method(axios, 'get', async () => ({ data: drivers }));

    const initial = await get('/api/f1/current-grid');
    now += 5 * 60 * 1000;
    drivers = [norris, piastri];
    const refreshed = await get('/api/f1/current-grid');
    const cached = await get('/api/f1/current-grid');

    assert.equal(initial.status, 200);
    assert.deepEqual(initial.body.drivers, [norris]);
    assert.equal(refreshed.status, 200);
    assert.deepEqual(refreshed.body.drivers, [norris, piastri]);
    assert.deepEqual(cached.body, refreshed.body);
    assert.equal(upstream.mock.callCount(), 2);
});

test('driver grid serves stale data after an upstream error and retries the next request', async t => {
    const get = await startServer(t);
    let now = Date.UTC(2026, 0, 1);
    t.mock.method(Date, 'now', () => now);
    let upstreamAvailable = true;
    const upstream = t.mock.method(axios, 'get', async () => {
        if (!upstreamAvailable) {
            throw new Error('Driver feed unavailable');
        }
        return { data: [norris] };
    });

    const previous = await get('/api/f1/current-grid');
    now += 5 * 60 * 1000;
    upstreamAvailable = false;
    const stale = await get('/api/f1/current-grid');
    upstreamAvailable = true;
    const recovered = await get('/api/f1/current-grid');

    assert.equal(stale.status, 200);
    assert.deepEqual(stale.body, previous.body);
    assert.equal(recovered.status, 200);
    assert.deepEqual(recovered.body, previous.body);
    assert.equal(upstream.mock.callCount(), 3);
});

test('driver grid forwards the upstream HTTP status when the cache is empty', async t => {
    const get = await startServer(t);
    t.mock.method(axios, 'get', async () => {
        throw Object.assign(new Error('Rate limit'), {
            response: { status: 429 },
        });
    });

    const result = await get('/api/f1/current-grid');

    assert.equal(result.status, 429);
    assert.deepEqual(result.body, { error: 'F1 API is currently overloaded' });
});

test('driver grid falls back to 500 for a connection error without a cached response', async t => {
    const get = await startServer(t);
    t.mock.method(axios, 'get', async () => {
        throw new Error('Connection refused');
    });

    const result = await get('/api/f1/current-grid');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'F1 API is currently overloaded' });
});

test('telemetry returns the OpenF1 samples and retains the current archive query', async t => {
    const get = await startServer(t);
    const samples = [
        { driver_number: 4, speed: 309, rpm: 11200, n_gear: 8 },
        { driver_number: 4, speed: 314, rpm: 11400, n_gear: 8 },
    ];
    const upstream = t.mock.method(axios, 'get', async () => ({ data: samples }));

    const result = await get('/api/f1/telemetry/4');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, samples);
    assert.deepEqual(upstream.mock.calls[0].arguments, [
        'https://api.openf1.org/v1/car_data?driver_number=4&session_key=9693&speed>=300',
    ]);
});

test('telemetry returns an empty array when the upstream feed fails', async t => {
    const get = await startServer(t);
    t.mock.method(axios, 'get', async () => {
        throw new Error('Telemetry unavailable');
    });

    const result = await get('/api/f1/telemetry/81');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
});

test('team standings keep the first result per team and sort by position', async t => {
    const get = await startServer(t);
    const ferrari = { team_name: 'Ferrari', position_current: 2, points_current: 112 };
    const mclaren = { team_name: 'McLaren', position_current: 1, points_current: 135 };
    const duplicate = { ...ferrari, points_current: 99 };
    const upstream = t.mock.method(globalThis, 'fetch', async () =>
        Response.json([ferrari, mclaren, duplicate])
    );

    const result = await get('/api/f1/current-teams');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, [mclaren, ferrari]);
    assert.equal(upstream.mock.callCount(), 1);
    assert.deepEqual(upstream.mock.calls[0].arguments, [`${teamsUrl}?session_key=latest`]);
});

test('team standings try the archive when the latest session is empty or invalid', async t => {
    const get = await startServer(t);
    const redBull = { team_name: 'Red Bull Racing', position_current: 1, points_current: 88 };
    let latest = [];
    const upstream = t.mock.method(globalThis, 'fetch', async url => {
        return Response.json(url.endsWith('latest') ? latest : [redBull]);
    });

    const empty = await get('/api/f1/current-teams');
    latest = { status: 'no standings' };
    const invalid = await get('/api/f1/current-teams');

    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, [redBull]);
    assert.equal(invalid.status, 200);
    assert.deepEqual(invalid.body, [redBull]);
    assert.deepEqual(upstream.mock.calls.map(call => call.arguments[0]), [
        `${teamsUrl}?session_key=latest`,
        `${teamsUrl}?session_key=9839`,
        `${teamsUrl}?session_key=latest`,
        `${teamsUrl}?session_key=9839`,
    ]);
});

test('team standings return an empty array when the fallback data is unusable', async t => {
    const get = await startServer(t);
    t.mock.method(globalThis, 'fetch', async url =>
        Response.json(url.endsWith('latest') ? [] : { detail: 'Unavailable' })
    );

    const result = await get('/api/f1/current-teams');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
});

test('team standings return a JSON error when the response cannot be parsed', async t => {
    const get = await startServer(t);
    t.mock.method(console, 'error', () => {});
    t.mock.method(globalThis, 'fetch', async () => new Response('not JSON'));

    const result = await get('/api/f1/current-teams');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch team standings' });
});

test('the OpenF1 diagnostic returns the last session and the total session count', async t => {
    const get = await startServer(t);
    const practice = { session_key: 10001, session_name: 'Practice 1' };
    const qualifying = { session_key: 10002, session_name: 'Qualifying' };
    const upstream = t.mock.method(axios, 'get', async () => ({
        data: [practice, qualifying],
    }));

    const result = await get('/api/test-f1');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
        status: 'Connection Success',
        dataFound: 2,
        latestSession: qualifying,
    });
    assert.deepEqual(upstream.mock.calls[0].arguments, [sessionsUrl]);
});

test('the OpenF1 diagnostic handles an empty session list', async t => {
    const get = await startServer(t);
    t.mock.method(axios, 'get', async () => ({ data: [] }));

    const result = await get('/api/test-f1');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
        status: 'Connection Success',
        dataFound: 0,
    });
});

test('the OpenF1 diagnostic returns the upstream connection error', async t => {
    const get = await startServer(t);
    t.mock.method(axios, 'get', async () => {
        throw new Error('Connection closed');
    });

    const result = await get('/api/test-f1');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Connection closed' });
});
