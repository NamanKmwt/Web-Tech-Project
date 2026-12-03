const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { startServer } = require('./start-server');
const Article = require('../models/Article');
const Driver = require('../models/Driver');
const Race = require('../models/Race');
const RaceTech = require('../models/RaceTech');

const raceId = '65b000000000000000000001';
const articleId = '65b000000000000000000002';

const race = {
    _id: raceId,
    round: 4,
    name: 'Japanese Grand Prix',
    circuit: 'Suzuka',
    date: '2026-03-29T00:00:00.000Z',
    status: 'upcoming',
};

const technology = {
    raceId: race,
    roadType: 'permanent',
    carType: 'balanced',
    weatherNow: {
        condition: 'mixed',
        airTempC: 18,
        trackTempC: 23,
        humidityPct: 56,
        windKph: 11,
        rainChancePct: 30,
    },
    gripLevel: 73,
    riskLevel: 'medium',
    setupHint: 'Balance aero load and straight-line speed.',
};

const article = {
    _id: articleId,
    title: 'How Suzuka challenges the grid',
    excerpt: 'A look at the circuit and its high-speed corners.',
    content: 'The opening sector rewards a stable car through linked corners.',
    category: 'Analysis',
    createdAt: '2026-03-01T08:00:00.000Z',
};

let get;

before(async t => {
    get = await startServer(t);
});

function populatedQuery(t, data) {
    const lean = t.mock.fn(async () => data);
    const populate = t.mock.fn(() => ({ lean }));
    return { lean, populate };
}

function assertPopulation(query) {
    assert.equal(query.populate.mock.callCount(), 1);
    assert.deepEqual(query.populate.mock.calls[0].arguments, [
        'raceId',
        'round name circuit date status',
    ]);
    assert.equal(query.lean.mock.callCount(), 1);
}

test('the root route returns the API status text and allows cross-origin reads', async () => {
    const result = await get('/', {
        headers: { Origin: 'https://client.example.test' },
    });

    assert.equal(result.status, 200);
    assert.equal(result.body, 'F1 API Server Running');
    assert.equal(result.headers.get('access-control-allow-origin'), '*');
});

test('drivers are fetched in descending points order', async t => {
    const drivers = [
        { id: 'lando-norris', name: 'Lando Norris', points: 25 },
        { id: 'oscar-piastri', name: 'Oscar Piastri', points: 18 },
    ];
    const sort = t.mock.fn(async () => drivers);
    const find = t.mock.method(Driver, 'find', () => ({ sort }));

    const result = await get('/api/drivers');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, drivers);
    assert.deepEqual(find.mock.calls[0].arguments, []);
    assert.deepEqual(sort.mock.calls[0].arguments, [{ points: -1 }]);
});

test('an empty driver collection returns an empty array', async t => {
    t.mock.method(Driver, 'find', () => ({
        sort: async () => [],
    }));

    const result = await get('/api/drivers');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
});

test('a driver query failure returns the existing JSON error', async t => {
    t.mock.method(Driver, 'find', () => ({
        sort: async () => {
            throw new Error('Driver collection unavailable');
        },
    }));

    const result = await get('/api/drivers');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch drivers' });
});

test('races are fetched in ascending round order', async t => {
    const races = [
        { ...race, round: 1, name: 'Australian Grand Prix' },
        race,
    ];
    const sort = t.mock.fn(async () => races);
    const find = t.mock.method(Race, 'find', () => ({ sort }));

    const result = await get('/api/races');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, races);
    assert.deepEqual(find.mock.calls[0].arguments, []);
    assert.deepEqual(sort.mock.calls[0].arguments, [{ round: 1 }]);
});

test('a failed races query returns the existing JSON error', async t => {
    t.mock.method(Race, 'find', () => ({
        sort: async () => {
            throw new Error('Race collection unavailable');
        },
    }));

    const result = await get('/api/races');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch races' });
});

test('race technology results are sorted by populated round', async t => {
    const firstRound = {
        ...technology,
        raceId: { ...race, round: 1 },
    };
    const missingRace = {
        ...technology,
        raceId: null,
    };
    const query = populatedQuery(t, [technology, firstRound, missingRace]);
    const find = t.mock.method(RaceTech, 'find', () => query);

    const result = await get('/api/tech/races');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, [missingRace, firstRound, technology]);
    assert.deepEqual(find.mock.calls[0].arguments, [{}]);
    assertPopulation(query);
});

test('race technology combines all supported filters into the database query', async t => {
    const query = populatedQuery(t, [technology]);
    const find = t.mock.method(RaceTech, 'find', () => query);
    const filters = new URLSearchParams({
        roadType: 'permanent',
        carType: 'balanced',
        weather: 'mixed',
        riskLevel: 'medium',
    });

    const result = await get(`/api/tech/races?${filters}`);

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, [technology]);
    assert.deepEqual(find.mock.calls[0].arguments, [{
        roadType: 'permanent',
        carType: 'balanced',
        'weatherNow.condition': 'mixed',
        riskLevel: 'medium',
    }]);
    assertPopulation(query);
});

