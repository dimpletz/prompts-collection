import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { exists, readText } from '../../sdd-workflow/lib/project.mjs';

const MAX_SLUG = 60;
const SLUG_WORDS = 4;
const STOP_WORDS = new Set(('a an and are as at be but by can could do does for from had has have how i if in into is it '
    + 'its me my of on or our should so some that the their them then there these they this to too was we were what when '
    + 'where which while who why will with would you your bug issue problem intent report please').split(' '));

export const bugDirOf = slug => path.join('.specify', 'bugs', slug);

/** Normalises like the speckit-bug skills: lowercase words joined by hyphens. */
export function toSlug(text) {
    return String(text).normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, MAX_SLUG).replace(/-+$/, '');
}

function section(text, title) {
    const lines = text.split('\n');
    const start = lines.findIndex(line => new RegExp(`^#{1,6}\\s+${title}\\s*$`, 'i').test(line));
    if (start < 0) {
        return '';
    }
    const rest = lines.slice(start + 1);
    const end = rest.findIndex(line => /^#{1,6}\s/.test(line));
    return rest.slice(0, end < 0 ? undefined : end).join('\n');
}

function keywords(text) {
    const plain = text.replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/not specified by the requester\.?/gi, ' ');
    for (const line of plain.split('\n')) {
        const words = toSlug(line.replace(/^\s*#*\s*(intent\.md\s*$)?/i, '')).split('-')
            .filter(word => word && !STOP_WORDS.has(word));
        if (words.length) {
            return [...new Set(words)].slice(0, SLUG_WORDS);
        }
    }
    return [];
}

/** A short slug from the intent's problem statement, unused by any bug in `taken`. */
export function suggestSlug(content, taken = []) {
    const text = content.replace(/\r\n/g, '\n');
    const candidates = [section(text, 'What problem this solves'), section(text, 'What they said'), text];
    const words = candidates.map(keywords).find(found => found.length) ?? ['bug'];
    const base = toSlug(words.join('-'));
    const used = new Set(taken.map(name => name.toLowerCase()));
    let slug = base;
    for (let number = 2; used.has(slug); number++) {
        slug = `${base}-${number}`;
    }
    return slug;
}

/** The slug of the bug folder that holds `file`, or null. */
export function owningSlug(projectDir, file) {
    const parts = path.relative(projectDir, file).split(path.sep);
    return parts.length > 3 && parts[0] === '.specify' && parts[1] === 'bugs' ? parts[2] : null;
}

const reportField = (text, name) => text?.match(new RegExp(`\\*\\*${name}\\*\\*[ \\t]*:[ \\t]*(.+)`))?.[1].trim().slice(0, 60) ?? null;

async function modifiedAt(file) {
    try {
        return (await stat(file)).mtimeMs;
    } catch {
        return 0;
    }
}

async function readBug(projectDir, slug) {
    const folder = path.join(projectDir, bugDirOf(slug));
    const files = ['assessment.md', 'fix.md', 'test.md'].map(name => path.join(folder, name));
    const [assessment, fix, test] = await Promise.all(files.map(readText));
    const times = await Promise.all([folder, ...files].map(modifiedAt));
    return {
        slug,
        assessment: assessment !== null,
        fix: fix !== null,
        test: test !== null,
        verdict: reportField(assessment, 'Verdict'),
        severity: reportField(assessment, 'Severity'),
        fixStatus: reportField(fix, 'Status'),
        result: reportField(test, 'Result'),
        assessedAt: times[1],
        modifiedAt: Math.max(...times),
    };
}

/** Every bug folder, most recently touched first. */
export async function listBugs(projectDir) {
    let entries;
    try {
        entries = await readdir(path.join(projectDir, '.specify', 'bugs'), { withFileTypes: true });
    } catch {
        return [];
    }
    const slugs = entries.filter(entry => entry.isDirectory() && /^[a-z0-9][a-z0-9-]*$/i.test(entry.name));
    const bugs = await Promise.all(slugs.map(entry => readBug(projectDir, entry.name)));
    return bugs.sort((a, b) => b.modifiedAt - a.modifiedAt || a.slug.localeCompare(b.slug));
}

/** `installed`, `disabled`, `broken` (registered but its files are gone) or `missing`. */
export async function readBugExtension(projectDir) {
    const extensions = path.join(projectDir, '.specify', 'extensions');
    let entry = null;
    try {
        entry = JSON.parse(await readText(path.join(extensions, '.registry')))?.extensions?.bug ?? null;
    } catch {
        // No readable registry means nothing is installed.
    }
    if (!entry) {
        return 'missing';
    }
    if (!await exists(path.join(extensions, 'bug', 'extension.yml'))) {
        return 'broken';
    }
    return entry.enabled === false ? 'disabled' : 'installed';
}

/** The `specify` arguments that bring each state of the bug extension to `installed`. */
export const EXTENSION_COMMANDS = {
    missing: ['extension', 'add', 'bug'],
    broken: ['extension', 'add', 'bug', '--force'],
    disabled: ['extension', 'enable', 'bug'],
};
