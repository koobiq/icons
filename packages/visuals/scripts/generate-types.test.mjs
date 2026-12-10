import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { catalogFromFileNames, renderDeclarations, renderRuntime } from './generate-types.mjs';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const files = (pairs, { retina = true, extra = [] } = {}) => {
    const names = [];

    for (const [name, size] of pairs) {
        names.push(`${name}_${size}.png`);

        if (retina) names.push(`${name}_${size}@2x.png`);
    }

    return [...names, ...extra];
};

describe('@koobiq/visuals/types', () => {
    it('builds one catalog from the shipped light and dark files', async () => {
        const lightFiles = await readdir(join(projectRoot, 'light'));
        const darkFiles = await readdir(join(projectRoot, 'dark'));
        const catalog = catalogFromFileNames(lightFiles, darkFiles);

        assert.equal(catalog.sizeByName['empty_192'], 192);
        assert.equal(catalog.sizeByName['empty_256'], 256);
        assert.ok(catalog.stems.includes('empty_192'));
        assert.deepEqual(catalog.sizes, [192, 256]);

        for (const fileName of lightFiles) {
            const match = /^(.+)_(\d+)(@2x)?\.png$/.exec(fileName);

            assert.ok(match, fileName);
            assert.ok(catalog.stems.includes(`${match[1]}_${match[2]}`));
        }
    });

    it('rejects a file that is not a visual', () => {
        const light = files([['empty', 192]], { extra: ['notes.txt'] });

        assert.throws(() => catalogFromFileNames(light, files([['empty', 192]])), /light\/notes\.txt does not match/);
    });

    it('rejects a size that has no retina file', () => {
        assert.throws(
            () => catalogFromFileNames(files([['empty', 192]], { retina: false }), files([['empty', 192]])),
            /light\/empty_192\.png has no @2x file/
        );
    });

    it('rejects a retina file that has no 1x file', () => {
        assert.throws(
            () => catalogFromFileNames(['empty_192@2x.png'], files([['empty', 192]])),
            /light\/empty_192@2x\.png has no 1x file/
        );
    });

    it('rejects a pair that exists in only one color scheme', () => {
        assert.throws(
            () => catalogFromFileNames(files([['empty', 192]]), files([['empty', 256]])),
            /only in light: empty_192; only in dark: empty_256/
        );
    });

    it('writes a runtime module that checks the name', async () => {
        const catalog = catalogFromFileNames(
            files([
                ['empty', 192],
                ['folder-plus', 256]
            ]),
            files([
                ['empty', 192],
                ['folder-plus', 256]
            ])
        );
        const dir = await mkdtemp(join(tmpdir(), 'visual-types-'));

        try {
            await writeFile(join(dir, 'index.mjs'), renderRuntime(catalog), 'utf8');

            const types = await import(pathToFileURL(join(dir, 'index.mjs')).href);

            assert.equal(types.kbqIsVisualName('empty_192'), true);
            assert.equal(types.kbqIsVisualName('empty_256'), false);
            assert.equal(types.kbqIsVisualName('missing'), false);
            assert.equal(types.kbqVisualSizeByName['folder-plus_256'], 256);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('declares the name and the size', () => {
        const catalog = catalogFromFileNames(
            files([
                ['empty', 192],
                ['empty', 256]
            ]),
            files([
                ['empty', 192],
                ['empty', 256]
            ])
        );
        const declarations = renderDeclarations(catalog);

        assert.match(declarations, /export type KbqVisualName/);
        assert.match(declarations, /export type KbqVisualSize/);
        assert.match(declarations, /export declare const kbqIsVisualName/);
        assert.match(declarations, /readonly 'empty_192': 192/);
        assert.match(declarations, /readonly 'empty_256': 256/);
    });
});
