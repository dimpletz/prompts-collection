import { CanvasError, createCanvas, joinSession } from '@github/copilot-sdk/extension';
import declaration from './extension.json' with { type: 'json' };
import { WorkflowError } from './lib/errors.mjs';
import { findProjectRoot } from './lib/project.mjs';
import { startServer } from './lib/server.mjs';
import { createWorkflow } from './lib/workflow.mjs';

const instances = new Map();
const routes = { 'GET /api/default-constitution': ({ workflow }) => workflow.defaultConstitution() };

async function asCanvasError(operation) {
    try {
        return await operation();
    } catch (error) {
        if (error instanceof WorkflowError) {
            throw new CanvasError(error.code, error.message);
        }
        throw error;
    }
}

function getWorkflow(instanceId) {
    const entry = instances.get(instanceId);
    if (!entry) {
        throw new CanvasError('not_open', 'Open the canvas before invoking its actions.');
    }
    return entry.workflow;
}

const actionHandlers = {
    get_state: ({ instanceId }) => asCanvasError(() => getWorkflow(instanceId).snapshot()),
    complete_step: ({ instanceId, input }) => asCanvasError(() => getWorkflow(instanceId).complete(input ?? {})),
};

async function open({ instanceId, input, session, workingDirectory }) {
    const requested = input?.projectDir || workingDirectory;
    if (!requested) {
        throw new CanvasError('no_project', 'Open the canvas with {"projectDir": "<Spec Kit project folder>"}.');
    }
    return asCanvasError(async () => {
        const workflow = createWorkflow({
            projectDir: await findProjectRoot(requested),
            send: prompt => session.send({ prompt }),
            reloadSkills: () => session.rpc.skills.reload(),
        });
        await workflow.snapshot();

        let entry = instances.get(instanceId);
        if (entry) {
            entry.workflow = workflow;
        } else {
            entry = { instanceId, workflow };
            entry.server = await startServer(() => entry, { routes });
            instances.set(instanceId, entry);
        }
        return { title: 'Spec-Driven Development Workflow', url: entry.server.url };
    });
}

async function onClose({ instanceId }) {
    const entry = instances.get(instanceId);
    instances.delete(instanceId);
    await entry?.server.close();
}

await joinSession({
    canvases: declaration.canvases.map(canvas => createCanvas({
        ...canvas,
        actions: canvas.actions.map(action => ({ ...action, handler: actionHandlers[action.name] })),
        open,
        onClose,
    })),
});
