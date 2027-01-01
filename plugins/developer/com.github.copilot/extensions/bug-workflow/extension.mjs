import { CanvasError, createCanvas, joinSession } from '@github/copilot-sdk/extension';
import declaration from './extension.json' with { type: 'json' };
import { WorkflowError } from '../sdd-workflow/lib/errors.mjs';
import { findProjectRoot } from '../sdd-workflow/lib/project.mjs';
import { startServer } from '../sdd-workflow/lib/server.mjs';
import { createWorkflow } from './lib/workflow.mjs';

const instances = new Map();
const serverOptions = {
    ui: new URL('./ui/', import.meta.url),
    routes: {
        'POST /api/slug': ({ workflow }, url, body) => workflow.suggest(body),
        'POST /api/select-bug': ({ workflow }, url, body) => workflow.selectBug(body),
    },
};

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
            entry.server = await startServer(() => entry, serverOptions);
            instances.set(instanceId, entry);
        }
        return { title: 'Spec-Driven Bug Fix Workflow', url: entry.server.url };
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
