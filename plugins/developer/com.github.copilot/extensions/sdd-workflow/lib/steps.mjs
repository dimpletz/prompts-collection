import path from 'node:path';

// The gist is the only copy of the default principles, so it can change without a plugin release.
export const CONSTITUTION_URL = 'https://gist.githubusercontent.com/rcw3bb/c24561ab63c300ae7b4b2153abe689a9/raw';

export const STEPS = [
    {
        id: 'constitution',
        title: 'Constitution',
        purpose: 'Set the project principles that every later step is evaluated against.',
        inputLabel: 'Principles',
        remoteDefault: true,
        placeholder: 'Describe the principles every later step must follow.',
    },
    {
        id: 'specify',
        title: 'Specify',
        purpose: 'Create the specification: what and why, never the tech stack.',
        inputLabel: 'Additional notes for the specification',
        placeholder: 'Anything to add to the intent. Keep technology choices for Plan.',
    },
    {
        id: 'clarify',
        title: 'Clarify',
        optional: true,
        purpose: 'Answer up to five questions that resolve ambiguity in spec.md. Questions are asked in the chat.',
        inputLabel: 'Area to focus on',
        placeholder: 'Focus on re-ordering behaviour and what happens when two albums share a date.',
    },
    {
        id: 'plan',
        title: 'Plan',
        purpose: 'Choose the tech stack and generate the design artifacts.',
        inputLabel: 'Tech stack, architecture and constraints',
        placeholder: 'Use Vite with vanilla JavaScript. Keep images local and store metadata in SQLite.',
    },
    {
        id: 'checklist',
        title: 'Checklist',
        optional: true,
        purpose: 'Generate "unit tests for your requirements". You review and tick the items.',
        inputLabel: 'Area to focus on',
        placeholder: 'Focus on drag-and-drop interactions and empty-album behaviour.',
    },
    {
        id: 'tasks',
        title: 'Tasks',
        purpose: 'Break the plan into a dependency-ordered tasks.md.',
        inputLabel: 'Context for task generation',
        placeholder: 'Leave empty unless you want to steer the breakdown.',
    },
    {
        id: 'analyze',
        title: 'Analyze',
        optional: true,
        purpose: 'Read-only consistency report across spec.md, plan.md and tasks.md.',
        inputLabel: 'Area to focus on',
        placeholder: 'Leave empty to analyse everything.',
    },
    {
        id: 'implement',
        title: 'Implement',
        purpose: 'Execute tasks.md. Implement large features one phase at a time.',
        inputLabel: 'Scope of this run',
        placeholder: 'Implement only the Setup and Foundational phases.',
    },
    {
        id: 'converge',
        title: 'Converge',
        purpose: 'Verify the code against spec, plan and tasks; append any missing work to tasks.md.',
        inputLabel: 'Areas to check closely',
        placeholder: 'Leave empty to check everything.',
    },
].map(step => ({ optional: false, command: `/speckit-${step.id}`, ...step }));

export const STEP_IDS = STEPS.map(step => step.id);

const NEXT = {
    constitution: ['specify', 'constitution'],
    specify: ['clarify', 'plan', 'specify'],
    clarify: ['plan', 'clarify', 'specify'],
    plan: ['checklist', 'tasks', 'clarify', 'plan'],
    checklist: ['tasks', 'clarify', 'specify', 'checklist'],
    tasks: ['analyze', 'implement', 'tasks'],
    analyze: ['implement', 'specify', 'clarify', 'plan', 'tasks', 'analyze'],
    implement: ['converge', 'implement'],
    converge: ['implement', 'converge', 'specify'],
};

const RECOMMENDED = {
    constitution: 'specify',
    specify: 'plan',
    clarify: 'plan',
    plan: 'tasks',
    checklist: 'tasks',
    tasks: 'implement',
    analyze: 'implement',
    implement: 'converge',
};

export function getStep(id) {
    return STEPS.find(step => step.id === id);
}

export function isOptional(stepId, facts) {
    return stepId === 'constitution' ? facts.constitution.ready : getStep(stepId).optional;
}

