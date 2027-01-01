import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { WorkflowError } from './errors.mjs';

const MAX_BODY = 256 * 1024;
// The page helpers and styles here are also served to the other workflow canvases.
const SHARED_UI = new URL('../ui/', import.meta.url);
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

async function readJson(request) {
    let body = '';
    for await (const chunk of request) {
        body += chunk;
        if (body.length > MAX_BODY) {
            throw new WorkflowError('invalid_input', 'Request is too large.');
        }
    }
    let value;
    try {
        value = JSON.parse(body);
    } catch {
        value = null;
    }
    if (value === null || typeof value !== 'object') {
        throw new WorkflowError('invalid_input', 'Request body must be a JSON object.');
    }
    return value;
}

/**
 * Serves a canvas on an ephemeral loopback port; `getEntry` returns the live workflow and instance id.
 * `ui` holds the canvas's index.html and app.js, and `extraRoutes` adds to the routes every workflow has.
 */
export async function startServer(getEntry, { routes: extraRoutes = {}, ui = SHARED_UI } = {}) {
    const assets = {
        '/': [new URL('index.html', ui), 'text/html'],
        '/app.js': [new URL('app.js', ui), 'text/javascript'],
        '/common.js': [new URL('common.js', SHARED_UI), 'text/javascript'],
        '/styles.css': [new URL('styles.css', SHARED_UI), 'text/css'],
    };
    const routes = {
        ...extraRoutes,
        'GET /api/state': ({ workflow }, url) => workflow.snapshot({ refresh: url.searchParams.has('refresh') }),
        'GET /api/source': ({ workflow }, url) => workflow.previewSource(url.searchParams.get('path')),
        'POST /api/init': ({ workflow }) => workflow.initialize(),
        'POST /api/run': ({ workflow, instanceId }, url, body) => workflow.run({ ...body, instanceId }),
        'POST /api/complete': ({ workflow }, url, body) => workflow.complete(body),
        'POST /api/cancel': ({ workflow }, url, body) => workflow.cancel(body),
        'POST /api/dismiss-choice': ({ workflow }, url, body) => workflow.dismissChoice(body),
    };

    const server = http.createServer(async (request, response) => {
        const reply = (status, type, content) => {
            response.writeHead(status, {
                'Content-Type': `${type}; charset=utf-8`,
                'Cache-Control': 'no-store',
                'Content-Security-Policy': "default-src 'self'",
                'X-Content-Type-Options': 'nosniff',
            });
            response.end(content);
        };
        const json = (status, value) => reply(status, 'application/json', JSON.stringify(value));
        try {
            // Rejects DNS rebinding and cross-site requests, which could otherwise prompt the agent.
            const { host, origin } = request.headers;
            if (!LOCAL_HOST.test(host ?? '') || (origin && origin !== `http://${host}`)) {
                return json(403, { code: 'forbidden', message: 'Forbidden.' });
            }
            const url = new URL(request.url, `http://${host}`);
            const asset = request.method === 'GET' && Object.hasOwn(assets, url.pathname) && assets[url.pathname];
            if (asset) {
                return reply(200, asset[1], await readFile(asset[0]));
            }
            const route = routes[`${request.method} ${url.pathname}`];
            if (!route) {
                return json(404, { code: 'not_found', message: 'Not found.' });
            }
            let body;
            if (request.method === 'POST') {
                if (!request.headers['content-type']?.startsWith('application/json')) {
                    return json(415, { code: 'invalid_input', message: 'Send JSON.' });
                }
                body = await readJson(request);
            }
            return json(200, await route(getEntry(), url, body));
        } catch (error) {
            return json(error instanceof WorkflowError ? 409 : 500, { code: error.code ?? 'error', message: error.message });
        }
    });

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    return {
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () => new Promise(resolve => {
            server.close(resolve);
            server.closeAllConnections();
        }),
    };
}
