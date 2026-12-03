const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { Types } = require('mongoose');
const Article = require('../models/Article');
const Driver = require('../models/Driver');
const Race = require('../models/Race');
const RaceTech = require('../models/RaceTech');
const Track = require('../models/Track');

const driverId = new Types.ObjectId();
const raceId = new Types.ObjectId();

function driver(overrides = {}) {
    return new Driver({
        id: 'lando-norris',
        name: 'Lando Norris',
        number: 4,
        nationality: 'British',
        team: 'McLaren',
        ...overrides,
    });
}

function race(overrides = {}) {
    return new Race({
        round: 4,
        name: 'Japanese Grand Prix',
        circuit: 'Suzuka',
        date: '2026-03-29',
        status: 'upcoming',
        ...overrides,
    });
}

function raceTech(overrides = {}) {
    return new RaceTech({
        raceId,
        roadType: 'permanent',
        carType: 'balanced',
        weatherNow: {
            condition: 'mixed',
            airTempC: 18,
            trackTempC: 22,
            humidityPct: 62,
            windKph: 7,
            rainChancePct: 25,
        },
        weatherTrend: [
            {
                label: 'Quali',
                condition: 'rain',
                airTempC: 16,
                rainChancePct: 80,
            },
        ],
        gripLevel: 72,
        setupHint: 'Balance stability and front-end response.',
        riskLevel: 'medium',
        ...overrides,
    });
}

function assertValidation(document, path, kind) {
    const result = document.validateSync();

    assert.ok(result, `expected validation to fail at ${path}`);
    assert.ok(result.errors[path], `expected an error for ${path}`);
    assert.equal(result.errors[path].kind, kind);
}

describe('driver model', () => {
    test('defaults statistics when a new driver has no scoring history', () => {
        const record = driver();

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.points, 0);
        assert.equal(record.wins, 0);
        assert.equal(record.podiums, 0);
    });

    test('keeps explicit statistics and image URL when supplied', () => {
        const record = driver({
            points: 42,
            wins: 1,
            podiums: 2,
            imageUrl: '/images/lando.png',
        });

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.points, 42);
        assert.equal(record.wins, 1);
        assert.equal(record.podiums, 2);
        assert.equal(record.imageUrl, '/images/lando.png');
    });

    for (const path of ['id', 'name', 'number', 'team', 'nationality']) {
        test(`requires the ${path} field`, () => {
            assertValidation(driver({ [path]: undefined }), path, 'required');
        });
    }

    test('casts numeric input used for the driver number', () => {
        const record = driver({ number: '4' });

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.number, 4);
    });

    test('declares a unique index on the public driver identifier', () => {
        const index = Driver.schema.indexes().find(([keys]) => keys.id === 1);

        assert.ok(index);
        assert.equal(index[1].unique, true);
    });
});

describe('race model', () => {
    test('casts the round date and keeps the upcoming state', () => {
        const record = race();

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.date.toISOString(), '2026-03-29T00:00:00.000Z');
        assert.equal(record.status, 'upcoming');
        assert.deepEqual(record.results.toObject(), []);
    });

    test('keeps past race results and casts the nested driver reference', () => {
        const record = race({
            status: 'past',
            results: [
                {
                    position: '1',
                    driverId: driverId.toString(),
                    time: '1:25:15.432',
                },
                {
                    position: 2,
                    driverId: new Types.ObjectId(),
                    time: '+2.174',
                },
            ],
        });

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.results.length, 2);
        assert.equal(record.results[0].driverId.toString(), driverId.toString());
        assert.equal(record.results[0].position, 1);
        assert.equal(record.results[1].time, '+2.174');
        assert.equal(Race.schema.path('results').schema.path('driverId').options.ref, 'Driver');
    });

    for (const path of ['round', 'name', 'circuit', 'date', 'status']) {
        test(`requires the ${path} field`, () => {
            assertValidation(race({ [path]: undefined }), path, 'required');
        });
    }

    test('rejects an unsupported status', () => {
        assertValidation(race({ status: 'cancelled' }), 'status', 'enum');
    });

    test('reports a date cast error for a malformed date', () => {
        assertValidation(race({ date: 'not-a-date' }), 'date', 'date');
    });

    test('reports a nested cast error for an invalid driver reference', () => {
        const record = race({
            status: 'past',
            results: [{ position: 1, driverId: 'invalid-reference' }],
        });

        assertValidation(record, 'results.0.driverId', 'ObjectId');
    });
});

describe('article model', () => {
    test('requires both title and excerpt for a news card', () => {
        const record = new Article({ content: 'Body text.' });

        assertValidation(record, 'title', 'required');
        assertValidation(record, 'excerpt', 'required');
    });

    test('defaults the category and creation date for a new article', () => {
        const before = Date.now();
        const record = new Article({
            title: 'Race weekend preview',
            excerpt: 'What to watch as teams arrive at Suzuka.',
        });
        const after = Date.now();

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.category, 'News');
        assert.ok(record.createdAt.getTime() >= before);
        assert.ok(record.createdAt.getTime() <= after);
        assert.equal(record.content, undefined);
        assert.equal(record.imageUrl, undefined);
    });

    test('preserves an explicit publication date and category', () => {
        const record = new Article({
            title: 'Setup features explained',
            excerpt: 'A guide to downforce and drag.',
            content: 'Higher downforce supports cornering grip.',
            category: 'Tech',
            createdAt: '2026-02-21T10:00:00.000Z',
            imageUrl: '/images/car.png',
        });

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.category, 'Tech');
        assert.equal(record.createdAt.toISOString(), '2026-02-21T10:00:00.000Z');
        assert.equal(record.content, 'Higher downforce supports cornering grip.');
        assert.equal(record.imageUrl, '/images/car.png');
    });
});