/** Returns why a step cannot run yet, or null when it can. */
export function blockedReason(stepId, facts) {
    if (!facts.cli.installed) {
        return 'specify-cli is not installed.';
    }
    if (!facts.initialized) {
        return 'This folder is not a Spec Kit project yet. Set it up with the button at the top.';
    }
    const { feature, constitution } = facts;
    switch (stepId) {
        case 'specify':
            return constitution.ready ? null : 'Create the constitution first; it is still the unfilled template.';
        case 'clarify':
        case 'plan':
            return feature.spec ? null : 'Needs spec.md. Run Specify first.';
        case 'checklist':
        case 'tasks':
            return feature.plan ? null : 'Needs plan.md. Run Plan first.';
        case 'analyze':
        case 'implement':
            return feature.tasks ? null : 'Needs tasks.md. Run Tasks first.';
        case 'converge':
            if (!feature.tasks) {
                return 'Needs tasks.md. Run Tasks first.';
            }
            return feature.implementRan || feature.tasksDone > 0 ? null : 'Run Implement first.';
        default:
            return null;
    }
}

/** Choices offered to the user once a step has finished. */
export function nextOptions(stepId, outcome, facts) {
    let ids = NEXT[stepId];
    let recommended = RECOMMENDED[stepId];
    if (outcome === 'failed') {
        ids = [stepId, ...ids.filter(id => id !== stepId)];
        recommended = stepId;
    } else if (stepId === 'converge') {
        recommended = outcome === 'tasks-appended' ? 'implement' : null;
        if (outcome === 'converged') {
            ids = ['specify', 'converge'];
        }
    } else if (stepId === 'analyze' && outcome === 'issues-found') {
        recommended = null;
    }
    return ids.map(id => ({
        stepId: id,
        command: getStep(id).command,
        label: nextLabel(stepId, id, outcome),
        recommended: id === recommended,
        optional: isOptional(id, facts),
        blocked: blockedReason(id, facts),
        newFeature: stepId === 'converge' && id === 'specify',
    }));
}

function nextLabel(from, to, outcome) {
    const { title } = getStep(to);
    if (from === 'converge' && to === 'specify') {
        return 'Start a new feature';
    }
    if (from === to) {
        return to === 'implement' ? 'Implement another phase' : `Run ${title} again`;
    }
    if (from === 'analyze' && outcome === 'issues-found' && ['specify', 'clarify', 'plan', 'tasks'].includes(to)) {
        const kind = to === 'plan' ? 'design' : to === 'tasks' ? 'task list' : 'requirement';
        return `Fix ${kind} issues with ${title}`;
    }
    if (from !== 'constitution' && ['specify', 'clarify'].includes(to) && from !== 'specify') {
        return `Go back to ${title}`;
    }
    return title;
}

export function buildPrompt({ stepId, args, projectDir, instanceId, runId }) {
    const step = getStep(stepId);
    const outcomes = {
        converge: '"converged" or "tasks-appended"',
        analyze: '"clean" or "issues-found"',
    }[stepId] ?? '"completed"';
    const argumentBlock = args
        ? `The skill's arguments ($ARGUMENTS) are exactly the text between the speckit-arguments tags:\n<speckit-arguments>\n${args}\n</speckit-arguments>`
        : 'Pass no arguments to the skill.';
    return [
        `Run the speckit-${stepId} skill (${step.command}) now for the project at ${projectDir}.`,
        `If that skill is not in your skill list, follow ${path.join(projectDir, '.github', 'skills', `speckit-${stepId}`, 'SKILL.md')} instead.`,
        '',
        argumentBlock,
        '',
        'Rules for this run:',
        '- Run only this step. Do not start any other speckit step; I choose the next one in the workflow canvas.',
        '- When the skill has fully finished (after any questions it asks me are answered), call invoke_canvas_action with '
            + `instanceId "${instanceId}", actionName "complete_step" and input {"runId": "${runId}", "summary": "<what was produced, `
            + `decisions, open issues and suggested input for the next step>", "outcome": ${outcomes}}. `
            + 'Use outcome "failed" if the step could not finish.',
    ].join('\n');
}
