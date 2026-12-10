import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE_PATTERN = /^(.+)_(\d+)(@2x)?\.png$/;
const HEADER = '// This file is auto-generated. Do not edit it manually.\n';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptDir, '..');
const distTypesDir = join(scriptDir, '../../../dist/packages/visuals/types');

const quote = (value) => `'${String(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/**
 * @param {string[]} fileNames
 * @param {string} scheme
 * @returns {Record<string, Record<string, { x1: boolean; x2: boolean }>>}
 */
const parseScheme = (fileNames, scheme) => {
    if (fileNames.length === 0) {
        throw new Error(`@koobiq/visuals: ${scheme}/ has no visual files`);
    }

    /** @type {Record<string, Record<string, { x1: boolean; x2: boolean }>>} */
    const pictures = {};

    for (const fileName of fileNames) {
        const match = FILE_PATTERN.exec(fileName);

        if (!match || match[1] === undefined || match[2] === undefined) {
            throw new Error(`@koobiq/visuals: ${scheme}/${fileName} does not match {name}_{size}[@2x].png`);
        }

        const name = match[1];
        const size = match[2];
        const retina = Boolean(match[3]);
        const sizes = pictures[name] ?? {};

        pictures[name] = sizes;

        const slot = sizes[size] ?? { x1: false, x2: false };

        sizes[size] = slot;

        if (retina) {
            slot.x2 = true;
        } else {
            slot.x1 = true;
        }
    }

    for (const name of Object.keys(pictures)) {
        const sizes = pictures[name];

        if (!sizes) continue;

        for (const size of Object.keys(sizes)) {
            const slot = sizes[size];

            if (!slot?.x1) {
                throw new Error(`@koobiq/visuals: ${scheme}/${name}_${size}@2x.png has no 1x file`);
            }

            if (!slot.x2) {
                throw new Error(`@koobiq/visuals: ${scheme}/${name}_${size}.png has no @2x file`);
            }
        }
    }

    return pictures;
};

/**
 * @param {Record<string, Record<string, { x1: boolean; x2: boolean }>>} pictures
 * @returns {string[]}
 */
const pairList = (pictures) => {
    const pairs = [];

    for (const name of Object.keys(pictures)) {
        const sizes = pictures[name];

        if (!sizes) continue;

        for (const size of Object.keys(sizes)) {
            pairs.push(`${name}_${size}`);
        }
    }

    return pairs.sort();
};

/**
 * @param {string[]} left
 * @param {string[]} right
 */
const missing = (left, right) => left.filter((pair) => !right.includes(pair));

/**
 * @param {Record<string, Record<string, { x1: boolean; x2: boolean }>>} light
 * @param {Record<string, Record<string, { x1: boolean; x2: boolean }>>} dark
 */
const assertSamePairs = (light, dark) => {
    const lightPairs = pairList(light);
    const darkPairs = pairList(dark);
    const onlyLight = missing(lightPairs, darkPairs);
    const onlyDark = missing(darkPairs, lightPairs);

    if (onlyLight.length === 0 && onlyDark.length === 0) return;

    const parts = [];

    if (onlyLight.length > 0) parts.push(`only in light: ${onlyLight.join(', ')}`);
    if (onlyDark.length > 0) parts.push(`only in dark: ${onlyDark.join(', ')}`);

    throw new Error(`@koobiq/visuals: light and dark files differ (${parts.join('; ')})`);
};

/**
 * @param {Record<string, Record<string, { x1: boolean; x2: boolean }>>} pictures
 */
const toCatalog = (pictures) => {
    const stems = pairList(pictures);
    /** @type {number[]} */
    const sizes = [];
    /** @type {Record<string, number>} */
    const sizeByName = {};

    for (const stem of stems) {
        const size = Number(stem.slice(stem.lastIndexOf('_') + 1));

        sizeByName[stem] = size;

        if (!sizes.includes(size)) sizes.push(size);
    }

    sizes.sort((a, b) => a - b);

    return { stems, sizes, sizeByName };
};

/**
 * @param {string[]} lightFiles
 * @param {string[]} darkFiles
 */
export const catalogFromFileNames = (lightFiles, darkFiles) => {
    const light = parseScheme(lightFiles, 'light');
    const dark = parseScheme(darkFiles, 'dark');

    assertSamePairs(light, dark);

    return toCatalog(light);
};

/**
 * @param {{ stems: string[]; sizes: number[]; sizeByName: Record<string, number> }} catalog
 */
export const renderDeclarations = (catalog) => {
    const names = catalog.stems.map((name) => `    ${quote(name)}`).join(',\n');
    const sizeByNameEntries = catalog.stems
        .map((name) => `    readonly ${quote(name)}: ${catalog.sizeByName[name]};`)
        .join('\n');

    return `${HEADER}
export declare const kbqVisualNames: readonly [
${names}
];

export type KbqVisualName = (typeof kbqVisualNames)[number];

export declare const kbqVisualSizes: readonly [${catalog.sizes.join(', ')}];

export type KbqVisualSize = (typeof kbqVisualSizes)[number];

export declare const kbqVisualSizeByName: {
${sizeByNameEntries}
};

export declare const kbqIsVisualName: (name: string) => name is KbqVisualName;
`;
};

/**
 * @param {{ stems: string[]; sizes: number[]; sizeByName: Record<string, number> }} catalog
 */
export const renderRuntime = (catalog) => {
    const names = catalog.stems.map((name) => `    ${quote(name)}`).join(',\n');
    const sizeByNameEntries = catalog.stems
        .map((name) => `    ${quote(name)}: ${catalog.sizeByName[name]}`)
        .join(',\n');

    return `${HEADER}
export const kbqVisualNames = [
${names}
];

export const kbqVisualSizes = [${catalog.sizes.join(', ')}];

export const kbqVisualSizeByName = {
${sizeByNameEntries}
};

export const kbqIsVisualName = (name) => Object.hasOwn(kbqVisualSizeByName, name);
`;
};

const generate = async () => {
    const lightFiles = await readdir(join(projectRoot, 'light'));
    const darkFiles = await readdir(join(projectRoot, 'dark'));
    const catalog = catalogFromFileNames(lightFiles, darkFiles);

    await mkdir(distTypesDir, { recursive: true });
    await writeFile(join(distTypesDir, 'index.d.ts'), renderDeclarations(catalog), 'utf8');
    await writeFile(join(distTypesDir, 'index.mjs'), renderRuntime(catalog), 'utf8');

    console.log(`Generated visual types (${catalog.stems.length} names)`);
};

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
    generate().catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
