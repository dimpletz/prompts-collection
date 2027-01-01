import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SKIP_DIRS, rewriteMovedReferences, rewriteReferences } from './references.mjs';

const SOURCE_NAME = 'intent.md';
const MAX_SOURCE_BYTES = 200 * 1024;

export function checkSpecifyCli() {
    return new Promise(resolve => {
        const env = { ...process.env, PYTHONUTF8: '1' };
        execFile('specify', ['--version'], { env, timeout: 15000, windowsHide: true }, (error, stdout) => {
            resolve(error ? { installed: false, version: null } : { installed: true, version: stdout.trim() });
        });
    });
}

/** Adds Spec Kit to a folder; `--force` is needed because the folder usually has files already. */
export function initSpecKit(projectDir) {
    return runSpecify(projectDir, ['init', '--here', '--force', '--integration', 'copilot', '--non-interactive']);
}

export function runSpecify(projectDir, args) {
    const env = { ...process.env, PYTHONUTF8: '1' };
    const options = { cwd: projectDir, env, timeout: 120000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 };
    return new Promise((resolve, reject) => {
        const child = execFile('specify', args, options, (error, stdout, stderr) => {
            if (!error) {
                resolve();
                return;
            }
            const detail = error.killed ? 'it timed out' : (stderr.trim() || stdout.trim() || error.message).slice(-600);
            reject(new Error(detail));
        });
        child.stdin.end();
    });
}

export async function readText(file) {
    try {
        return await readFile(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
            return null;
        }
        throw error;
    }
}

export async function exists(file) {
    try {
        await stat(file);
        return true;
    } catch {
        return false;
    }
}

export async function findProjectRoot(startDir) {
    const start = path.resolve(startDir);
    for (let dir = start; ; dir = path.dirname(dir)) {
        if (await exists(path.join(dir, '.specify'))) {
            return dir;
        }
        if (dir === path.dirname(dir)) {
            return start;
        }
    }
}

const normalise = text => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();

/** Downloads the latest text, never a cached copy. */
export async function fetchLatestText(url, download = fetch) {
    const latest = new URL(url);
    // GitHub's CDN keeps raw gists for five minutes; a unique query string bypasses it.
    latest.searchParams.set('t', Date.now());
    let response;
    try {
        response = await download(latest, { signal: AbortSignal.timeout(10000) });
    } catch (error) {
        throw new Error(error.cause?.message || error.message);
    }
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const text = normalise(await response.text());
    if (!text) {
        throw new Error('it is empty');
    }
    return text;
}

/** A constitution is ready once it is no longer the template that `specify init` copies. */
export async function readConstitution(projectDir) {
    const text = await readText(path.join(projectDir, '.specify', 'memory', 'constitution.md'));
    if (text === null || !normalise(text)) {
        return { exists: text !== null, ready: false };
    }
    const template = await readText(path.join(projectDir, '.specify', 'templates', 'constitution-template.md'));
    let templateHash = null;
    try {
        templateHash = JSON.parse(await readText(path.join(projectDir, '.specify', 'memory', '.constitution-template.json')))?.sha256;
    } catch {
        // Older projects have no readable hash record; the checks below still apply.
    }
    const body = text.replace(/<!--[\s\S]*?-->/g, '');
    const unfilled = createHash('sha256').update(text).digest('hex') === templateHash
        || (template !== null && normalise(template) === normalise(text))
        || (body.includes('[PROJECT_NAME]') && body.includes('[PRINCIPLE_1_NAME]'));
    return { exists: true, ready: !unfilled };
}

export async function readFeature(projectDir) {
    const feature = { dir: null, spec: false, plan: false, tasks: false, checklists: [], tasksDone: 0, tasksTotal: 0 };
    let configured = null;
    try {
        configured = JSON.parse(await readText(path.join(projectDir, '.specify', 'feature.json')))?.feature_directory;
    } catch {
        return feature;
    }
    if (typeof configured !== 'string' || !configured.trim()) {
        return feature;
    }
    const absolute = path.resolve(projectDir, configured);
    feature.dir = (path.relative(projectDir, absolute) || '.').split(path.sep).join('/');
    feature.spec = await exists(path.join(absolute, 'spec.md'));
    feature.plan = await exists(path.join(absolute, 'plan.md'));
    const tasks = await readText(path.join(absolute, 'tasks.md'));
    if (tasks !== null) {
        feature.tasks = true;
        feature.tasksDone = (tasks.match(/^\s*- \[[xX]\]/gm) ?? []).length;
        feature.tasksTotal = feature.tasksDone + (tasks.match(/^\s*- \[ \]/gm) ?? []).length;
    }
    try {
        feature.checklists = (await readdir(path.join(absolute, 'checklists'))).filter(name => name.endsWith('.md'));
    } catch {
        // No checklists yet.
    }
    return feature;
}

