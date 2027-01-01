import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { WorkflowError } from './errors.mjs';
import {
    checkSpecifyCli, fetchLatestText, findSources, initSpecKit, isInitialized, readConstitution, readFeature,
    readSource, storeIntent,
} from './project.mjs';
import {
    CONSTITUTION_URL, STEPS, STEP_IDS, blockedReason, buildPrompt, getStep, isOptional, nextOptions,
} from './steps.mjs';
import { createStore } from './store.mjs';

const MAX_TEXT = 20000;
const NO_FEATURE = '(no feature)';
const OUTCOMES = ['completed', 'converged', 'tasks-appended', 'clean', 'issues-found', 'failed'];
// Shared by every panel, so one folder is never initialised twice at once.
const initializations = new Map();
// A failed setup can leave a partial .specify folder behind; these can still be retried.
const failedInitializations = new Set();

export function cleanText(value, label) {
    if (value === undefined || value === null) {
        return '';
    }
    if (typeof value !== 'string' || value.length > MAX_TEXT) {
        throw new WorkflowError('invalid_input', `${label} must be text of at most ${MAX_TEXT} characters.`);
    }
    return value.trim();
}

export function cached(ttlFor, load) {
    let value;
    let expires = 0;
    return async refresh => {
        if (refresh || Date.now() >= expires) {
            value = await load();
            expires = Date.now() + ttlFor(value);
        }
        return value;
    };
}

