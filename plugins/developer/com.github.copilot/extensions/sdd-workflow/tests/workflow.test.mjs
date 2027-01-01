import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { fetchLatestText } from '../lib/project.mjs';
import { CONSTITUTION_URL } from '../lib/steps.mjs';
import { createWorkflow } from '../lib/workflow.mjs';

const TEMPLATE = '# [PROJECT_NAME] Constitution\n\n### [PRINCIPLE_1_NAME]\n';

let root;
let prompts;
let installed;

async function put(relative, content) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content, 'utf8');
}

const workflow = () => createWorkflow({
    projectDir: root,
    dataHome: path.join(root, 'home'),
    checkCli: async () => ({ installed, version: installed ? 'specify 1.0.0' : null }),
    send: async prompt => prompts.push(prompt),
});

const stepOf = (snapshot, id) => snapshot.steps.find(step => step.id === id);

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sdd-workflow-'));
    prompts = [];
    installed = true;
    await put('.specify/templates/constitution-template.md', TEMPLATE);
    await put('.specify/memory/constitution.md', TEMPLATE.replace(/\n/g, '\r\n'));
});

afterEach(() => rm(root, { recursive: true, force: true }));

test('every step is refused while specify-cli is missing', async () => {
    installed = false;
    const sdd = workflow();
    const snapshot = await sdd.snapshot();
    assert.ok(snapshot.steps.every(step => step.blocked === 'specify-cli is not installed.'));
    await assert.rejects(sdd.run({ stepId: 'constitution', input: 'x' }), { code: 'cli_missing' });
    assert.equal(prompts.length, 0);
});

test('a plain folder can be turned into a Spec Kit project, and retried after a failure', async () => {
    await rm(path.join(root, '.specify'), { recursive: true });
    let fail = true;
    let reloads = 0;
    const sdd = createWorkflow({
        projectDir: root,
        dataHome: path.join(root, 'home'),
        checkCli: async () => ({ installed, version: null }),
        init: async () => {
            await put('.specify/memory/constitution.md', TEMPLATE);
            if (fail) {
                throw new Error('disk full');
            }
        },
        reloadSkills: async () => { reloads++; },
    });
    assert.equal((await sdd.snapshot()).initialized, false);

    installed = false;
    await assert.rejects(sdd.initialize(), { code: 'cli_missing' });
    installed = true;
    await assert.rejects(sdd.initialize(), { code: 'init_failed', message: /disk full/ });
    assert.equal((await sdd.snapshot()).initialized, false);

    fail = false;
    await sdd.initialize();
    const snapshot = await sdd.snapshot();
    assert.equal(snapshot.initialized, true);
    assert.equal(stepOf(snapshot, 'constitution').status, 'ready');
    assert.equal(reloads, 1);
    await assert.rejects(sdd.initialize(), { code: 'already_initialized' });
});

test('constitution turns optional only once it differs from the template', async () => {
    let snapshot = await workflow().snapshot();
    assert.equal(stepOf(snapshot, 'constitution').optional, false);
    assert.equal(stepOf(snapshot, 'specify').status, 'blocked');

    await put('.specify/memory/constitution.md', '# Photo Constitution\n\nTest first.\n');
    snapshot = await workflow().snapshot();
    assert.equal(stepOf(snapshot, 'constitution').optional, true);
    assert.equal(stepOf(snapshot, 'specify').status, 'ready');
});

test('specify requires a non-empty intent.md', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    await put('notes.md', 'Build albums');
    await put('empty/intent.md', '\n');
    const sdd = workflow();
    for (const sourcePath of [undefined, 'notes.md', 'missing/intent.md', 'empty/intent.md']) {
        await assert.rejects(sdd.run({ stepId: 'specify', sourcePath }), { code: 'invalid_source' });
    }
    assert.equal(prompts.length, 0);
});

