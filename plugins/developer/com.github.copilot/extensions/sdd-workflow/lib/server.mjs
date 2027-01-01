import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { WorkflowError } from './errors.mjs';

const MAX_BODY = 256 * 1024;
const ASSETS = {
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/styles.css': ['styles.css', 'text/css'],
};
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

/** Serves the canvas on an ephemeral loopback port; `getEntry` returns the live workflow and instance id. */
export async function startServer(getEntry) {
    const routes = {
        'GET /api/state': ({ workflow }, url) => workflow.snapshot({ refresh: url.searchParams.has('refresh') }),
        'GET /api/source': ({ workflow }, url) => workflow.previewSource(url.searchParams.get('path')),
        'GET /api/default-constitution': ({ workflow }) => workflow.defaultConstitution(),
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
            const asset = request.method === 'GET' && ASSETS[url.pathname];
            if (asset) {
                return reply(200, asset[1], await readFile(new URL(`../ui/${asset[0]}`, import.meta.url)));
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
