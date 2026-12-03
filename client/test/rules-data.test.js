import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Car, Flag, Shield, Trophy, Users } from 'lucide-react';
import { rulesData } from '../src/data/rulesData.js';

const iconByCategory = new Map([
    ['Sporting Regulations', 'Trophy'],
    ['Technical Regulations', 'Car'],
    ['Drivers & Competitors', 'Users'],
    ['Teams & Constructors', 'Shield'],
    ['Flags & Signals', 'Flag'],
]);

const availableIcons = { Car, Flag, Shield, Trophy, Users };

test('the Rules page has a unique section for each documented category', () => {
    const categories = rulesData.map(section => section.category);

    assert.equal(new Set(categories).size, categories.length);
    assert.deepEqual(new Set(categories), new Set(iconByCategory.keys()));
});

test('rules use globally unique IDs so the accordion can select one entry', () => {
    const ids = new Set();

    for (const section of rulesData) {
        for (const rule of section.rules) {
            assert.match(rule.id, /^[a-z][a-z0-9-]*$/);
            assert.ok(!ids.has(rule.id), `Duplicate accordion key: ${rule.id}`);
            ids.add(rule.id);
        }
    }
});

for (const section of rulesData) {
    test(`${section.category} declares a supported category icon`, () => {
        assert.equal(section.icon, iconByCategory.get(section.category));
        assert.ok(availableIcons[section.icon], section.icon);
    });

    test(`${section.category} contains expandable entries with text and tags`, () => {
        assert.ok(Array.isArray(section.rules));
        assert.ok(section.rules.length > 0);

        const titles = new Set();

        for (const rule of section.rules) {
            assert.equal(rule.title.trim(), rule.title, rule.id);
            assert.ok(rule.title.length > 0, rule.id);
            assert.ok(!titles.has(rule.title), rule.title);
            titles.add(rule.title);

            assert.equal(rule.content.trim(), rule.content, rule.title);
            assert.ok(rule.content.length > rule.title.length, rule.title);
            assert.ok(Array.isArray(rule.tags), rule.title);
            assert.ok(rule.tags.length > 0, rule.title);
            assert.equal(new Set(rule.tags).size, rule.tags.length, rule.title);

            for (const tag of rule.tags) {
                assert.equal(tag.trim(), tag, rule.title);
                assert.ok(tag.length > 0, rule.title);
            }
        }
    });
}

test('flag entries cover the warning, suspension and disqualification topics', () => {
    const flags = rulesData.find(section => section.category === 'Flags & Signals');
    const titles = new Set(flags.rules.map(rule => rule.title));

    for (const title of [
        'Yellow Flags',
        'Red Flag',
        'Blue Flag',
        'Black and White Flag',
        'Black Flag',
    ]) {
        assert.ok(titles.has(title), title);
    }
});

test('rule identifiers remain associated with their section across repeated reads', () => {
    const entries = rulesData.flatMap(section => section.rules.map(rule => [
        rule.id,
        section.category,
    ]));
    const sectionsById = new Map(entries);

    assert.equal(sectionsById.get('s1'), 'Sporting Regulations');
    assert.equal(sectionsById.get('t1'), 'Technical Regulations');
    assert.equal(sectionsById.get('d1'), 'Drivers & Competitors');
    assert.equal(sectionsById.get('c1'), 'Teams & Constructors');
    assert.equal(sectionsById.get('f1'), 'Flags & Signals');
});
