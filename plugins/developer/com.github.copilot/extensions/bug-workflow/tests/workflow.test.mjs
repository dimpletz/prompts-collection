import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { suggestSlug, toSlug } from '../lib/bugs.mjs';
import { createWorkflow } from '../lib/workflow.mjs';

const REGISTRY = '.specify/extensions/.registry';

let root;
let prompts;
let commands;

async function put(relative, content) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content, 'utf8');
}

const read = relative => readFile(path.join(root, relative), 'utf8');

async function installExtension(enabled = true) {
    await put(REGISTRY, JSON.stringify({ extensions: { bug: { enabled } } }));
    await put('.specify/extensions/bug/extension.yml', 'extension:\n  id: bug\n');
}

const workflow = (overrides = {}) => createWorkflow({
    projectDir: root,
    dataHome: path.join(root, 'home'),
    checkCli: async () => ({ installed: true, version: 'specify 1.0.0' }),
    specify: async (dir, args) => {
        commands.push(args.join(' '));
        await installExtension();
    },
    send: async prompt => prompts.push(prompt),
    ...overrides,
});

const stepOf = (snapshot, id) => snapshot.steps.find(step => step.id === id);

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'bug-workflow-'));
    prompts = [];
    commands = [];
    await mkdir(path.join(root, '.specify'));
});

afterEach(() => rm(root, { recursive: true, force: true }));

/** Runs Assess and writes the report the skill would have written. */
async function assess(bugs, request, { outcome = 'completed', verdict = 'valid', write = true } = {}) {
    const { runId } = await bugs.run({ stepId: 'assess', ...request });
    const slug = prompts.at(-1).match(/^slug=(.+)$/m)[1];
    if (write) {
        await put(`.specify/bugs/${slug}/assessment.md`, `- **Verdict**: ${verdict}\n- **Severity**: high\n`);
    }
    await bugs.complete({ runId, summary: 'Assessed.', outcome });
    return { slug, note: (await bugs.snapshot()).pendingChoice.note };
}

test('a plain folder is initialised and given the bug extension', async () => {
    await rm(path.join(root, '.specify'), { recursive: true });
    const calls = [];
    const bugs = workflow({
        init: async () => {
            calls.push('init');
            await put('.specify/init-options.json', '{}');
        },
        reloadSkills: async () => calls.push('reload'),
    });
    assert.equal((await bugs.snapshot()).initialized, false);
    await bugs.initialize();
    const snapshot = await bugs.snapshot();
    assert.equal(snapshot.initialized, true);
    assert.equal(snapshot.extension, 'installed');
    assert.deepEqual(calls, ['init', 'reload']);
    assert.deepEqual(commands, ['extension add bug']);
    await assert.rejects(bugs.initialize(), { code: 'already_initialized' });
});

test('an existing Spec Kit project only gets the extension installed or enabled', async () => {
    const init = async () => assert.fail('must not initialise again');
    let snapshot = await workflow().snapshot();
    assert.equal(snapshot.extension, 'missing');
    assert.match(stepOf(snapshot, 'assess').blocked, /not installed/);
    await assert.rejects(workflow().run({ stepId: 'assess', sourceText: 'Crash' }), { code: 'blocked' });

    await assert.rejects(workflow({ init, specify: async () => { throw new Error('offline'); } }).initialize(),
        { code: 'extension_failed', message: /offline/ });
    await workflow({ init }).initialize();
    await installExtension(false);
    snapshot = await workflow().snapshot();
    assert.equal(snapshot.extension, 'disabled');
    await workflow({ init }).initialize();
    await rm(path.join(root, '.specify/extensions/bug'), { recursive: true });
    await workflow({ init }).initialize();
    assert.deepEqual(commands, ['extension add bug', 'extension enable bug', 'extension add bug --force']);
});

test('a slug comes from the problem statement and avoids existing bugs', () => {
    const intent = [
        '# intent.md', '', '## Requested by', 'Ron, developer', '', '## What they said', 'It is broken!', '',
        '## What problem this solves', 'Submitting an empty password crashes the login form.', '',
    ].join('\r\n');
    assert.equal(suggestSlug(intent), 'submitting-empty-password-crashes');
    assert.equal(suggestSlug(intent, ['submitting-empty-password-crashes']), 'submitting-empty-password-crashes-2');
    assert.equal(suggestSlug('# Café menu doesn\'t load\n'), 'cafe-menu-doesnt-load');
    assert.equal(suggestSlug('???'), 'bug');
    assert.equal(toSlug('  Login Timeout / 500! '), 'login-timeout-500');
});

test('the slug is generated unless overridden, and is then used by Fix and Test', async () => {
    await installExtension();
    await put('intent.md', 'Empty password crashes login');
    const bugs = workflow();
    const preview = await bugs.previewSource('intent.md');
    assert.equal(preview.slug, 'empty-password-crashes-login');
    assert.equal((await bugs.suggest({ sourceText: 'Avatar upload fails' })).slug, 'avatar-upload-fails');
    await assert.rejects(bugs.run({ stepId: 'assess', sourceText: 'x', slug: '!!!' }), { code: 'invalid_input' });

    const { slug } = await assess(bugs, { sourcePath: 'intent.md', slug: 'Login Crash' });
    assert.equal(slug, 'login-crash');
    await bugs.run({ stepId: 'fix', slug: 'login-crash' });
    assert.match(prompts.at(-1), /speckit-bug-fix skill[\s\S]*<speckit-arguments>\nslug=login-crash\n<\/speckit-arguments>/);
});