export function createWorkflow({
    projectDir, dataHome, checkCli = checkSpecifyCli, init = initSpecKit, reloadSkills = async () => {}, send,
    fetchText = fetchLatestText,
}) {
    const store = createStore(projectDir, dataHome);
    const cli = cached(result => (result.installed ? 60000 : 5000), checkCli);
    const sources = cached(() => 10000, () => findSources(projectDir));

    const featureRecords = (state, dir) => state.features[dir ?? NO_FEATURE] ?? {};

    const recordFor = (state, stepId, dir) =>
        stepId === 'constitution' ? state.project.constitution : featureRecords(state, dir)[stepId];

    const isSetUp = async () => !initializations.has(projectDir)
        && !failedInitializations.has(projectDir)
        && isInitialized(projectDir);

    async function setUpProject() {
        if (!(await cli(true)).installed) {
            throw new WorkflowError('cli_missing', 'specify-cli is not installed.');
        }
        if (!failedInitializations.has(projectDir) && await isInitialized(projectDir)) {
            throw new WorkflowError('already_initialized', 'This folder is already a Spec Kit project.');
        }
        try {
            await init(projectDir);
        } catch (error) {
            failedInitializations.add(projectDir);
            throw new WorkflowError('init_failed', `Could not set up Spec Kit: ${error.message}`);
        }
        failedInitializations.delete(projectDir);
        try {
            await reloadSkills();
        } catch {
            // The step prompt also names each SKILL.md file, so a failed reload is not fatal.
        }
        return { initialized: true };
    }

    function initialize() {
        let pending = initializations.get(projectDir);
        if (!pending) {
            pending = setUpProject().finally(() => initializations.delete(projectDir));
            initializations.set(projectDir, pending);
        }
        return pending;
    }

    async function gather(state, refresh = false) {
        const feature = await readFeature(projectDir);
        feature.implementRan = Boolean(featureRecords(state, feature.dir).implement);
        return {
            cli: await cli(refresh),
            initialized: await isSetUp(),
            initializing: initializations.has(projectDir),
            constitution: await readConstitution(projectDir),
            feature,
        };
    }

    function hasArtifact(stepId, { constitution, feature }) {
        switch (stepId) {
            case 'constitution': return constitution.ready;
            case 'specify': return feature.spec;
            case 'plan': return feature.plan;
            case 'tasks': return feature.tasks;
            case 'checklist': return feature.checklists.some(name => name !== 'requirements.md');
            case 'implement': return feature.tasksTotal > 0 && feature.tasksDone === feature.tasksTotal;
            default: return null;
        }
    }

    function statusOf(stepId, state, facts) {
        if (state.running?.stepId === stepId) {
            return 'running';
        }
        const record = recordFor(state, stepId, facts.feature.dir);
        const artifact = hasArtifact(stepId, facts);
        if (record?.outcome === 'failed') {
            return 'failed';
        }
        if (record && artifact !== false) {
            return 'done';
        }
        if (artifact) {
            return 'detected';
        }
        return blockedReason(stepId, facts) ? 'blocked' : 'ready';
    }

    async function snapshot({ refresh = false } = {}) {
        const state = await store.read();
        const facts = await gather(state, refresh);
        const { feature } = facts;
        const records = { ...state.project, ...featureRecords(state, feature.dir) };
        const outputs = STEP_IDS.filter(id => records[id]?.summary).map(id => ({
            stepId: id,
            command: getStep(id).command,
            summary: records[id].summary,
            completedAt: records[id].completedAt,
        }));
        const pending = state.pendingChoice;
        return {
            projectDir,
            ...facts,
            sources: await sources(refresh),
            running: state.running,
            pendingChoice: pending && getStep(pending.stepId)
                ? { ...pending, command: getStep(pending.stepId).command, options: nextOptions(pending.stepId, pending.outcome, facts) }
                : null,
            outputs,
            steps: STEPS.map(step => ({
                ...step,
                optional: isOptional(step.id, facts),
                status: statusOf(step.id, state, facts),
                blocked: blockedReason(step.id, facts),
                selected: state.selectedStep === step.id,
                source: records[step.id]?.source ?? null,
            })),
        };
    }

    async function run({ stepId, input, carry, sourcePath, sourceText, mode, instanceId }) {
        if (!STEP_IDS.includes(stepId)) {
            throw new WorkflowError('unknown_step', 'Unknown workflow step.');
        }
        const notes = cleanText(input, 'Input');
        const typed = cleanText(sourceText, 'Intent');
        const context = cleanText(carry?.text, 'Carried-over output');
        const from = carry?.stepId && STEP_IDS.includes(carry.stepId) ? getStep(carry.stepId).command : null;

        const runId = randomUUID();
        const args = await store.update(async state => {
            if (state.running) {
                throw new WorkflowError('busy', `${getStep(state.running.stepId)?.command ?? 'A step'} is still running. Mark it done or cancel it first.`);
            }
            const facts = await gather(state, true);
            const reason = blockedReason(stepId, facts);
            if (reason) {
                throw new WorkflowError(facts.cli.installed ? 'blocked' : 'cli_missing', reason);
            }
            const parts = [];
            let source = null;
            if (stepId === 'specify') {
                if (mode === 'update') {
                    if (!facts.feature.spec) {
                        throw new WorkflowError('blocked', 'There is no existing specification to update.');
                    }
                    parts.push(`SPECIFY_FEATURE_DIRECTORY=${facts.feature.dir}\nUpdate the existing specification; do not create a new feature.`);
                }
                if (typed) {
                    parts.push(`Feature description:\n\n${typed}`);
                } else {
                    const file = await readSource(projectDir, sourcePath);
                    if (file.error) {
                        throw new WorkflowError('invalid_source', file.error);
                    }
                    parts.push(`Feature source file: ${file.path}. Use it as the feature description.\n\n${file.content}`);
                    source = file.path;
                }
                if (notes) {
                    parts.push(`Additional notes:\n${notes}`);
                }
            } else if (notes) {
                parts.push(notes);
            }
            if (context) {
                parts.push(`Context carried over${from ? ` from ${from}` : ''}:\n${context}`);
            }
            state.running = { runId, stepId, feature: facts.feature.dir, source, update: mode === 'update', startedAt: new Date().toISOString() };
            state.pendingChoice = null;
            // Running a different step abandons the one picked earlier.
            if (state.selectedStep !== stepId) {
                state.selectedStep = null;
            }
            return parts.join('\n\n');
        });

        try {
            await send(buildPrompt({ stepId, args, projectDir, instanceId, runId }));
        } catch (error) {
            await store.update(state => {
                if (state.running?.runId === runId) {
                    state.running = null;
                }
            });
            throw new WorkflowError('send_failed', `Could not send the step to the agent: ${error.message}`);
        }
        return { runId, stepId };
    }

    function requireRun(state, runId) {
        if (!state.running || state.running.runId !== runId) {
            throw new WorkflowError('stale_run', 'That step is no longer running.');
        }
        return state.running;
    }

    /** Returns what happened to the intent.md, for the user to see. */
    async function fileIntent(running, outcome, feature, record) {
        if (!running.source || outcome === 'failed' || path.basename(running.source).toLowerCase() !== 'intent.md') {
            return '';
        }
        // Without a new (or updated) spec there is nowhere the intent belongs.
        if (!feature.spec || (!running.update && feature.dir === running.feature)) {
            return 'No new spec was found, so intent.md was left where it is.';
        }
        try {
            const stored = await storeIntent(projectDir, running.source, feature.dir);
            if (!stored) {
                return '';
            }
            record.source = stored.path;
            return [
                stored.action && `intent.md was ${stored.action} to ${stored.relative}.`,
                stored.updated.length && `References to it were updated in ${stored.updated.join(', ')}.`,
                stored.failed.length && `References in ${stored.failed.join(', ')} could not be updated.`,
            ].filter(Boolean).join(' ');
        } catch (error) {
            return `intent.md could not be filed with the spec: ${error.message}`;
        }
    }

    async function complete({ runId, summary, outcome = 'completed' }) {
        const text = cleanText(summary, 'Summary');
        if (!OUTCOMES.includes(outcome)) {
            throw new WorkflowError('invalid_input', 'Unknown outcome.');
        }
        const result = await store.update(async state => {
            const running = requireRun(state, runId);
            const { stepId } = running;
            const feature = await readFeature(projectDir);
            const active = feature.dir;
            // Specify creates the feature, so its record belongs to whichever feature is active afterwards.
            const dir = stepId === 'specify' ? active : running.feature ?? active;
            const artifacts = dir && stepId !== 'constitution' ? `\nArtifacts are in ${dir}/.` : '';
            const record = {
                summary: text ? `${text}${artifacts}` : '',
                outcome,
                source: running.source,
                completedAt: new Date().toISOString(),
            };
            const note = stepId === 'specify' ? await fileIntent(running, outcome, feature, record) : '';
            // A new feature that was never created must not overwrite the previous feature's record.
            const discard = stepId === 'specify' && outcome === 'failed' && !running.update && dir === running.feature;
            if (stepId === 'constitution') {
                state.project.constitution = record;
            } else if (!discard) {
                state.features[dir ?? NO_FEATURE] = { ...featureRecords(state, dir), [stepId]: record };
            }
            state.running = null;
            state.selectedStep = null;
            state.pendingChoice = { stepId, outcome, note, completedAt: record.completedAt };
            const message = 'Recorded. The canvas is asking the user which step to run next; do not start another step.';
            return { stepId, message: note ? `${message} ${note}` : message };
        });
        // The intent may have moved, so the file list is out of date.
        await sources(true);
        return result;
    }

    async function cancel({ runId }) {
        await store.update(state => {
            requireRun(state, runId);
            state.running = null;
        });
        return { cancelled: true };
    }

    /** `stepId` is the step the user picked, or none when they chose to stop. */
    async function dismissChoice({ stepId } = {}) {
        await store.update(state => {
            state.pendingChoice = null;
            state.selectedStep = STEP_IDS.includes(stepId) ? stepId : null;
        });
        return { dismissed: true };
    }

    async function previewSource(sourcePath) {
        const { error = null, content = '' } = await readSource(projectDir, sourcePath);
        return { error, preview: content.slice(0, 1500) };
    }

    /** Deliberately not cached: an edit to the gist has to show up straight away. */
    async function defaultConstitution() {
        try {
            return { content: await fetchText(CONSTITUTION_URL) };
        } catch (error) {
            throw new WorkflowError('default_unavailable',
                `Could not read the default constitution from the gist: ${error.message}`);
        }
    }

    return { projectDir, snapshot, initialize, run, complete, cancel, dismissChoice, previewSource, defaultConstitution };
}