test('specify also accepts typed text instead of a file', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    const sdd = workflow();
    await assert.rejects(sdd.run({ stepId: 'specify', sourceText: '  ' }), { code: 'invalid_source' });
    await sdd.run({ stepId: 'specify', sourceText: 'Let users share albums', instanceId: 'a' });
    assert.match(prompts[0], /Feature description:\n\nLet users share albums/);
});

test('completion asks for the next step and offers the output as its input', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    await put('intent.md', 'Build a photo organizer');
    const sdd = workflow();
    const { runId } = await sdd.run({ stepId: 'specify', sourcePath: 'intent.md', instanceId: 'panel-1' });
    assert.match(prompts[0], /Build a photo organizer/);
    assert.ok(prompts[0].includes(runId) && prompts[0].includes('panel-1'));
    await assert.rejects(sdd.run({ stepId: 'constitution' }), { code: 'busy' });

    await put('.specify/feature.json', JSON.stringify({ feature_directory: 'specs/001-photos' }));
    await put('specs/001-photos/spec.md', '# Spec');
    await sdd.complete({ runId, summary: 'Spec written; ordering is ambiguous.' });

    const snapshot = await workflow().snapshot();
    assert.equal(stepOf(snapshot, 'specify').status, 'done');
    const options = snapshot.pendingChoice.options;
    assert.deepEqual(options.map(option => option.stepId), ['clarify', 'plan', 'specify']);
    assert.equal(options.find(option => option.recommended).stepId, 'plan');
    assert.equal(options.find(option => option.stepId === 'clarify').optional, true);

    await sdd.run({
        stepId: 'clarify',
        carry: { stepId: 'specify', text: snapshot.outputs[0].summary },
        instanceId: 'panel-1',
    });
    assert.match(prompts[1], /from \/speckit-specify:\nSpec written; ordering is ambiguous\./);
});

test('the step picked for next stays selected until it completes or another step is run', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    const sdd = workflow();
    const selected = async () => (await workflow().snapshot()).steps.filter(step => step.selected).map(step => step.id);

    await sdd.dismissChoice({ stepId: 'specify' });
    assert.deepEqual(await selected(), ['specify']);
    const cancelled = await sdd.run({ stepId: 'specify', sourceText: 'Albums' });
    assert.deepEqual(await selected(), ['specify']);
    await sdd.cancel({ runId: cancelled.runId });
    assert.deepEqual(await selected(), ['specify']);
    const { runId } = await sdd.run({ stepId: 'specify', sourceText: 'Albums' });
    await sdd.complete({ runId, summary: 'Spec written.' });
    assert.deepEqual(await selected(), []);

    await sdd.dismissChoice({ stepId: 'specify' });
    await sdd.run({ stepId: 'constitution' });
    assert.deepEqual(await selected(), []);
});

test('the default constitution is read from the gist every time', async () => {
    let gist = 'First';
    const sdd = createWorkflow({
        projectDir: root,
        dataHome: path.join(root, 'home'),
        fetchText: async url => {
            assert.equal(url, CONSTITUTION_URL);
            if (!gist) {
                throw new Error('offline');
            }
            return gist;
        },
    });
    assert.deepEqual(await sdd.defaultConstitution(), { content: 'First' });
    gist = 'Second';
    assert.deepEqual(await sdd.defaultConstitution(), { content: 'Second' });
    gist = null;
    await assert.rejects(sdd.defaultConstitution(), { code: 'default_unavailable', message: /offline/ });
});

test('a download bypasses caches and refuses error pages and empty text', async () => {
    const urls = [];
    const reply = (status, text) => async url => {
        urls.push(url);
        return { ok: status === 200, status, text: async () => text };
    };
    const address = 'https://example.test/raw';
    assert.equal(await fetchLatestText(address, reply(200, '\uFEFF# Rules\r\n\r\nTest first.\r\n')),
        '# Rules\n\nTest first.');
    assert.ok(urls[0].searchParams.has('t'));
    await assert.rejects(fetchLatestText(address, reply(404, 'Not Found')), { message: 'HTTP 404' });
    await assert.rejects(fetchLatestText(address, reply(200, '\n')), { message: 'it is empty' });
});

