import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_BYTES = 1024 * 1024;
// The intent documents themselves are the user's words and are never rewritten.
const INTENT_FILE = /^intent(-\d+)?\.md$/i;

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isInside = relative => relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);

/** Every way a file in `fileDir` might write one of the old `sources` paths. */
function spellings(sources, roots, fileDir) {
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
            if (isInside(fromRoot)) {
                add(fromRoot);
                add(`./${fromRoot}`);
                add(`/${fromRoot}`);
            }
        }
    }
    return forms;
}

function pattern(forms) {
    // A bare file name in prose is not a path, so it only counts as a Markdown link target.
    const paths = [...forms].filter(form => /[\\/]/.test(form)).sort((a, b) => b.length - a.length);
    const linkTarget = String.raw`(?<=\]\(<?)(?:\.[\\/])?intent\.md(?=[)>#\s])`;
    const written = paths.length
        ? String.raw`(?<![\w\\/.%-])(?:${paths.map(escapeRegExp).join('|')})(?![\w\\/-]|\.\w)|`
        : '';
    return new RegExp(written + linkTarget, process.platform === 'win32' ? 'gi' : 'g');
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

/** Points references in the spec folder at `target`, relative to the file that holds them. */
export async function rewriteReferences({ folder, target, sources, roots }) {
    const updated = [];
    const failed = [];
    for (const file of await listFiles(folder)) {
        const name = path.relative(folder, file).split(path.sep).join('/');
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
            const fileDir = path.dirname(file);
            const relative = path.relative(fileDir, target).split(path.sep).join('/');
            const next = text.replace(pattern(spellings(sources, roots, fileDir)), relative);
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
