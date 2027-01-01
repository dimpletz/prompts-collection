import path from 'node:path';

export const STEPS = [
    {
        id: 'assess',
        title: 'Assess',
        purpose: 'Triage the bug report against the codebase: root cause, severity and proposed remediation.',
        inputLabel: 'Additional notes for the assessment',
        placeholder: 'Anything to add to the intent: reproduction hints, environment, affected versions.',
    },
    {
        id: 'fix',
        title: 'Fix',
        purpose: 'Apply the proposed remediation and record the changes in fix.md.',
        inputLabel: 'Notes for the fix',
        placeholder: 'Leave empty to follow the assessment.',
    },
    {
        id: 'test',
        title: 'Test',
        purpose: 'Verify that the original symptom is gone and record the result in test.md.',
        inputLabel: 'Checks to include',
        placeholder: 'Leave empty to run the checks from the reports.',
    },
].map(step => ({ optional: false, command: `/speckit-bug-${step.id}`, ...step }));

export const STEP_IDS = STEPS.map(step => step.id);

export function getStep(id) {
    return STEPS.find(step => step.id === id);
}

/** Returns why a step cannot run yet for `facts.bug`, or null when it can. */
export function blockedReason(stepId, facts) {
    if (!facts.cli.installed) {
        return 'specify-cli is not installed.';
    }
    if (!facts.initialized) {
        return 'This folder is not a Spec Kit project yet. Set it up with the button at the top.';
    }
    if (facts.extension !== 'installed') {
        const state = facts.extension === 'disabled' ? 'disabled' : 'not installed';
        return `The bug extension is ${state}. Fix that with the button at the top.`;
    }
    if (stepId === 'fix') {
        if (!facts.bug?.assessment) {
            return 'Needs assessment.md. Run Assess first.';
        }
        return facts.bug.verdict?.toLowerCase().startsWith('invalid')
            ? 'The assessment says the report is invalid, so there is nothing to fix.'
            : null;
    }
    if (stepId === 'test' && !facts.bug?.fix) {
        return 'Needs fix.md. Run Fix first.';
    }
    return null;
}

/** `[step, recommended]` choices for each result; `new` means assessing another bug. */
function choices(stepId, outcome) {
    const failed = outcome === 'failed';
    switch (stepId) {
        case 'assess':
            if (outcome === 'invalid') {
                return [['new'], ['assess']];
            }
            return failed ? [['assess', true], ['new']] : [['fix', true], ['assess'], ['new']];
        case 'fix':
            return failed ? [['fix', true], ['assess']] : [['test', true], ['fix'], ['assess']];
        default:
            return outcome === 'verified' ? [['new'], ['test']] : [['fix', true], ['assess'], ['test']];
    }
}

function nextLabel(from, to) {
    const { title } = getStep(to);
    if (from === to) {
        return to === 'assess' ? 'Assess this bug again' : `Run ${title} again`;
    }
    return STEP_IDS.indexOf(to) < STEP_IDS.indexOf(from) ? `Go back to ${title}` : title;
}

/** Choices offered to the user once a step has finished. */
export function nextOptions(stepId, outcome, facts) {
    return choices(stepId, outcome).map(([choice, recommended = false]) => {
        const newBug = choice === 'new';
        const id = newBug ? 'assess' : choice;
        return {
            stepId: id,
            command: getStep(id).command,
            label: newBug ? 'Assess a new bug' : nextLabel(stepId, id),
            recommended,
            optional: false,
            blocked: blockedReason(id, facts),
            newBug,
        };
    });
}

export function buildPrompt({ stepId, args, projectDir, instanceId, runId }) {
    const step = getStep(stepId);
    const skill = `speckit-bug-${stepId}`;
    const outcomes = {
        assess: '"completed" or "invalid" (the verdict)',
        fix: '"completed" or "partial" (the fix status)',
        test: '"verified", "partial" or "failed" (the test result)',
    }[stepId];
    return [
        `Run the ${skill} skill (${step.command}) now for the project at ${projectDir}.`,
        `If that skill is not in your skill list, follow ${path.join(projectDir, '.github', 'skills', skill, 'SKILL.md')} instead.`,
        '',
        `The skill's arguments ($ARGUMENTS) are exactly the text between the speckit-arguments tags:\n<speckit-arguments>\n${args}\n</speckit-arguments>`,
        '',
        'Rules for this run:',
        '- Run only this step. Do not start any other speckit step; I choose the next one in the workflow canvas.',
        '- Use the slug given in the arguments exactly; the later steps rely on it.',
        '- When the skill has fully finished (after any questions it asks me are answered), call invoke_canvas_action with '
            + `instanceId "${instanceId}", actionName "complete_step" and input {"runId": "${runId}", "summary": "<what was produced, `
            + `decisions, open issues and suggested input for the next step>", "outcome": ${outcomes}}. `
            + 'Use outcome "failed" if the step could not finish.',
    ].join('\n');
}
