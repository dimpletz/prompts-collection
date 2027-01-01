// Page helpers shared by the workflow canvases.
export const $ = selector => document.querySelector(selector);
export const SOURCE_HINT = 'Choose an intent.md, enter its path, or write the intent below.';
export const STATUS_TEXT = {
    running: 'Running',
    done: 'Done',
    detected: 'Artifact found',
    failed: 'Failed',
    ready: 'Ready',
    blocked: 'Waiting',
};
let shownChoice = null;

export function element(tag, properties = {}, ...children) {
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

export async function api(path, body) {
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

export function announce(message, isError = false) {
    $('#status').textContent = message;
    $('#status').classList.toggle('error', isError);
}

export function field(labelText, control) {
    return element('label', {}, element('span', {}, labelText), control);
}

export function setOptions(select, options) {
    const signature = JSON.stringify(options);
    if (select.dataset.signature !== signature) {
        const current = select.value;
        select.replaceChildren(...options.map(([value, text]) => element('option', { value }, text)));
        select.value = options.some(([value]) => value === current) ? current : options[0][0];
        select.dataset.signature = signature;
    }
}

/** Checks the chosen intent.md, then hands the result to `card.onPreview`. */
export async function previewSource(card) {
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
    card.onPreview?.(result);
}

export function buildSourceFields(card, legend) {
    card.found = element('select', {
        onchange: () => {
            card.path.value = card.found.value;
            previewSource(card);
        },
    });
    card.recordedSource = null;
    card.path = element('input', { type: 'text', onchange: () => previewSource(card) });
    card.text = element('textarea', {
        rows: 5,
        maxLength: 20000,
        oninput: () => {
            syncSourceFields(card);
            card.onType?.();
        },
    });
    card.textNote = element('p', { class: 'note', hidden: true }, 'Using your text. Clear it to choose a file instead.');
    card.sourceNote = element('p', { class: 'note' }, SOURCE_HINT);
    card.preview = element('pre', {});
    return element('fieldset', {},
        element('legend', {}, legend),
        field('Found in this project', card.found),
        field('Or enter a file path', card.path),
        card.sourceNote,
        element('details', {}, element('summary', {}, 'Preview'), card.preview),
        field('Or write the intent here', card.text),
        card.textNote);
}

export function setSourceOptions(card, sources) {
    setOptions(card.found, [['', sources.length ? 'Choose a file…' : 'No intent.md found'],
        ...sources.map(source => [source, source])]);
}

/** Typed text replaces the file, so the file fields are switched off while there is any. */
export function syncSourceFields(card) {
    const typed = Boolean(card.text.value.trim());
    card.found.disabled = card.path.disabled = card.text.disabled || typed;
    card.textNote.hidden = !typed;
}

export function renderFlow(steps, focusCard) {
    const signature = JSON.stringify(steps.map(step => [step.status, step.optional, step.selected]));
    if ($('#flow').dataset.signature === signature) {
        return;
    }
    $('#flow').dataset.signature = signature;
    $('#flow').replaceChildren(...steps.map(step => element('li', {
        class: [step.status, step.optional && 'optional', step.selected && 'selected'].filter(Boolean).join(' '),
    },
        element('button', { type: 'button', onclick: () => focusCard(step.id) },
            element('span', {}, step.title),
            element('small', {}, `${step.optional ? 'Optional · ' : ''}${STATUS_TEXT[step.status]}`)))));
}

/** Shows the "Which step next?" popup once for each completed step. */
export function renderChoice(choice, summarise, choose) {
    const dialog = $('#next-dialog');
    if (!choice) {
        shownChoice = null;
        dialog.close();
        return;
    }
    const signature = JSON.stringify(choice);
    if (dialog.dataset.signature !== signature) {
        dialog.dataset.signature = signature;
        $('#next-summary').textContent = summarise(choice);
        $('#next-options').replaceChildren(...choice.options.map(option => element('button', {
            type: 'button',
            class: `${option.optional ? 'optional' : ''} ${option.recommended ? 'primary' : ''}`.trim(),
            disabled: Boolean(option.blocked),
            onclick: () => {
                dialog.close();
                choose(option);
            },
        },
        element('span', {}, option.label),
        element('small', {}, [option.command, option.optional ? 'optional' : null, option.recommended ? 'recommended' : null, option.blocked]
            .filter(Boolean).join(' · ')))));
    }
    // Open once per completion, so a dialog closed with Escape stays closed.
    if (shownChoice !== choice.completedAt) {
        shownChoice = choice.completedAt;
        if (!dialog.open) {
            dialog.showModal();
        }
    }
}

export function onStopChosen(stop) {
    $('#next-later').addEventListener('click', () => $('#next-dialog').close('later'));
    $('#next-dialog').addEventListener('close', () => {
        if ($('#next-dialog').returnValue === 'later') {
            $('#next-dialog').returnValue = '';
            stop();
        }
    });
}

/** The controls that recover from a run the agent never reported. */
export function buildRunningFields(card, outcomes, { complete, cancel }) {
    card.doneNotes = element('textarea', { rows: 3 });
    card.doneOutcome = element('select', {});
    setOptions(card.doneOutcome, outcomes);
    card.running = element('fieldset', { class: 'running', hidden: true },
        element('legend', {}, 'Running in chat'),
        element('p', {}, 'Answer any questions in the chat. The agent reports completion here; if it does not, mark it done yourself.'),
        field('Result', card.doneOutcome),
        field('Output to carry forward (optional)', card.doneNotes),
        element('button', { type: 'button', onclick: complete }, 'Mark done'),
        element('button', { type: 'button', onclick: cancel }, 'Cancel run'));
    return card.running;
}
