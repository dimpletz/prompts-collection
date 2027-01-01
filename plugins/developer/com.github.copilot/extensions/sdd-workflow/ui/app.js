const $ = selector => document.querySelector(selector);
const cards = new Map();
let state = null;
let shownChoice = null;
let submitting = false;
const SOURCE_HINT = 'Choose an intent.md, enter its path, or write the intent below.';

function element(tag, properties = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(properties)) {
        if (key === 'class') {
            node.className = value;
        } else if (key.startsWith('on')) {
            node.addEventListener(key.slice(2), value);
        } else if (key in node) {
            node[key] = value;
        } else {
            node.setAttribute(key, value);
        }
    }
    node.append(...children.filter(child => child !== null));
    return node;
}

async function api(path, body) {
    const response = await fetch(path, body === undefined ? undefined : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.message);
    }
    return result;
}

function announce(message, isError = false) {
    $('#status').textContent = message;
    $('#status').classList.toggle('error', isError);
}

async function act(operation, success) {
    try {
        await operation();
        announce(success);
    } catch (error) {
        announce(error.message, true);
    }
    await refresh();
}

function field(labelText, control) {
    return element('label', {}, element('span', {}, labelText), control);
}

function setOptions(select, options) {
    const signature = JSON.stringify(options);
    if (select.dataset.signature !== signature) {
        const current = select.value;
        select.replaceChildren(...options.map(([value, text]) => element('option', { value }, text)));
        select.value = options.some(([value]) => value === current) ? current : options[0][0];
        select.dataset.signature = signature;
    }
}

async function previewSource(card) {
    const path = card.path.value.trim();
    let result = { error: null, preview: '', note: SOURCE_HINT };
    if (path) {
        try {
            result = await api(`api/source?path=${encodeURIComponent(path)}`);
        } catch (error) {
            result = { error: error.message, preview: '' };
        }
        // A slower, older check must not overwrite the result for what is in the box now.
        if (path !== card.path.value.trim()) {
            return;
        }
    }
    const note = result.error ?? result.note ?? 'Ready.';
    card.sourceNote.classList.toggle('error', Boolean(result.error));
    // Rewriting unchanged text would reset the preview's scroll position on every refresh.
    if (card.sourceNote.textContent !== note) {
        card.sourceNote.textContent = note;
    }
    if (card.preview.textContent !== result.preview) {
        card.preview.textContent = result.preview;
    }
}

function buildSpecifyFields(card) {
    card.found = element('select', {
        onchange: () => {
            card.path.value = card.found.value;
            previewSource(card);
        },
    });
    card.recordedSource = null;
    card.path = element('input', { type: 'text', onchange: () => previewSource(card) });
    card.text = element('textarea', { rows: 5, maxLength: 20000, oninput: () => syncSourceFields(card) });
    card.textNote = element('p', { class: 'note', hidden: true }, 'Using your text. Clear it to choose a file instead.');
    card.mode = element('select', {});
    card.sourceNote = element('p', { class: 'note' }, SOURCE_HINT);
    card.preview = element('pre', {});
    return [
        element('fieldset', {},
            element('legend', {}, 'Feature source (required): a file, a file path or your own text'),
            field('Found in this project', card.found),
            field('Or enter a file path', card.path),
            card.sourceNote,
            element('details', {}, element('summary', {}, 'Preview'), card.preview),
            field('Or write the intent here', card.text),
            card.textNote),
        field('Target', card.mode),
    ];
}

/** Typed text replaces the file, so the file fields are switched off while there is any. */
function syncSourceFields(card) {
    const typed = Boolean(card.text.value.trim());
    card.found.disabled = card.path.disabled = card.text.disabled || typed;
    card.textNote.hidden = !typed;
}

const isBusy = () => submitting || Boolean(state.running);

/** Reads the default from the gist again, replacing the input only if the user has not edited it. */
async function loadDefault(card) {
    const note = card.defaultNote;
    let content;
    try {
        ({ content } = await api('api/default-constitution'));
    } catch (error) {
        note.textContent = `${error.message}. Type your own principles, or use Re-check to try again.`;
        note.classList.add('error');
        throw error;
    }
    const changed = content !== card.loadedDefault;
    if (card.input.value === card.loadedDefault) {
        card.input.value = content;
    }
    card.loadedDefault = content;
    note.textContent = 'The default is read from the gist each time.';
    note.classList.remove('error');
    return changed;
}

function fillCarry(card) {
    const output = state.outputs.find(item => item.stepId === card.carryFrom.value);
    card.carryText.value = output?.summary ?? '';
    card.carryBox.hidden = !output;
}

