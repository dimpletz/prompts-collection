import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WorkflowError } from './errors.mjs';

const VERSION = 1;
const queues = new Map();

export function copilotHome() {
    return process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot');
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** `format` names the canvas that owns the state; `maps` are the keyed records it keeps. */
export function createStore(projectDir, home = copilotHome(), { format = 'developer-sdd-workflow', maps = ['project', 'features'] } = {}) {
    const key = process.platform === 'win32' ? projectDir.toLowerCase() : projectDir;
    const file = path.join(home, 'extension-data', format, `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`);
    const emptyState = () => ({
        format, version: VERSION, projectDir, ...Object.fromEntries(maps.map(name => [name, {}])),
        running: null, pendingChoice: null, selectedStep: null,
    });

    async function read() {
        let text;
        try {
            text = await readFile(file, 'utf8');
        } catch (error) {
            if (error.code === 'ENOENT') {
                return emptyState();
            }
            throw new WorkflowError('storage_error', `Cannot read workflow state: ${error.message}`);
        }
        let state;
        try {
            state = JSON.parse(text);
        } catch {
            state = null;
        }
        const valid = isObject(state) && state.format === format && state.version === VERSION
            && maps.every(name => isObject(state[name]))
            && (state.running === null || isObject(state.running))
            && (state.pendingChoice === null || isObject(state.pendingChoice));
        if (!valid) {
            throw new WorkflowError('corrupt_state', `Workflow state is corrupt or from another version. Move or delete ${file}`);
        }
        return state;
    }

    async function write(state) {
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(temporary, JSON.stringify(state, null, 2), 'utf8');
            await rename(temporary, file);
        } catch (error) {
            await rm(temporary, { force: true });
            throw new WorkflowError('storage_error', `Cannot save workflow state: ${error.message}`);
        }
    }

    /** Serialises read-modify-write cycles made by this process. */
    function update(mutate) {
        const next = (queues.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
            const state = await read();
            const result = await mutate(state);
            await write(state);
            return result;
        });
        queues.set(file, next);
        return next;
    }

    return { file, read, update };
}
