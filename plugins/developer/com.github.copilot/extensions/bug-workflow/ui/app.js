import {
    $, STATUS_TEXT, announce, api, buildRunningFields, buildSourceFields, element, field, onStopChosen,
    previewSource, renderChoice, renderFlow, setOptions, setSourceOptions, syncSourceFields,
} from './common.js';

const cards = new Map();
let state = null;
let submitting = false;

async function act(operation, success) {
    try {
        await operation();
        announce(success);
    } catch (error) {
        announce(error.message, true);
    }
    await refresh();
}

const isBusy = () => submitting || Boolean(state.running);

function renderSlugNote(card) {
    const slug = card.slug.value.trim().toLowerCase();
    const existing = state?.bugs.find(bug => bug.slug === slug && bug.assessment);
    card.slugNote.textContent = existing
        ? `Bug ${slug} is already assessed. Running Assess again replaces that assessment; the agent asks first.`
        : 'Generated from the intent and used by Fix and Test. Change it if you like, or clear it to generate it again.';
}

/** Fills in the generated slug unless the user has typed their own. */
function offerSlug(card, slug) {
    if (!card.slug.value.trim() || card.slug.value === card.suggested) {
        card.slug.value = slug;
    }
    card.suggested = slug;
    renderSlugNote(card);
}

function buildAssessFields(card) {
    card.suggested = '';
    card.slug = element('input', { type: 'text', maxLength: 60, oninput: () => renderSlugNote(card) });
    card.slugNote = element('p', { class: 'note' });
    const source = buildSourceFields(card, 'Bug report (required): an intent.md, its path or your own text');

    const suggestFromText = async () => {
        const text = card.text.value.trim();
        if (!text) {
            previewSource(card);
            return;
        }
        try {
            const { slug } = await api('api/slug', { sourceText: text });
            if (text === card.text.value.trim()) {
                offerSlug(card, slug);
            }
        } catch {
            // Run generates one anyway.
        }
    };
    let timer;
    card.onType = () => {
        clearTimeout(timer);
        timer = setTimeout(suggestFromText, 400);
    };
    card.onPreview = result => {
        // Typed text replaces the file, and so does its slug.
        if (!card.text.value.trim()) {
            offerSlug(card, result.slug ?? '');
        }
    };
    return [source, field('Slug', card.slug), card.slugNote];
}

function fillCarry(card) {
    const output = state.outputs.find(item => item.stepId === card.carryFrom.value);
    card.carryText.value = output?.summary ?? '';
    card.carryBox.hidden = !output;
}

function buildCard(step) {
    const card = { stepId: step.id };
    card.state = element('span', { class: 'state' });
    card.input = element('textarea', { rows: 3, placeholder: step.placeholder });
    card.carryFrom = element('select', { onchange: () => fillCarry(card) });
    card.carryText = element('textarea', { rows: 4 });
    card.carryBox = element('div', { hidden: true }, field('Carried-over output (editable)', card.carryText));
    card.reason = element('p', { class: 'note' });
    card.runButton = element('button', { type: 'submit', class: 'primary' }, `Run ${step.command}`);
    card.target = step.id === 'assess' ? null : element('p', {});

    const outcomes = {
        assess: [['completed', 'Completed'], ['invalid', 'Invalid report'], ['failed', 'Failed']],
        fix: [['completed', 'Applied'], ['partial', 'Partially applied'], ['failed', 'Failed']],
        test: [['verified', 'Verified'], ['partial', 'Partial'], ['failed', 'Failed']],
    }[step.id];
    buildRunningFields(card, outcomes, {
        complete: () => act(async () => {
            await api('api/complete', { runId: state.running.runId, summary: card.doneNotes.value, outcome: card.doneOutcome.value });
            card.doneNotes.value = '';
        }, `${step.command} marked done.`),
        cancel: () => act(() => api('api/cancel', { runId: state.running.runId }), `${step.command} cancelled.`),
    });

    card.form = element('form', {
        onsubmit: event => {
            event.preventDefault();
            const carried = card.carryFrom.value && card.carryText.value.trim();
            const typed = card.text?.value.trim();
            const request = {
                stepId: step.id,
                input: card.input.value,
                carry: carried ? { stepId: card.carryFrom.value, text: card.carryText.value } : null,
                sourcePath: typed ? '' : card.path?.value,
                sourceText: typed,
                slug: card.slug ? card.slug.value : state.activeSlug,
            };
            // Lock straight away, so nothing can be changed or sent twice while the request is in flight.
            submitting = true;
            renderControls();
            act(async () => {
                try {
                    await api('api/run', request);
                } finally {
                    submitting = false;
                }
                // Sent once; a later run must not silently repeat stale output.
                card.carryFrom.value = '';
                fillCarry(card);
            }, `${step.command} sent to the agent.`);
        },
    },
    ...(step.id === 'assess' ? buildAssessFields(card) : [card.target]),
    field(step.inputLabel, card.input),
    field('Use output from a previous step', card.carryFrom),
    card.carryBox,
    card.reason,
    card.runButton);

    card.node = element('section', { id: `step-${step.id}`, class: 'card', tabIndex: -1 },
        element('h2', {}, `${cards.size + 1}. ${step.title} `, card.state),
        element('p', {}, element('code', {}, step.command), ` ${step.purpose}`),
        card.form,
        card.running);
    cards.set(step.id, card);
    return card.node;
}