describe('race technology model', () => {
    test('retains the race reference and leaves IDs off embedded weather points', () => {
        const record = raceTech();

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.raceId.toString(), raceId.toString());
        assert.equal(record.weatherNow.trackTempC, 22);
        assert.equal(record.weatherTrend.length, 1);
        assert.deepEqual(record.weatherTrend[0].toObject(), {
            label: 'Quali',
            condition: 'rain',
            airTempC: 16,
            rainChancePct: 80,
        });
    });

    test('declares the race reference, unique race index and indexed filter fields', () => {
        const indexes = RaceTech.schema.indexes();
        const raceIndex = indexes.find(([keys]) => keys.raceId === 1);

        assert.equal(RaceTech.schema.path('raceId').options.ref, 'Race');
        assert.ok(raceIndex);
        assert.equal(raceIndex[1].unique, true);
        assert.equal(RaceTech.schema.options.timestamps, true);

        for (const path of ['roadType', 'carType', 'weatherNow.condition']) {
            assert.ok(indexes.some(([keys]) => keys[path] === 1), path);
        }
    });

    for (const path of ['raceId', 'roadType', 'carType', 'gripLevel', 'setupHint', 'riskLevel']) {
        test(`requires the ${path} field`, () => {
            assertValidation(raceTech({ [path]: undefined }), path, 'required');
        });
    }

    for (const path of Object.keys(raceTech().weatherNow.toObject())) {
        test(`requires current weather to include ${path}`, () => {
            const record = raceTech();
            record.set(`weatherNow.${path}`, undefined);

            assertValidation(record, `weatherNow.${path}`, 'required');
        });
    }

    const requiredTrendFields = ['label', 'condition', 'airTempC', 'rainChancePct'];

    for (const path of requiredTrendFields) {
        test(`requires a weather trend point to include ${path}`, () => {
            const record = raceTech();
            record.weatherTrend[0].set(path, undefined);

            assertValidation(record, `weatherTrend.0.${path}`, 'required');
        });
    }

    const invalidEnums = [
        ['roadType', 'oval'],
        ['carType', 'prototype'],
        ['riskLevel', 'unknown'],
        ['weatherNow.condition', 'snow'],
        ['weatherTrend.0.condition', 'fog'],
    ];

    for (const [path, value] of invalidEnums) {
        test(`rejects unsupported ${path} value ${value}`, () => {
            const record = raceTech();
            record.set(path, value);

            assertValidation(record, path, 'enum');
        });
    }

    const percentagePaths = [
        'gripLevel',
        'weatherNow.humidityPct',
        'weatherNow.rainChancePct',
        'weatherTrend.0.rainChancePct',
    ];

    for (const path of percentagePaths) {
        test(`accepts the lower and upper percentage boundaries for ${path}`, () => {
            const record = raceTech();

            record.set(path, 0);
            assert.equal(record.validateSync(), undefined);

            record.set(path, 100);
            assert.equal(record.validateSync(), undefined);
        });

        test(`rejects percentages outside the allowed range for ${path}`, () => {
            const record = raceTech();

            record.set(path, -1);
            assertValidation(record, path, 'min');

            record.set(path, 101);
            assertValidation(record, path, 'max');
        });
    }

    test('permits calm conditions and rejects negative wind speed', () => {
        const record = raceTech();

        record.weatherNow.windKph = 0;
        assert.equal(record.validateSync(), undefined);

        record.weatherNow.windKph = -1;
        assertValidation(record, 'weatherNow.windKph', 'min');
    });
});

describe('track model', () => {
    test('retains named circuit markers in the serialized track', () => {
        const nodes = {
            s1: { id: 's1', name: 'First Curve', cx: 20, cy: 40 },
            s2: { id: 's2', name: '130R', cx: 85, cy: 60 },
        };
        const record = new Track({
            locationName: 'Japan',
            svgPath: 'M 20 40 L 85 60 Z',
            nodes,
        });

        assert.equal(record.validateSync(), undefined);
        assert.equal(record.locationName, 'Japan');
        assert.equal(record.svgPath, 'M 20 40 L 85 60 Z');
        assert.deepEqual(record.toObject().nodes, nodes);
    });

    test('requires the location, outline and node data', () => {
        const record = new Track();

        assertValidation(record, 'locationName', 'required');
        assertValidation(record, 'svgPath', 'required');
        assertValidation(record, 'nodes', 'required');
    });

    test('declares a unique index on the track lookup location', () => {
        const index = Track.schema.indexes().find(([keys]) => keys.locationName === 1);

        assert.ok(index);
        assert.equal(index[1].unique, true);
    });
});