test('a failed new-feature specify keeps the previous feature record', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    await put('.specify/feature.json', JSON.stringify({ feature_directory: 'specs/001-photos' }));
    await put('specs/001-photos/spec.md', '# Spec');
    await put('intent.md', 'Add sharing');
    const sdd = workflow();
    const first = await sdd.run({ stepId: 'specify', sourcePath: 'intent.md', mode: 'update' });
    assert.match(prompts[0], /SPECIFY_FEATURE_DIRECTORY=specs\/001-photos/);
    await sdd.complete({ runId: first.runId, summary: 'Original spec.' });

    await put('intent.md', 'Add sharing');
    const second = await sdd.run({ stepId: 'specify', sourcePath: 'intent.md', mode: 'new' });
    await sdd.complete({ runId: second.runId, summary: 'Script failed.', outcome: 'failed' });
    const snapshot = await sdd.snapshot();
    assert.equal(stepOf(snapshot, 'specify').status, 'done');
    assert.match(snapshot.outputs[0].summary, /^Original spec\./);
});

test('the file list leaves out intent.md files that already belong to a spec or a bug', async () => {
    for (const file of ['intent.md', 'docs/intent.md', 'specs/intent.md', 'specs/001-a/notes/intent.md', '.specify/bugs/crash/intent.md']) {
        await put(file, 'x');
    }
    const { sources } = await workflow().snapshot();
    assert.deepEqual(sources, ['docs/intent.md', 'intent.md']);
});

test('completing specify moves a project intent.md, copies an outside one and keeps the earlier one', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    await put('docs/intent.md', 'First');
    const outside = await mkdtemp(path.join(os.tmpdir(), 'sdd-outside-'));
    const external = path.join(outside, 'intent.md');
    await writeFile(external, 'Second', 'utf8');
    const read = relative => readFile(path.join(root, relative), 'utf8');
    const sdd = workflow();
    const specify = async (sourcePath, mode, directory) => {
        const { runId } = await sdd.run({ stepId: 'specify', sourcePath, mode });
        if (directory) {
            await put('.specify/feature.json', JSON.stringify({ feature_directory: directory }));
            await put(`${directory}/spec.md`, '# Spec');
        }
        await sdd.complete({ runId, summary: 'Spec written.' });
        return (await sdd.snapshot()).pendingChoice.note;
    };
    try {
        assert.match(await specify('docs/intent.md', 'new', null), /left where it is/);
        assert.equal(await read('docs/intent.md'), 'First');

        assert.equal(await specify('docs/intent.md', 'new', 'specs/001-a'), 'intent.md was moved to specs/001-a/intent.md.');
        await assert.rejects(read('docs/intent.md'), { code: 'ENOENT' });
        assert.deepEqual((await sdd.snapshot()).sources, []);

        assert.match(await specify(external, 'update', 'specs/001-a'), /was copied to/);
        assert.equal(await readFile(external, 'utf8'), 'Second');
        assert.equal(await read('specs/001-a/intent.md'), 'Second');
        assert.equal(await read('specs/001-a/intent-1.md'), 'First');

        // Reusing another spec's intent must not take it away from that spec.
        await specify('specs/001-a/intent.md', 'new', 'specs/002-b');
        assert.equal(await read('specs/001-a/intent.md'), 'Second');
        assert.equal(await read('specs/002-b/intent.md'), 'Second');
    } finally {
        await rm(outside, { recursive: true, force: true });
    }
});