function buildCard(step) {
    const card = { stepId: step.id };
    card.badge = element('span', { class: 'badge' });
    card.state = element('span', { class: 'state' });
    card.input = element('textarea', { rows: step.remoteDefault ? 15 : 3, placeholder: step.placeholder });
    if (step.remoteDefault) {
        card.loadedDefault = '';
        card.defaultNote = element('p', { class: 'note' }, 'Reading the default from the gist…');
    }
    card.carryFrom = element('select', { onchange: () => fillCarry(card) });
    card.carryText = element('textarea', { rows: 4 });
    card.carryBox = element('div', { hidden: true }, field('Carried-over output (editable)', card.carryText));
    card.reason = element('p', { class: 'note' });
    card.runButton = element('button', { type: 'submit', class: 'primary' }, `Run ${step.command}`);

    card.doneNotes = element('textarea', { rows: 3 });
    card.doneOutcome = element('select', {});
    const outcomes = {
        analyze: [['clean', 'Clean'], ['issues-found', 'Issues found'], ['failed', 'Failed']],
        converge: [['converged', 'Converged'], ['tasks-appended', 'Tasks appended'], ['failed', 'Failed']],
    }[step.id] ?? [['completed', 'Completed'], ['failed', 'Failed']];
    setOptions(card.doneOutcome, outcomes);
    card.running = element('fieldset', { class: 'running', hidden: true },
        element('legend', {}, 'Running in chat'),
        element('p', {}, 'Answer any questions in the chat. The agent reports completion here; if it does not, mark it done yourself.'),
        field('Result', card.doneOutcome),
        field('Output to carry forward (optional)', card.doneNotes),
        element('button', {
            type: 'button',
            onclick: () => act(async () => {
                await api('api/complete', { runId: state.running.runId, summary: card.doneNotes.value, outcome: card.doneOutcome.value });
                card.doneNotes.value = '';
            }, `${step.command} marked done.`),
        }, 'Mark done'),
        element('button', {
            type: 'button',
            onclick: () => act(() => api('api/cancel', { runId: state.running.runId }), `${step.command} cancelled.`),
        }, 'Cancel run'));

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
                mode: card.mode?.value,
            };
            // Lock straight away, so nothing can be changed or sent twice while the request is in flight.
            submitting = true;
            renderControls();
            act(async () => {
                try {
                    // An unedited default must be the gist as it is now, and seen before it is sent.
                    if (card.defaultNote && card.input.value === card.loadedDefault && await loadDefault(card)) {
                        throw new Error('The default constitution has changed on the gist. Review it, then run again.');
                    }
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
    ...(step.id === 'specify' ? buildSpecifyFields(card) : []),
    field(step.inputLabel, card.input),
    ...(card.defaultNote ? [card.defaultNote] : []),
    field('Use output from a previous step', card.carryFrom),
    card.carryBox,
    card.reason,
    card.runButton);

    card.node = element('section', { id: `step-${step.id}`, class: 'card', tabIndex: -1 },
        element('h2', {}, `${cards.size + 1}. ${step.title} `, card.badge, card.state),
        element('p', {}, element('code', {}, step.command), ` ${step.purpose}`),
        card.form,
        card.running);
    cards.set(step.id, card);
    return card.node;
}

const STATUS_TEXT = {
    running: 'Running',
    done: 'Done',
    detected: 'Artifact found',
    failed: 'Failed',
    ready: 'Ready',
    blocked: 'Waiting',
};

function renderHeader() {
    const { cli, constitution, feature, projectDir } = state;
    const rows = [
        ['specify-cli', cli.installed ? cli.version || 'installed' : 'not installed'],
        ['Project', projectDir],
    ];
    if (state.initialized) {
        rows.push(
            ['Constitution', constitution.ready ? 'defined (step 1 is optional)' : 'still the template (step 1 is required)'],
            ['Active feature', feature.dir ?? 'none yet']);
    }
    if (feature.tasksTotal) {
        rows.push(['Tasks', `${feature.tasksDone} of ${feature.tasksTotal} done`]);
    }
    $('#facts').replaceChildren(...rows.flatMap(([term, value]) => [element('dt', {}, term), element('dd', {}, value)]));

    $('#banner').textContent = cli.installed ? '' : 'specify-cli is not installed, so all inputs are disabled. '
        + 'The developer plugin installs it when a new session starts (Python 3.11 or higher is required).';
    $('#banner').hidden = cli.installed;

    $('#setup').hidden = state.initialized;
    $('#setup-dir').textContent = projectDir;
    $('#setup-run').disabled = !cli.installed || state.initializing;
    $('#setup-run').textContent = state.initializing ? 'Setting up…' : 'Make this a Spec Kit project';
}

function renderFlow() {
    const signature = JSON.stringify(state.steps.map(step => [step.status, step.optional, step.selected]));
    if ($('#flow').dataset.signature === signature) {
        return;
    }
    $('#flow').dataset.signature = signature;
    $('#flow').replaceChildren(...state.steps.map(step => element('li', {
        class: [step.status, step.optional && 'optional', step.selected && 'selected'].filter(Boolean).join(' '),
    },
        element('button', { type: 'button', onclick: () => focusCard(step.id) },
            element('span', {}, step.title),
            element('small', {}, `${step.optional ? 'Optional · ' : ''}${STATUS_TEXT[step.status]}`)))));
}

function renderCard(step) {
    const card = cards.get(step.id);
    card.node.classList.toggle('optional', step.optional);
    card.node.classList.toggle('selected', step.selected);
    card.badge.textContent = step.optional ? 'OPTIONAL' : 'Required';
    card.state.textContent = STATUS_TEXT[step.status];
    card.state.className = `state ${step.status}`;

    setOptions(card.carryFrom, [['', 'None'], ...state.outputs.map(output => [output.stepId, `${output.command} output`])]);
    if (!card.carryFrom.value) {
        card.carryBox.hidden = true;
    }

    if (step.id === 'specify') {
        setOptions(card.found, [['', state.sources.length ? 'Choose a file…' : 'No intent.md found'],
            ...state.sources.map(source => [source, source])]);
        setOptions(card.mode, state.feature.spec
            ? [['new', 'Create a new feature'], ['update', `Update ${state.feature.dir}`]]
            : [['new', 'Create a new feature']]);
        // Follow the recorded source, which changes when Specify files the intent.md beside the spec.
        if (card.recordedSource !== step.source) {
            card.recordedSource = step.source;
            card.path.value = step.source ?? '';
        }
        // Checked on every refresh so the message cannot outlive a change on disk, but not mid-typing.
        if (document.activeElement !== card.path) {
            previewSource(card);
        }
    }

    const isRunning = step.status === 'running';
    card.running.hidden = !isRunning;
    card.form.hidden = isRunning;

    const busy = state.running && !isRunning ? `Waiting for /speckit-${state.running.stepId} to finish.` : null;
    card.reason.textContent = step.blocked ?? busy ?? '';
}

/** While a step runs, only step navigation and that step's "Mark done" and "Cancel run" controls stay usable. */
function renderControls() {
    const installed = state.cli.installed;
    const busy = isBusy();
    $('#refresh').disabled = busy;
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
    refreshDefault(card);
}

function refreshDefault(card) {
    if (card.defaultNote) {
        // The card's note already reports a failure.
        loadDefault(card).catch(() => {});
    }
}

function choose(option) {
    $('#next-dialog').close();
    const card = cards.get(option.stepId);
    if (card.path) {
        if (option.newFeature) {
            // The finished feature's source must not be reused for the next one.
            card.found.value = card.path.value = card.text.value = '';
            previewSource(card);
        }
        card.mode.value = !option.newFeature && state.feature.spec ? 'update' : 'new';
    }
    // Carrying output forward is always the user's choice.
    card.carryFrom.value = '';
    fillCarry(card);
    act(() => api('api/dismiss-choice', { stepId: option.stepId }), `Selected ${option.command}. Review its input, then run it.`)
        .then(() => focusCard(option.stepId));
}

function renderChoice() {
    const dialog = $('#next-dialog');
    const choice = state.pendingChoice;
    if (!choice || !state.cli.installed) {
        shownChoice = null;
        dialog.close();
        return;
    }
    const signature = JSON.stringify(choice);
    if (dialog.dataset.signature !== signature) {
        dialog.dataset.signature = signature;
        fillChoice(choice);
    }
    // Open once per completion, so a dialog closed with Escape stays closed.
    if (shownChoice !== choice.completedAt) {
        shownChoice = choice.completedAt;
        if (!dialog.open) {
            dialog.showModal();
        }
    }
}

function fillChoice(choice) {
    const result = choice.outcome === 'completed' ? 'finished' : `finished: ${choice.outcome}`;
    $('#next-summary').textContent = `${choice.command} ${result}.`
        + (choice.note ? ` ${choice.note}` : '')
        + (choice.outcome === 'converged' ? ' The feature has converged: review the code and open a pull request.' : '');
    $('#next-options').replaceChildren(...choice.options.map(option => element('button', {
        type: 'button',
        class: `${option.optional ? 'optional' : ''} ${option.recommended ? 'primary' : ''}`.trim(),
        disabled: Boolean(option.blocked),
        onclick: () => choose(option),
    },
    element('span', {}, option.label),
    element('small', {}, [option.command, option.optional ? 'optional' : null, option.recommended ? 'recommended' : null, option.blocked]
        .filter(Boolean).join(' · ')))));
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
        cards.forEach(refreshDefault);
    }
    renderHeader();
    renderFlow();
    state.steps.forEach(renderCard);
    renderControls();
    renderChoice();
}

$('#refresh').addEventListener('click', () => refresh(true).then(() => {
    cards.forEach(refreshDefault);
    announce('Checked.');
}));
$('#setup-run').addEventListener('click', () => {
    $('#setup-run').disabled = true;
    announce('Setting up Spec Kit…');
    act(() => api('api/init', {}), 'This folder is now a Spec Kit project. Start with Constitution.')
        .then(() => state.initialized && focusCard('constitution'));
});
$('#next-later').addEventListener('click', () => $('#next-dialog').close('later'));
$('#next-dialog').addEventListener('close', () => {
    if ($('#next-dialog').returnValue === 'later') {
        $('#next-dialog').returnValue = '';
        act(() => api('api/dismiss-choice', {}), 'You can run any available step.');
    }
});

async function poll() {
    await refresh();
    setTimeout(poll, 2500);
}
poll();
