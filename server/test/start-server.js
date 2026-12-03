const { once } = require('node:events');
const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

// Keep a real HTTP client when an OpenF1 test supplies its own fetch.
const request = globalThis.fetch.bind(globalThis);

async function startServer(t) {
    const listen = express.application.listen;
    let server;

    const startup = [
        t.mock.method(dotenv, 'config', () => ({})),
        t.mock.method(mongoose, 'connect', async () => mongoose),
        t.mock.method(express.application, 'listen', function (_port, callback) {
            server = listen.call(this, 0, '127.0.0.1', callback);
            return server;
        }),
    ];

    const entryPoint = require.resolve('../index');
    delete require.cache[entryPoint];

    try {
        require(entryPoint);
    } finally {
        for (const method of startup) {
            method.mock.restore();
        }
    }

    t.after(async () => {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
        delete require.cache[entryPoint];
    });

    await once(server, 'listening');
    const origin = new URL(`http://127.0.0.1:${server.address().port}`);

    return async function get(path, options) {
        const response = await request(new URL(path, origin), options);
        const contentType = response.headers.get('content-type') ?? '';
        const body = contentType.includes('application/json')
            ? await response.json()
            : await response.text();

        return {
            status: response.status,
            headers: response.headers,
            body,
        };
    };
}

module.exports = { startServer };