function renderSetup() {
    const { cli, initialized, initializing, extension, projectDir } = state;
    const ready = initialized && extension === 'installed';
    $('#setup').hidden = ready;
    if (ready) {
        return;
    }
    const disabled = initialized && extension === 'disabled';
    const [title, text, button] = !initialized
        ? ['This folder is not a Spec Kit project yet',
            `Setting it up adds .specify/ and the speckit-* skills in .github/skills/, including the bug extension, to ${projectDir}. Other files are not changed.`,
            'Make this a Spec Kit project with bug fixing']
        : [`The bug extension is ${disabled ? 'disabled' : 'not installed'}`,
            `${disabled ? 'Enabling' : 'Installing'} it makes the speckit-bug-* skills available in ${projectDir}.`,
            `${disabled ? 'Enable' : 'Install'} the bug extension`];
    $('#setup-title').textContent = title;
    $('#setup-text').textContent = text;
    $('#setup-run').textContent = initializing ? 'Setting up…' : button;
    $('#setup-run').disabled = !cli.installed || initializing;
}

function renderHeader() {
    const { cli, extension, initialized, bugs, bug, activeSlug, projectDir } = state;
    const rows = [
        ['specify-cli', cli.installed ? cli.version || 'installed' : 'not installed'],
        ['Project', projectDir],
    ];
    if (initialized) {
        rows.push(['Bug extension', extension === 'broken' ? 'files missing' : extension === 'missing' ? 'not installed' : extension]);
    }
    if (bug) {
        rows.push(
            ['Assessment', bug.verdict ? `${bug.verdict}${bug.severity ? `, ${bug.severity} severity` : ''}` : 'not written yet'],
            ['Fix', bug.fixStatus ?? 'not applied yet'],
            ['Test result', bug.result ?? 'not tested yet']);
    }
    $('#facts').replaceChildren(...rows.flatMap(([term, value]) => [element('dt', {}, term), element('dd', {}, value)]));

    const slugs = bugs.map(item => item.slug).sort();
    if (activeSlug && !slugs.includes(activeSlug)) {
        slugs.unshift(activeSlug);
    }
    $('#bug-picker').hidden = !slugs.length;
    if (slugs.length) {
        setOptions($('#bug'), slugs.map(slug => [slug, slug]));
        if (document.activeElement !== $('#bug')) {
            $('#bug').value = activeSlug;
        }
    }

    $('#banner').textContent = cli.installed ? '' : 'specify-cli is not installed, so all inputs are disabled. '
        + 'The developer plugin installs it when a new session starts (Python 3.11 or higher is required).';
    $('#banner').hidden = cli.installed;
    renderSetup();
}

