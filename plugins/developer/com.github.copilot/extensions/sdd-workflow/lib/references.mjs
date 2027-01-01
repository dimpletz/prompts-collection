import { existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'bin', 'obj', 'target']);
const DOCUMENT = /\.(md|markdown|mdx|txt|rst|adoc)$/i;
const MAX_BYTES = 1024 * 1024;
// The intent documents themselves are the user's words and are never rewritten.
const INTENT_FILE = /^intent(-\d+)?\.md$/i;

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isInside = relative => relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);

/**
 * Every way a file in `fileDir` might write one of the old `sources` paths. `strict` leaves out a bare file
 * name taken from the project root, which elsewhere usually means that folder's own file.
 */
function spellings(sources, roots, fileDir, strict = false) {
    const forms = new Set();
    const add = value => {
        const posix = value.split(path.sep).join('/');
        for (const text of [posix, encodeURI(posix)]) {
            forms.add(text);
            forms.add(text.split('/').join('\\'));
        }
    };
    for (const source of sources) {
        add(source);
        forms.add(source.split(path.sep).join('\\\\'));
        const url = pathToFileURL(source).href;
        forms.add(url);
        forms.add(url.replace(/^(file:\/\/\/[a-z]):/i, '$1%3A'));
        const beside = path.relative(fileDir, source);
        if (!path.isAbsolute(beside)) {
            add(beside);
            add(`./${beside}`);
        }
        for (const root of roots) {
            const fromRoot = path.relative(root, source);
            if (isInside(fromRoot) && (!strict || fromRoot.includes(path.sep))) {
                add(fromRoot);
                add(`./${fromRoot}`);
                add(`/${fromRoot}`);
            }
        }
    }
    return forms;
}

function pattern(forms, bareLink = true) {
    // A bare file name in prose is not a path, so it only counts as a Markdown link target.
    const paths = [...forms].filter(form => /[\\/]/.test(form)).sort((a, b) => b.length - a.length);
    const alternatives = [];
    if (paths.length) {
        alternatives.push(String.raw`(?<![\w\\/.%-])(?:${paths.map(escapeRegExp).join('|')})(?![\w\\/-]|\.\w)`);
    }
    if (bareLink) {
        alternatives.push(String.raw`(?<=\]\(<?)(?:\.[\\/])?intent\.md(?=[)>#\s])`);
    }
    return new RegExp(alternatives.join('|'), process.platform === 'win32' ? 'gi' : 'g');
}

async function listFiles(folder) {
    const files = [];
    for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            files.push(...await listFiles(full));
        } else if (entry.isFile() && !INTENT_FILE.test(entry.name)) {
            files.push(full);
        }
    }
    return files;
}

/** Applies `change` to each file, reporting names relative to `base`. */
async function rewriteFiles(files, base, change) {
    const updated = [];
    const failed = [];
    for (const file of files) {
        const name = path.relative(base, file).split(path.sep).join('/');
        try {
            if ((await stat(file)).size > MAX_BYTES) {
                continue;
            }
            const bytes = await readFile(file);
            const text = bytes.toString('utf8');
            // Leaves binary files and other encodings untouched.
            if (bytes.includes(0) || !Buffer.from(text, 'utf8').equals(bytes)) {
                continue;
            }
            const next = change(text, path.dirname(file));
            if (next !== text) {
                await writeFile(file, next, 'utf8');
                updated.push(name);
            }
        } catch {
            failed.push(name);
        }
    }
    return { updated, failed };
}

const linkTo = (fileDir, target) => path.relative(fileDir, target).split(path.sep).join('/');

/** Points references in the folder that received the intent at `target`, relative to the file that holds them. */
export async function rewriteReferences({ folder, target, sources, roots }) {
    return rewriteFiles(await listFiles(folder), folder,
        (text, fileDir) => text.replace(pattern(spellings(sources, roots, fileDir)), linkTo(fileDir, target)));
}

async function listDocuments(dir, skip) {
    let entries;
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    const files = [];
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name) && path.relative(skip, full) !== '') {
                files.push(...await listDocuments(full, skip));
            }
        } else if (entry.isFile() && DOCUMENT.test(entry.name) && !INTENT_FILE.test(entry.name)) {
            files.push(full);
        }
    }
    return files;
}

/** True when `written`, read from `fileDir`, still leads to a file and so never meant the one that moved. */
function leadsElsewhere(written, fileDir) {
    if (written.startsWith('file:')) {
        return false;
    }
    let file = written.replace(/\\+/g, '/');
    try {
        file = decodeURI(file);
    } catch {
        // Not percent-encoded after all.
    }
    return existsSync(path.resolve(fileDir, file));
}

/** After a move, points every project document that used the old location at `target`. */
export async function rewriteMovedReferences({ root, skip, target, sources, roots }) {
    return rewriteFiles(await listDocuments(root, skip), root, (text, fileDir) => {
        const beside = sources.some(source => path.relative(path.dirname(source), fileDir) === '');
        return text.replace(pattern(spellings(sources, roots, fileDir, true), beside),
            written => (leadsElsewhere(written, fileDir) ? written : linkTo(fileDir, target)));
    });
}