test('blank filter values and unrecognized keys leave the technology query unrestricted', async t => {
    const query = populatedQuery(t, []);
    const find = t.mock.method(RaceTech, 'find', () => query);

    const result = await get('/api/tech/races?weather=&roadType=&limit=10');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
    assert.deepEqual(find.mock.calls[0].arguments, [{}]);
});

test('a failed technology list query returns the list-specific error', async t => {
    t.mock.method(RaceTech, 'find', () => ({
        populate: () => ({
            lean: async () => {
                throw new Error('Technology query timed out');
            },
        }),
    }));

    const result = await get('/api/tech/races');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch race tech data' });
});

test('round lookup finds the race before querying its technology document', async t => {
    const query = populatedQuery(t, technology);
    const findRace = t.mock.method(Race, 'findOne', async () => race);
    const findTech = t.mock.method(RaceTech, 'findOne', () => query);

    const result = await get('/api/tech/races/round/4');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, technology);
    assert.deepEqual(findRace.mock.calls[0].arguments, [{ round: 4 }]);
    assert.deepEqual(findTech.mock.calls[0].arguments, [{ raceId }]);
    assertPopulation(query);
});

test('round lookup rejects nonnumeric and nonfinite input before querying MongoDB', async t => {
    const findRace = t.mock.method(Race, 'findOne', async () => race);

    for (const input of ['Suzuka', 'Infinity', '-Infinity']) {
        const result = await get(`/api/tech/races/round/${input}`);

        assert.equal(result.status, 400, input);
        assert.deepEqual(result.body, { error: 'Round must be a number' }, input);
    }

    assert.equal(findRace.mock.callCount(), 0);
});

test('round lookup returns a race-specific 404 when the round is absent', async t => {
    t.mock.method(Race, 'findOne', async () => null);
    const findTech = t.mock.method(RaceTech, 'findOne', () => populatedQuery(t, null));

    const result = await get('/api/tech/races/round/99');

    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: 'Race not found for this round' });
    assert.equal(findTech.mock.callCount(), 0);
});

test('round lookup reports missing technology separately from a missing race', async t => {
    const query = populatedQuery(t, null);
    t.mock.method(Race, 'findOne', async () => race);
    t.mock.method(RaceTech, 'findOne', () => query);

    const result = await get('/api/tech/races/round/4');

    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: 'Race tech not found for this round' });
    assertPopulation(query);
});

test('round lookup handles a rejected race query', async t => {
    t.mock.method(Race, 'findOne', async () => {
        throw new Error('Race lookup unavailable');
    });

    const result = await get('/api/tech/races/round/4');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch race tech by round' });
});

test('technology lookup by ID populates the matching race', async t => {
    const query = populatedQuery(t, technology);
    const find = t.mock.method(RaceTech, 'findOne', () => query);

    const result = await get(`/api/tech/races/${raceId}`);

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, technology);
    assert.deepEqual(find.mock.calls[0].arguments, [{ raceId }]);
    assertPopulation(query);
});

test('technology lookup rejects malformed IDs without hitting the model', async t => {
    const find = t.mock.method(RaceTech, 'findOne', () => populatedQuery(t, null));

    const result = await get('/api/tech/races/not-an-object-id');

    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { error: 'Invalid race ID format' });
    assert.equal(find.mock.callCount(), 0);
});

test('technology lookup reports a valid ID without matching technology', async t => {
    const query = populatedQuery(t, null);
    t.mock.method(RaceTech, 'findOne', () => query);

    const result = await get(`/api/tech/races/${raceId}`);

    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: 'Race tech not found' });
    assertPopulation(query);
});

test('technology lookup by ID returns its own error on a database failure', async t => {
    t.mock.method(RaceTech, 'findOne', () => ({
        populate: () => ({
            lean: async () => {
                throw new Error('Technology lookup unavailable');
            },
        }),
    }));

    const result = await get(`/api/tech/races/${raceId}`);

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch race tech details' });
});

test('article listing requests the latest ten articles', async t => {
    const limit = t.mock.fn(async () => [article]);
    const sort = t.mock.fn(() => ({ limit }));
    t.mock.method(Article, 'find', () => ({ sort }));

    const result = await get('/api/articles');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, [article]);
    assert.deepEqual(sort.mock.calls[0].arguments, [{ createdAt: -1 }]);
    assert.deepEqual(limit.mock.calls[0].arguments, [10]);
});

test('article listing returns a JSON error when the query fails', async t => {
    t.mock.method(Article, 'find', () => ({
        sort: () => ({
            limit: async () => {
                throw new Error('Article collection unavailable');
            },
        }),
    }));

    const result = await get('/api/articles');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Failed to fetch articles' });
});

test('article detail returns the matching article payload', async t => {
    const find = t.mock.method(Article, 'findById', async () => article);

    const result = await get(`/api/articles/${articleId}`);

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, article);
    assert.deepEqual(find.mock.calls[0].arguments, [articleId]);
});

test('article detail has a 404 for an unknown valid article ID', async t => {
    t.mock.method(Article, 'findById', async () => null);

    const result = await get(`/api/articles/${articleId}`);

    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: 'Article not found.' });
});

test('article detail preserves its error response when Mongoose cannot cast the ID', async () => {
    const result = await get('/api/articles/not-an-object-id');

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Invalid ID format or internal server error' });
});