function renderCard(step) {
    const card = cards.get(step.id);
    card.node.classList.toggle('selected', step.selected);
    card.state.textContent = STATUS_TEXT[step.status];
    card.state.className = `state ${step.status}`;

    setOptions(card.carryFrom, [['', 'None'], ...state.outputs.map(output => [output.stepId, `${output.command} output`])]);
    if (!card.carryFrom.value) {
        card.carryBox.hidden = true;
    }

    if (step.id === 'assess') {
        setSourceOptions(card, state.sources);
        // Follow the recorded source, which changes when Assess files the intent.md with the bug.
        if (step.source && card.recordedSource !== step.source) {
            card.recordedSource = step.source;
            card.path.value = step.source;
            card.slug.value = '';
        }
        // Checked on every refresh so the message cannot outlive a change on disk, but not mid-typing.
        if (document.activeElement !== card.path) {
            previewSource(card);
        }
        renderSlugNote(card);
    } else {
        card.target.textContent = state.activeSlug ? `Runs for bug: ${state.activeSlug}` : 'No bug yet.';
    }

    const isRunning = step.status === 'running';
    card.running.hidden = !isRunning;
    card.form.hidden = isRunning;

    const busy = state.running && !isRunning ? `Waiting for /speckit-bug-${state.running.stepId} to finish.` : null;
    card.reason.textContent = step.blocked ?? busy ?? '';
}

/** While a step runs, only step navigation and that step's "Mark done" and "Cancel run" controls stay usable. */
function renderControls() {
    const installed = state.cli.installed;
    const busy = isBusy();
    $('#refresh').disabled = busy;
    $('#bug').disabled = busy;
    for (const step of state.steps) {
        const card = cards.get(step.id);
        for (const control of card.form.querySelectorAll('input, textarea, select, button')) {
            control.disabled = !installed || busy;
        }
        for (const control of card.running.querySelectorAll('input, textarea, select, button')) {
            control.disabled = !installed;
        }
        card.runButton.disabled ||= Boolean(step.blocked);
        if (card.text) {
            syncSourceFields(card);
        }
    }
}

function focusCard(stepId) {
    const card = cards.get(stepId);
    card.node.scrollIntoView({ block: 'start' });
    card.node.focus({ preventScroll: true });
}

function choose(option) {
    const card = cards.get(option.stepId);
    if (card.slug) {
        if (option.newBug) {
            // The finished bug's report and slug must not be reused for the next one.
            card.found.value = card.path.value = card.text.value = card.slug.value = '';
            previewSource(card);
        } else {
            card.slug.value = state.pendingChoice?.slug ?? state.activeSlug ?? '';
        }
        renderSlugNote(card);
    }
    // Carrying output forward is always the user's choice.
    card.carryFrom.value = '';
    fillCarry(card);
    act(() => api('api/dismiss-choice', { stepId: option.stepId }), `Selected ${option.command}. Review its input, then run it.`)
        .then(() => focusCard(option.stepId));
}

function summarise(choice) {
    const result = choice.outcome === 'completed' ? 'finished' : `finished: ${choice.outcome}`;
    return `${choice.command} ${result} for bug ${choice.slug}.`
        + (choice.note ? ` ${choice.note}` : '')
        + (choice.outcome === 'verified' ? ' The fix is verified: review the code and open a pull request.' : '');
}

async function refresh(force = false) {
    try {
        state = await api(force ? 'api/state?refresh=1' : 'api/state');
    } catch (error) {
        announce(error.message, true);
        return;
    }
    if (!cards.size) {
        $('#cards').append(...state.steps.map(buildCard));
    }
    renderHeader();
    renderFlow(state.steps, focusCard);
    state.steps.forEach(renderCard);
    renderControls();
    renderChoice(state.cli.installed ? state.pendingChoice : null, summarise, choose);
}

$('#refresh').addEventListener('click', () => refresh(true).then(() => announce('Checked.')));
$('#bug').addEventListener('change', () => {
    const slug = $('#bug').value;
    $('#bug').blur();
    act(() => api('api/select-bug', { slug }), `Active bug: ${slug}.`);
});
$('#setup-run').addEventListener('click', () => {
    $('#setup-run').disabled = true;
    announce('Setting up…');
    act(() => api('api/init', {}), 'Ready for bug fixing. Start with Assess.')
        .then(() => state.extension === 'installed' && focusCard('assess'));
});
onStopChosen(() => act(() => api('api/dismiss-choice', {}), 'You can run any available step.'));

async function poll() {
    await refresh();
    setTimeout(poll, 2500);
}
poll();