/** Reads an intent.md and explains why it cannot be used, if so. */
export async function readSource(projectDir, sourcePath) {
    if (typeof sourcePath !== 'string' || !sourcePath.trim()) {
        return { error: 'Select or enter an intent.md file, or write the intent.' };
    }
    const absolute = path.resolve(projectDir, sourcePath.trim().replace(/^"(.*)"$/, '$1'));
    if (path.basename(absolute).toLowerCase() !== SOURCE_NAME) {
        return { error: 'The file must be named intent.md.' };
    }
    let info;
    try {
        info = await stat(absolute);
    } catch (error) {
        const missing = error.code === 'ENOENT' || error.code === 'ENOTDIR';
        return { error: missing ? `File not found: ${absolute}` : `Cannot open ${absolute} (${error.code}).` };
    }
    if (!info.isFile() || info.size > MAX_SOURCE_BYTES) {
        return { error: 'The file must be a regular file of at most 200 KB.' };
    }
    const content = normalise(await readFile(absolute, 'utf8'));
    if (!content) {
        return { error: 'The file is empty.' };
    }
    return { path: absolute, content };
}

export async function findSources(projectDir, { maxDepth = 6, maxResults = 50, maxDirs = 3000 } = {}) {
    const found = [];
    const queue = [{ dir: projectDir, depth: 0 }];
    for (let index = 0; index < queue.length && index < maxDirs && found.length < maxResults; index++) {
        const { dir, depth } = queue[index];
        let entries;
        try {
            entries = await readdir(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (depth < maxDepth && !SKIP_DIRS.has(entry.name)) {
                    queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
                }
            } else if (entry.name.toLowerCase() === SOURCE_NAME) {
                const relative = path.relative(projectDir, path.join(dir, entry.name));
                if (!isFiled(relative)) {
                    found.push(relative.split(path.sep).join('/'));
                }
            }
        }
    }
    return found.slice(0, maxResults).sort();
}

/** True for an intent.md that already belongs to a spec or a bug. */
function isFiled(relative) {
    const folders = relative.toLowerCase().split(path.sep).slice(0, -1);
    return folders.includes('specs') || folders.join('/').startsWith('.specify/bugs/');
}

/**
 * Files the intent.md used by a step beside what the step produced. A project file is moved; a file from
 * outside the project, or one that already belongs to a spec or bug, is copied. An intent already there is
 * kept. References to the old location from within the folder are then updated and, with `everywhere`, a
 * move also updates the project's other documents; their names are then reported from the project root.
 */
export async function storeIntent(projectDir, sourcePath, featureDir, { everywhere = false } = {}) {
    if (path.basename(sourcePath).toLowerCase() !== 'intent.md') {
        return null;
    }
    // Real paths, so a junction or symlink to the project still counts as inside it.
    const root = await realpath(projectDir);
    const source = await realpath(sourcePath);
    const folder = await realpath(path.resolve(projectDir, featureDir));
    const target = path.join(folder, 'intent.md');
    let action = null;
    if (path.relative(source, target) !== '') {
        const relative = path.relative(root, source);
        const outside = relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
        action = !outside && !isFiled(relative) ? 'moved' : 'copied';

        const content = await readFile(source);
        if (await exists(target) && !content.equals(await readFile(target))) {
            let number = 1;
            while (await exists(path.join(folder, `intent-${number}.md`))) {
                number++;
            }
            await rename(target, path.join(folder, `intent-${number}.md`));
        }
        await writeFile(target, content);
        if (action === 'moved') {
            await rm(source);
        }
    }
    const posix = file => path.relative(root, file).split(path.sep).join('/');
    const rewrite = {
        folder,
        target,
        // Both spellings: the path the agent was given may go through a junction or symlink.
        sources: [...new Set([path.resolve(sourcePath), source])],
        roots: [...new Set([path.resolve(projectDir), root])],
    };
    const references = await rewriteReferences(rewrite);
    if (everywhere) {
        const others = action === 'moved'
            ? await rewriteMovedReferences({ ...rewrite, root, skip: folder })
            : { updated: [], failed: [] };
        const fromRoot = name => `${posix(folder)}/${name}`;
        references.updated = [...references.updated.map(fromRoot), ...others.updated];
        references.failed = [...references.failed.map(fromRoot), ...others.failed];
    }
    return { path: target, action, relative: posix(target), ...references };
}

export async function isInitialized(projectDir) {
    return exists(path.join(projectDir, '.specify'));
}
