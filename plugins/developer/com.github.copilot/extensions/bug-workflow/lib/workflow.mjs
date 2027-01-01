import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { WorkflowError } from '../../sdd-workflow/lib/errors.mjs';
import {
    checkSpecifyCli, findSources, initSpecKit, isInitialized, readSource, runSpecify, storeIntent,
} from '../../sdd-workflow/lib/project.mjs';
import { createStore } from '../../sdd-workflow/lib/store.mjs';
import { cached, cleanText } from '../../sdd-workflow/lib/workflow.mjs';
import {
    EXTENSION_COMMANDS, bugDirOf, listBugs, owningSlug, readBugExtension, suggestSlug, toSlug,
} from './bugs.mjs';
import { STEPS, STEP_IDS, blockedReason, buildPrompt, getStep, nextOptions } from './steps.mjs';

const OUTCOMES = ['completed', 'invalid', 'partial', 'verified', 'failed'];
// Shared by every panel, so one folder is never set up twice at once.
const setups = new Map();
// A failed `specify init` can leave a partial .specify folder behind; these can still be retried.
const failedInitializations = new Set();

export function createWorkflow({
    projectDir, dataHome, checkCli = checkSpecifyCli, init = initSpecKit, specify = runSpecify,
    reloadSkills = async () => {}, send,
}) {
    const store = createStore(projectDir, dataHome, { format: 'developer-bug-workflow', maps: ['bugs'] });
    const cli = cached(result => (result.installed ? 60000 : 5000), checkCli);
    const sources = cached(() => 10000, () => findSources(projectDir));

    const isSetUp = async () => !setups.has(projectDir)
        && !failedInitializations.has(projectDir)
        && isInitialized(projectDir);

    /** Makes the folder a Spec Kit project when needed, then installs or enables the bug extension. */
    async function setUp() {
        if (!(await cli(true)).installed) {
            throw new WorkflowError('cli_missing', 'specify-cli is not installed.');
        }
        const isProject = !failedInitializations.has(projectDir) && await isInitialized(projectDir);
        if (isProject && await readBugExtension(projectDir) === 'installed') {
            throw new WorkflowError('already_initialized', 'This folder is already set up for bug fixing.');
        }
        if (!isProject) {
            try {
                await init(projectDir);
            } catch (error) {
                failedInitializations.add(projectDir);
                throw new WorkflowError('init_failed', `Could not set up Spec Kit: ${error.message}`);
            }
            failedInitializations.delete(projectDir);
        }
        try {
            const status = await readBugExtension(projectDir);
            if (status !== 'installed') {
                await specify(projectDir, EXTENSION_COMMANDS[status]);
                if (await readBugExtension(projectDir) !== 'installed') {
                    throw new Error('specify finished, but the extension is still not available.');
                }
            }
        } catch (error) {
            throw new WorkflowError('extension_failed', `Could not install the bug extension: ${error.message}`);
        } finally {
            try {
                await reloadSkills();
            } catch {
                // The step prompt also names each SKILL.md file, so a failed reload is not fatal.
            }
        }
        return { initialized: true };
    }

    function initialize() {
        let pending = setups.get(projectDir);
        if (!pending) {
            pending = setUp().finally(() => setups.delete(projectDir));
            setups.set(projectDir, pending);
        }
        return pending;
    }

    /** The running or chosen bug; otherwise the most recently touched one. */
    function activeSlug(state, bugs) {
        if (state.running) {
            return state.running.slug;
        }
        return bugs.some(bug => bug.slug === state.activeSlug) ? state.activeSlug : bugs[0]?.slug ?? null;
    }

    async function gather(state, { refresh = false, slug } = {}) {
        const initialized = await isSetUp();
        const bugs = await listBugs(projectDir);
        const active = slug ?? activeSlug(state, bugs);
        return {
            cli: await cli(refresh),
            initialized,
            initializing: setups.has(projectDir),
            extension: initialized ? await readBugExtension(projectDir) : 'missing',
            bugs,
            activeSlug: active,
            bug: bugs.find(bug => bug.slug === active) ?? null,
        };
    }

    function statusOf(stepId, state, facts) {
        if (state.running?.stepId === stepId) {
            return 'running';
        }
        const record = state.bugs[facts.activeSlug]?.[stepId];
        const artifact = Boolean(facts.bug?.[stepId === 'assess' ? 'assessment' : stepId]);
        if (record?.outcome === 'failed') {
            return 'failed';
        }
        if (artifact) {
            return record ? 'done' : 'detected';
        }
        return blockedReason(stepId, facts) ? 'blocked' : 'ready';
    }

    async function snapshot({ refresh = false } = {}) {
        const state = await store.read();
        const facts = await gather(state, { refresh });
        const records = state.bugs[facts.activeSlug] ?? {};
        const pending = state.pendingChoice;
        return {
            projectDir,
            ...facts,
            sources: await sources(refresh),
            running: state.running,
            pendingChoice: pending && getStep(pending.stepId)
                ? { ...pending, command: getStep(pending.stepId).command, options: nextOptions(pending.stepId, pending.outcome, facts) }
                : null,
            outputs: STEP_IDS.filter(id => records[id]?.summary).map(id => ({
                stepId: id,
                command: getStep(id).command,
                summary: records[id].summary,
                completedAt: records[id].completedAt,
            })),
            steps: STEPS.map(step => ({
                ...step,
                status: statusOf(step.id, state, facts),
                blocked: blockedReason(step.id, facts),
                selected: state.selectedStep === step.id,
                source: records[step.id]?.source ?? null,
            })),
        };
    }

    const takenSlugs = async () => (await listBugs(projectDir)).map(bug => bug.slug);

    async function previewSource(sourcePath) {
        const { error = null, content = '', path: file } = await readSource(projectDir, sourcePath);
        // An intent.md already filed with a bug keeps that bug's slug.
        const slug = error ? '' : owningSlug(projectDir, file) ?? suggestSlug(content, await takenSlugs());
        return { error, preview: content.slice(0, 1500), slug };
    }

    async function suggest({ sourceText }) {
        const text = cleanText(sourceText, 'Intent');
        return { slug: text ? suggestSlug(text, await takenSlugs()) : '' };
    }

    /** The bug report and the slug it is filed under. */
    async function assessArguments({ typed, sourcePath, slug, notes }) {
        let report = typed && `Bug report:\n\n${typed}`;
        let source = null;
        let file = null;
        if (!typed) {
            file = await readSource(projectDir, sourcePath);
            if (file.error) {
                throw new WorkflowError('invalid_source', file.error);
            }
            report = `Bug report source file: ${file.path}. Use it as the bug report.\n\n${file.content}`;
            source = file.path;
        }
        const wanted = cleanText(slug, 'Slug');
        const chosen = wanted
            ? toSlug(wanted)
            : (file && owningSlug(projectDir, file.path)) || suggestSlug(typed || file.content, await takenSlugs());
        if (!chosen) {
            throw new WorkflowError('invalid_input', 'The slug needs letters or digits.');
        }
        return { slug: chosen, source, parts: [`slug=${chosen}`, report, notes && `Additional notes:\n${notes}`] };
    }

    async function run({ stepId, input, carry, sourcePath, sourceText, slug, instanceId }) {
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
            const facts = await gather(state, { refresh: true, slug: stepId === 'assess' ? undefined : slug || undefined });
            const reason = blockedReason(stepId, facts);
            if (reason) {
                throw new WorkflowError(facts.cli.installed ? 'blocked' : 'cli_missing', reason);
            }
            const request = stepId === 'assess'
                ? await assessArguments({ typed, sourcePath, slug, notes })
                : { slug: facts.activeSlug, source: null, parts: [`slug=${facts.activeSlug}`, notes] };
            if (context) {
                request.parts.push(`Context carried over${from ? ` from ${from}` : ''}:\n${context}`);
            }
            state.running = { runId, stepId, slug: request.slug, source: request.source, startedAt: new Date().toISOString() };
            state.activeSlug = request.slug;
            state.pendingChoice = null;
            // Running a different step abandons the one picked earlier.
            if (state.selectedStep !== stepId) {
                state.selectedStep = null;
            }
            return request.parts.filter(Boolean).join('\n\n');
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

    /** Moves or copies the intent.md into the bug folder, and says what happened. */
    async function fileIntent(running, outcome, slug, bug, record) {
        if (!running.source || outcome === 'failed' || path.basename(running.source).toLowerCase() !== 'intent.md') {
            return '';
        }
        const folder = bugDirOf(slug).split(path.sep).join('/');
        // An older assessment means this run wrote nothing; the allowance covers coarse file times.
        if (!bug?.assessment || bug.assessedAt < Date.parse(running.startedAt) - 2000) {
            return `No new assessment was found in ${folder}/, so intent.md was left where it is.`;
        }
        try {
            const stored = await storeIntent(projectDir, running.source, bugDirOf(slug), { everywhere: true });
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
            return `intent.md could not be filed with the bug: ${error.message}`;
        }
    }

    async function complete({ runId, summary, outcome = 'completed', slug: reported }) {
        const text = cleanText(summary, 'Summary');
        if (!OUTCOMES.includes(outcome)) {
            throw new WorkflowError('invalid_input', 'Unknown outcome.');
        }
        const result = await store.update(async state => {
            const running = requireRun(state, runId);
            const { stepId } = running;
            // Only Assess can choose the slug; Fix and Test work on the one they were given.
            const slug = (stepId === 'assess' && toSlug(cleanText(reported, 'Slug'))) || running.slug;
            const bug = (await listBugs(projectDir)).find(item => item.slug === slug);
            const record = {
                summary: text && bug ? `${text}\nArtifacts are in ${bugDirOf(slug).split(path.sep).join('/')}/.` : text,
                outcome,
                source: running.source,
                completedAt: new Date().toISOString(),
            };
            const note = stepId === 'assess' ? await fileIntent(running, outcome, slug, bug, record) : '';
            const records = state.bugs[slug] ?? {};
            if (outcome === 'failed') {
                // A bug that was never created has nothing to record.
                if (bug) {
                    state.bugs[slug] = { ...records, [stepId]: record };
                }
            } else {
                // A new result makes the later steps' records out of date.
                const earlier = STEP_IDS.slice(0, STEP_IDS.indexOf(stepId));
                state.bugs[slug] = Object.fromEntries([
                    ...earlier.filter(id => records[id]).map(id => [id, records[id]]),
                    [stepId, record],
                ]);
            }
            state.running = null;
            state.selectedStep = null;
            state.activeSlug = slug;
            state.pendingChoice = { stepId, outcome, slug, note, completedAt: record.completedAt };
            const message = 'Recorded. The canvas is asking the user which step to run next; do not start another step.';
            return { stepId, slug, message: note ? `${message} ${note}` : message };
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

    async function selectBug({ slug }) {
        await store.update(async state => {
            if (state.running) {
                throw new WorkflowError('busy', 'Wait for the running step to finish.');
            }
            if (!(await takenSlugs()).includes(slug)) {
                throw new WorkflowError('unknown_bug', 'That bug no longer exists.');
            }
            state.activeSlug = slug;
            state.pendingChoice = null;
            state.selectedStep = null;
        });
        return { activeSlug: slug };
    }

    /** `stepId` is the step the user picked, or none when they chose to stop. */
    async function dismissChoice({ stepId } = {}) {
        await store.update(state => {
            state.pendingChoice = null;
            state.selectedStep = STEP_IDS.includes(stepId) ? stepId : null;
        });
        return { dismissed: true };
    }

    return { projectDir, snapshot, initialize, run, complete, cancel, selectBug, dismissChoice, previewSource, suggest };
}