test('completing Assess moves a project intent.md to the bug and updates every document that used it', async () => {
    await installExtension();
    await put('docs/intent.md', 'Login crashes');
    await put('README.md', 'See [the intent](docs/intent.md) and `docs/intent.md`.');
    await put('docs/notes.md', 'Why: [intent](intent.md).');
    await put('other/docs/intent.md', 'Another');
    await put('other/README.md', 'See docs/intent.md, [local](docs/intent.md) and [loose](intent.md).');
    await put('.specify/bugs/old-bug/assessment.md', 'Related: ../../../docs/intent.md');
    const bugs = workflow();
    const { runId } = await bugs.run({ stepId: 'assess', sourcePath: 'docs/intent.md', slug: 'login-crash' });
    await put('.specify/bugs/login-crash/assessment.md', `**Source**: ${path.join(root, 'docs', 'intent.md')}`);
    await bugs.complete({ runId, summary: 'Assessed.' });

    assert.equal(await read('.specify/bugs/login-crash/intent.md'), 'Login crashes');
    await assert.rejects(read('docs/intent.md'), { code: 'ENOENT' });
    assert.equal(await read('.specify/bugs/login-crash/assessment.md'), '**Source**: intent.md');
    const moved = '.specify/bugs/login-crash/intent.md';
    assert.equal(await read('README.md'), `See [the intent](${moved}) and \`${moved}\`.`);
    assert.equal(await read('docs/notes.md'), `Why: [intent](../${moved}).`);
    assert.equal(await read('.specify/bugs/old-bug/assessment.md'), 'Related: ../login-crash/intent.md');
    // Those paths lead to that folder's own intent.md, not the one that moved.
    assert.equal(await read('other/README.md'), 'See docs/intent.md, [local](docs/intent.md) and [loose](intent.md).');

    const snapshot = await bugs.snapshot();
    assert.match(snapshot.pendingChoice.note, /was moved to \.specify\/bugs\/login-crash\/intent\.md\..*README\.md/);
    assert.deepEqual(snapshot.sources, ['other/docs/intent.md']);
    assert.equal((await bugs.previewSource(stepOf(snapshot, 'assess').source)).slug, 'login-crash');
});

test('an intent.md from outside the project is copied and other documents are left alone', async () => {
    await installExtension();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'bug-outside-'));
    const source = path.join(outside, 'intent.md');
    await writeFile(source, 'Crash', 'utf8');
    await put('README.md', `Original: ${source}`);
    try {
        const { slug, note } = await assess(workflow(), { sourcePath: source });
        assert.match(note, /was copied to/);
        assert.equal(await read(`.specify/bugs/${slug}/intent.md`), 'Crash');
        assert.equal(await readFile(source, 'utf8'), 'Crash');
        assert.equal(await read('README.md'), `Original: ${source}`);
    } finally {
        await rm(outside, { recursive: true, force: true });
    }
});

test('intent.md stays put when Assess fails or writes no assessment', async () => {
    await installExtension();
    await put('intent.md', 'Crash');
    const bugs = workflow();
    assert.equal((await assess(bugs, { sourcePath: 'intent.md' }, { outcome: 'failed', write: false })).note, '');
    assert.match((await assess(bugs, { sourcePath: 'intent.md' }, { write: false })).note, /left where it is/);
    assert.equal(await read('intent.md'), 'Crash');
});

test('each result unlocks and recommends the next step, and a new result retires later ones', async () => {
    await installExtension();
    const bugs = workflow();
    const recommended = async () => (await bugs.snapshot()).pendingChoice.options.find(option => option.recommended)?.stepId;
    await assert.rejects(bugs.run({ stepId: 'fix' }), { message: 'Needs assessment.md. Run Assess first.' });

    await assess(bugs, { sourceText: 'Crash', slug: 'crash' });
    assert.equal(await recommended(), 'fix');
    await assert.rejects(bugs.run({ stepId: 'test' }), { message: 'Needs fix.md. Run Fix first.' });
    for (const [stepId, file, outcome, next] of [['fix', 'fix.md', 'completed', 'test'], ['test', 'test.md', 'partial', 'fix']]) {
        const { runId } = await bugs.run({ stepId });
        await put(`.specify/bugs/crash/${file}`, '- **Status**: applied\n- **Result**: partial\n');
        await bugs.complete({ runId, summary: `${stepId} done.`, outcome });
        assert.equal(await recommended(), next);
    }
    let snapshot = await bugs.snapshot();
    assert.deepEqual(snapshot.outputs.map(output => output.stepId), ['assess', 'fix', 'test']);
    assert.equal(snapshot.bug.result, 'partial');

    await assess(bugs, { sourceText: 'Crash', slug: 'crash' });
    snapshot = await bugs.snapshot();
    assert.deepEqual(snapshot.outputs.map(output => output.stepId), ['assess']);
    assert.equal(stepOf(snapshot, 'fix').status, 'detected');
});

test('the user can switch the active bug, and an invalid report cannot be fixed', async () => {
    await installExtension();
    const bugs = workflow();
    await assess(bugs, { sourceText: 'Not a bug', slug: 'by-design' }, { outcome: 'invalid', verdict: 'invalid' });
    await assess(bugs, { sourceText: 'Crash', slug: 'crash' });
    assert.equal((await bugs.snapshot()).activeSlug, 'crash');

    await assert.rejects(bugs.selectBug({ slug: '../x' }), { code: 'unknown_bug' });
    await bugs.selectBug({ slug: 'by-design' });
    const snapshot = await bugs.snapshot();
    assert.equal(snapshot.activeSlug, 'by-design');
    assert.match(stepOf(snapshot, 'fix').blocked, /invalid/);
});