test('references to the filed intent.md are rewritten relative to each spec file', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    await put('docs/intent.md', 'Albums');
    const source = path.join(root, 'docs', 'intent.md');
    const read = relative => readFile(path.join(root, 'specs/001-a', relative), 'utf8');
    const unrelated = 'other/docs/intent.md docs/intent.md.bak mydocs/intent.md';
    const sdd = workflow();
    const { runId } = await sdd.run({ stepId: 'specify', sourcePath: 'docs/intent.md' });
    await put('.specify/feature.json', JSON.stringify({ feature_directory: 'specs/001-a' }));
    await put('specs/001-a/spec.md', [
        `Feature source file: ${source}. Use it.`,
        '[a](../../docs/intent.md) `docs/intent.md` ./docs/intent.md /docs/intent.md',
        `${pathToFileURL(source).href} ${source.split(path.sep).join('/')}`,
        unrelated,
    ].join('\r\n'));
    await put('specs/001-a/checklists/requirements.md',
        '[b](../../../docs/intent.md#goals) [c](intent.md) Source: docs\\intent.md. Named intent.md');
    await sdd.complete({ runId, summary: 'Spec written.' });

    assert.equal(await read('spec.md'), [
        'Feature source file: intent.md. Use it.',
        '[a](intent.md) `intent.md` intent.md intent.md',
        'intent.md intent.md',
        unrelated,
    ].join('\r\n'));
    assert.equal(await read('checklists/requirements.md'),
        '[b](../intent.md#goals) [c](../intent.md) Source: ../intent.md. Named intent.md');
    assert.equal(await read('intent.md'), 'Albums');
    assert.match((await sdd.snapshot()).pendingChoice.note, /updated in .*spec\.md/);

    // Running Specify again on the filed intent must not leave its absolute path behind.
    const filed = path.join(root, 'specs', '001-a', 'intent.md');
    const again = await sdd.run({ stepId: 'specify', sourcePath: filed, mode: 'update' });
    await put('specs/001-a/spec.md', `Source: ${filed}.`);
    await sdd.complete({ runId: again.runId, summary: 'Spec updated.' });
    assert.equal(await read('spec.md'), 'Source: intent.md.');
    assert.equal(await read('intent.md'), 'Albums');
});

test('references to an intent.md from outside the project are rewritten, spaces and all', async () => {
    await put('.specify/memory/constitution.md', '# Photo Constitution\n');
    const outside = await mkdtemp(path.join(os.tmpdir(), 'sdd my vault-'));
    const source = path.join(outside, 'intent.md');
    await writeFile(source, 'Albums', 'utf8');
    try {
        const sdd = workflow();
        const { runId } = await sdd.run({ stepId: 'specify', sourcePath: source });
        await put('.specify/feature.json', JSON.stringify({ feature_directory: 'specs/001-a' }));
        const relative = path.relative(path.join(root, 'specs/001-a'), source);
        await put('specs/001-a/spec.md', `${source}\n[a](<${relative}>)\n[b](${pathToFileURL(source).href})\n`);
        await sdd.complete({ runId, summary: 'Spec written.' });

        assert.equal(await readFile(path.join(root, 'specs/001-a/spec.md'), 'utf8'),
            'intent.md\n[a](<intent.md>)\n[b](intent.md)\n');
    } finally {
        await rm(outside, { recursive: true, force: true });
    }
});

test('converge needs an implement run and loops back when tasks are appended', async () => {
    await put('.specify/feature.json', JSON.stringify({ feature_directory: 'specs/001-photos' }));
    await put('specs/001-photos/tasks.md', '- [ ] T001 do it\n');
    const sdd = workflow();
    await assert.rejects(sdd.run({ stepId: 'converge' }), { message: 'Run Implement first.' });

    await put('specs/001-photos/tasks.md', '- [x] T001 do it\n');
    const { runId } = await sdd.run({ stepId: 'converge' });
    await sdd.complete({ runId, summary: 'Two gaps.', outcome: 'tasks-appended' });
    const { pendingChoice } = await sdd.snapshot();
    assert.equal(pendingChoice.options.find(option => option.recommended).stepId, 'implement');
});
