import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Answers } from '../jobs/lib/answers.mjs';
import { SAME_VERSIONS, chooseRepositories, compareWithSource, findOrigins, registryIn } from '../jobs/lib/origins.mjs';
import { factsIn, filesInTar, withoutRepairs } from '../jobs/lib/recipes.mjs';
import { askNpm, findInRegistries } from '../jobs/lib/registries.mjs';
import { onGitHub, repositoryIn } from '../jobs/lib/repositories.mjs';
import { tagReader } from '../jobs/lib/tags.mjs';
import { Vulnerabilities } from '../jobs/lib/vulnerabilities.mjs';
import { entriesInZip } from '../jobs/lib/zip.mjs';
import { makeTar, makeZip } from './make-archives.mjs';

test('one repository has one name, whatever its address looks like', () => {
  for (const [address, name] of [
    ['https://github.com/BurntSushi/ripgrep/archive/14.1.0.tar.gz', 'burntsushi/ripgrep'], ['git+ssh://git@github.com/jqlang/jq.git', 'jqlang/jq'], ['https://codeload.github.com/a/b/tar.gz/v1', 'a/b'],
    ['https://ftp.gnu.org/gnu/wget/wget-1.24.tar.gz', 'savannah.gnu.org/wget'], ['https://gitlab.com/gnuwget/wget.git', 'savannah.gnu.org/wget'], ['https://git.savannah.gnu.org/cgit/wget.git/tree/NEWS', 'savannah.gnu.org/wget'],
    ['https://download.gnome.org/sources/libxml2/2.15/libxml2-2.15.4.tar.xz', 'gitlab.gnome.org/gnome/libxml2'], ['https://github.com/GNOME/libxml2', 'gitlab.gnome.org/gnome/libxml2'],
    ['https://mirrors.edge.kernel.org/pub/software/scm/git/git-2.56.1.tar.gz', 'git/git'], ['https://www.sqlite.org/2026/sqlite-autoconf-3550000.tar.gz', 'sqlite/sqlite'],
    ['https://poppler.freedesktop.org/poppler-26.01.0.tar.xz', 'gitlab.freedesktop.org/poppler/poppler'], ['https://gitlab.com/libtiff/libtiff/-/archive/v4.7.1/libtiff-v4.7.1.tar.gz', 'gitlab.com/libtiff/libtiff'],
    ['https://example.com', undefined], ['', undefined], [undefined, undefined],
  ]) assert.equal(repositoryIn(address), name, address);
  // A file with data that goes with a project is not the project.
  assert.notEqual(repositoryIn('https://poppler.freedesktop.org/poppler-data-0.4.12.tar.gz'), 'gitlab.freedesktop.org/poppler/poppler');
  assert.deepEqual(['Hashicorp/Terraform', 'kubernetes/kubernetes/kubectl', 'WayneD/rsync'].map(onGitHub), ['hashicorp/terraform', 'kubernetes/kubernetes', 'git.samba.org/rsync']);
});

test('some addresses have the name in a registry in them', () => {
  for (const [address, found] of [
    ['https://pypi.io/packages/source/r/ruamel.yaml/ruamel.yaml-0.18.tar.gz', ['PyPI', 'ruamel-yaml']], ['https://pypi.org/packages/source/H/HTTPie/httpie-3.2.4.tar.gz', ['PyPI', 'httpie']],
    ['https://files.pythonhosted.org/packages/ab/cd/0123456789abcdef/zope_interface-7.2.tar.gz', ['PyPI', 'zope-interface']], ['https://registry.npmjs.org/@angular/cli/-/cli-19.0.0.tgz', ['npm', '@angular/cli']],
    ['https://registry.npmjs.org/pnpm/-/pnpm-10.0.0.tgz', ['npm', 'pnpm']], ['https://crates.io/api/v1/crates/cargo-deny/0.18.0/download', ['crates.io', 'cargo-deny']],
    ['https://static.crates.io/crates/xh/xh-0.25.0.crate', ['crates.io', 'xh']], ['https://rubygems.org/downloads/rack-attack-6.7.0.gem', ['RubyGems', 'rack-attack']], ['https://github.com/a/b', undefined],
  ]) assert.deepEqual(registryIn(address), found, address);
});

const PATCH = 'From 0123 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Fix a buffer overflow\n\nThis addresses CVE-2026-85091 and ghsa-PX3W-7g75-hg7w.\n---\n gzwrite.c | 5 ++++-\n\ndiff --git a/x b/x\n+// see CVE-2020-1111\n';
const factsOf = (recipe, patches) => factsIn(filesInTar(makeTar({ 'info/index.json': '{}', ...recipe, ...patches })));

test('repairs that conda-forge put into a build are found in its recipe', () => {
  const old = factsOf({ 'info/recipe/meta.yaml': 'source:\n  url: x\n  patches:\n    - patches/overflow.patch\n    - cve-2026-7598.patch\n' }, { 'info/recipe/parent/patches/overflow.patch': PATCH, 'info/recipe/parent/CVE-2026-9999.patch': 'Only used on Windows.' });
  assert.deepEqual(old, { from: ['x'], repairs: ['CVE-2026-7598', 'CVE-2026-85091', 'GHSA-px3w-7g75-hg7w'] });
  const several = factsOf({ 'info/recipe/rendered_recipe.yaml': 'recipe:\n  source:\n  - url: x\n  - url: y\n    patches: [0001-CVE-2026-1234-and-CVE-2026-12345.patch]\n' });
  assert.deepEqual(several, { from: ['x'], repairs: ['CVE-2026-1234', 'CVE-2026-12345'] });
  for (const recipe of ['', 'source:\n', 'a: b\n', '- 1\n', 'requirements:\n', 'requirements: { build: }\n']) assert.deepEqual(factsOf({ 'info/recipe/meta.yaml': recipe }), {}, recipe);
  assert.deepEqual(factsOf({}), {});
});

test('a recipe tells what a program is written in, and where it comes from', () => {
  const plain = 'source:\n  - url: [https://a.example/x-1.tar.gz, https://b.example/x-1.tar.gz]\n  - url: https://c.example/other.zip\n';
  const needs = (build, host = '') => `${plain}requirements:\n  build: [${build}]\n  host: [${host}]\n`;
  const from = ['https://a.example/x-1.tar.gz', 'https://b.example/x-1.tar.gz'];
  for (const [build, host, languages] of [
    ['go_linux-64 1.25.*, gcc_linux-64', '', ['Go']], ['go-nocgo 1.25', '', ['Go']], ['rust_linux-64', 'python 3.12.*', ['Rust', 'Python']], ['nodejs 22.*', '', ['Node']], ['pnpm', '', ['Node']], ['google-cloud-sdk, rustfmt', 'python_abi', undefined],
  ]) assert.deepEqual(factsOf({ 'info/recipe/meta.yaml': needs(build, host) }), { from, ...(languages && { in: languages }) }, build);
  const rendered = 'recipe:\n  source:\n    git: https://github.com/a/b\n  requirements:\n    build:\n    - go-cgo_osx-64\n    - rust_osx-64 1.90.*\n\n  about: { summary: "b: c" }\nfinalized_dependencies: { build: { specs: [nodejs] } }\nrest: [ this is not even right\n';
  assert.deepEqual(factsOf({ 'info/recipe/rendered_recipe.yaml': rendered }), { from: ['https://github.com/a/b'], in: ['Go', 'Rust'] });
});

test('a repaired build is not called bad', () => {
  const problems = ['CVE-1111-1111', 'CVE-2222-2222'];
  assert.deepEqual([withoutRepairs(problems, ['CVE-1111-1111']), withoutRepairs(problems, undefined), withoutRepairs(undefined, ['CVE-1111-1111']), withoutRepairs([], ['CVE-1111-1111'])], [['CVE-2222-2222'], problems, undefined, []]);
});

test('the end of a package is enough to read how it was made', () => {
  const zip = makeZip(['x'.repeat(9000), 'the recipe'], ['pkg-a-1-0.tar.zst', 'info-a-1-0.tar.zst']);
  const [program, info] = entriesInZip(zip.subarray(8500), 8500);
  assert.deepEqual([program.name, program.offset, info.name, info.read().toString()], ['pkg-a-1-0.tar.zst', 0, 'info-a-1-0.tar.zst', 'the recipe']);
  assert.throws(() => [...entriesInZip(zip.subarray(-60), zip.length - 60)], /damaged/);
});

test('every question is asked once, and what got no answer is asked again next time', async () => {
  const asked = [];
  const answers = new Answers(async (question) => {
    asked.push(question);
    if (question === 'broken') throw new Error('gone');
    return question.length;
  }, { known: 5, unused: 6 }, { second: 0 });
  assert.equal(await answers.look([['known', 'known'], ['new', 'new one'], ['broken', 'broken']]), 2);
  assert.deepEqual([asked.sort(), answers.open, answers.trouble], [[...Array(4).fill('broken'), 'new one'], 1, 'gone']);
  assert.deepEqual([answers.of('known'), answers.of('new'), answers.of('broken')], [5, 7, undefined]);
  assert.deepEqual(answers.toKeep(true), { known: 5, new: 7 });
  assert.deepEqual(answers.toKeep(false), { known: 5, new: 7, unused: 6 });
});

test('nobody goes on asking when nobody answers, but a short break is waited out', async () => {
  const many = Array.from({ length: 5000 }, (_, i) => [`${i}`, i]);
  let asked = 0;
  const never = new Answers(async () => {
    asked++;
    throw new Error('out of reach');
  }, {}, { second: 0 });
  await never.look(many);
  assert.equal(never.open, 5000);
  assert.ok(asked < 300, `${asked} questions`);

  let busy;
  const now = new Answers(async (question) => {
    if (question === 1000 && busy === undefined) {
      busy = true;
      setTimeout(() => { busy = false; }, 30);
    }
    if (busy) throw new Error('too many questions');
    return question;
  }, {}, { second: 5 });
  await now.look(many);
  assert.deepEqual([now.open, now.trouble, now.of('4999')], [0, undefined, 4999]);
});

test('a name counts only when a registry has it in this very version', async () => {
  const there = new Set(['crates.io ripgrep 15.1.0', 'PyPI ripgrep 13.0.0']);
  const registries = Object.fromEntries(['PyPI', 'crates.io'].map((registry) => [registry, async (name, version) => there.has(`${registry} ${name} ${version}`) && name]));
  const candidates = [['PyPI', 'ripgrep'], ['crates.io', 'ripgrep']];
  assert.deepEqual(await Promise.all(['15.1.0', '13.0.0', '14.0.0'].map((version) => findInRegistries({ version, candidates }, registries))), [['crates.io', 'ripgrep'], ['PyPI', 'ripgrep'], []]);
});

test('every registry is asked in its own way', async (t) => {
  const files = {
    'https://index.crates.io/ra/tt/rattler_index': '{"vers":"0.34.12"}\n{"vers":"0.34.13"}\n', 'https://index.crates.io/ra/tt/rattler': '{"vers":"0.34.12"}\n', 'https://index.crates.io/3/b/bat': '{"vers":"0.26.0"}',
    'https://proxy.golang.org/github.com/cli/cli/v2/@v/v2.90.0.mod': 'module github.com/cli/cli/v2\n\ngo 1.25.5\n', 'https://proxy.golang.org/github.com/!burnt!sushi/toml/@v/v1.6.0.mod': 'module github.com/BurntSushi/toml\ngo 1.18\n',
    // What Go makes up itself when a project does not say what it is called.
    'https://proxy.golang.org/github.com/docker/cli/@v/v0.9.0.mod': 'module github.com/docker/cli\n',
    'https://pypi.org/pypi/httpie/3.2.4/json': '', 'https://registry.npmjs.org/%40biomejs%2Fbiome/2.3.4': '',
  };
  t.mock.method(globalThis, 'fetch', async (address) => {
    if (address.includes('blocked')) return new Response('', { status: 403 });
    return address in files ? new Response(files[address]) : new Response('', { status: 404 });
  });
  const find = async (registry, name, version) => (await findInRegistries({ version, candidates: [[registry, name]] })).join(' ');
  for (const [registry, name, version, expected] of [
    ['crates.io', 'rattler-index', '0.34.12', 'rattler_index'], ['crates.io', 'rattler_index', '0.34.13', 'rattler_index'], ['crates.io', 'rattler-index', '0.34'], ['crates.io', 'bat', '0.26.0', 'bat'],
    ['Go', 'github.com/cli/cli', '2.90.0', 'github.com/cli/cli/v2'], ['Go', 'github.com/BurntSushi/toml', '1.6.0', 'github.com/BurntSushi/toml'], ['Go', 'github.com/docker/cli', '0.9.0'],
    ['PyPI', 'httpie', '3.2.4', 'httpie'], ['PyPI', 'httpie', '3.2.5'], ['npm', '@biomejs/biome', '2.3.4', '@biomejs/biome'],
  ]) assert.equal(await find(registry, name, version), expected ? `${registry} ${expected}` : '', `${registry} ${name} ${version}`);
  // "Not for you" is not "not there", and must not be remembered as if it were.
  await assert.rejects(find('PyPI', 'blocked', '1'), /pypi\.org answered with 403/);
});

test('npm is asked about one version of each package at a time', async () => {
  const asked = [];
  const answers = await askNpm(new Map([['lodash', new Set(['4.17.20', '4.17.21'])], ['moment', new Set(['2.30.1'])]]), async (body) => {
    asked.push(body);
    return body.includes('4.17.20') ? { lodash: [{ url: 'https://github.com/advisories/GHSA-35jh-r3h4-6jhm' }, { url: 'https://example.com' }] } : {};
  });
  assert.deepEqual(asked, ['{"lodash":["4.17.20"],"moment":["2.30.1"]}', '{"lodash":["4.17.21"]}']);
  assert.deepEqual([...answers], [['lodash 4.17.20', ['GHSA-35jh-r3h4-6jhm']], ['moment 2.30.1', []], ['lodash 4.17.21', []]]);
});

const GITHUB = 'https://github.com';

test('the address of its source proves whose versions a package has', () => {
  // The name in front of the version and how many numbers conda-forge puts before it, or "other" for another version.
  for (const [version, address, repository, expected, packages = []] of [
    ['3.8a_', `${GITHUB}/tmux/tmux/releases/download/3.8a/tmux-3.8a.tar.gz`, 'tmux/tmux', '0'], ['1.1.1w', 'https://www.openssl.org/source/openssl-1.1.1w.tar.gz', 'openssl/openssl', '0'],
    ['7.37.1', `${GITHUB}/protocolbuffers/protobuf/archive/refs/tags/v37.1.tar.gz`, 'protocolbuffers/protobuf', '1'], ['0.0.8617', `${GITHUB}/ggml-org/llama.cpp/archive/refs/tags/b8617.tar.gz`, 'ggml-org/llama.cpp', '2'],
    ['2025.10.15.17.29.55', `${GITHUB}/minio/minio/archive/refs/tags/RELEASE.2025-10-15T17-29-55Z.tar.gz`, 'minio/minio', '0'], ['6.0', 'https://deb.debian.org/debian/pool/main/u/unzip/unzip_6.0.orig.tar.gz', 'madler/unzip', '0'],
    ['2.46.1', 'https://ftp.gnu.org/gnu/binutils/binutils-2.46.1.tar.bz2', 'sourceware.org/binutils-gdb', 'binutils 0', ['binutils', 'gdb']], ['2.9.0', `${GITHUB}/tauri-apps/tauri/archive/refs/tags/tauri-cli-v2.9.0.tar.gz`, 'tauri-apps/tauri', 'tauri-cli 0', ['tauri-cli']],
    ['1.37.0', 'https://pypi.org/packages/source/l/large-image/large_image-1.37.0.tar.gz', 'girder/large_image', '0', ['large-image']], ['19.0', 'https://ftp.postgresql.org/pub/source/v19.0/postgresql-19.0.tar.bz2', 'postgres/postgres', '0', ['libpq']],
    ['0.2.1', `${GITHUB}/langflow-ai/langflow/archive/v1.14.1.tar.gz`, 'langflow-ai/langflow', 'other', ['lfx-arxiv']], ['4.5', 'https://ftp.gnu.org/gnu/gcc/gcc-13.4.0/gcc-13.4.0.tar.gz', 'gcc-mirror/gcc', 'other'],
    ['1.2.3', `${GITHUB}/a/b/archive/9a32b863074ed4140141e0d3613905c6f1fe61c5.tar.gz`, 'a/b', '-'], ['1.0', `${GITHUB}/a/b.git`, 'a/b', '-'], ['1.2', 'https://example.com/files/other-1.2.tar.gz', 'a/b', '-'],
  ]) {
    const found = compareWithSource(version, repository, [address], tagReader(repository, packages));
    assert.equal(found ? [found.product, found.skip].filter((one) => one !== undefined).join(' ') : found === false ? 'other' : '-', expected, address);
  }
});

test('packages are traced back to a registry and to repositories', async () => {
  const read = [];
  const asked = [];
  const made = {
    'black': { from: ['https://pypi.org/packages/source/b/black/black-26.1.0.tar.gz'], in: ['Python'] }, 'ripgrep': { from: [`${GITHUB}/BurntSushi/ripgrep/archive/15.1.0.tar.gz`], in: ['Rust'] },
    'rattler': { from: [`${GITHUB}/conda/rattler/archive/rattler-bin-v0.8.0.tar.gz`], in: ['Rust'] }, 'rattler-index': { from: [`${GITHUB}/conda/rattler/archive/rattler_index-v0.34.12.tar.gz`], in: ['Rust'] },
    'gh': { from: [`${GITHUB}/cli/cli/archive/v2.90.0.tar.gz`], in: ['Go'] }, 'pytorch': { from: [`${GITHUB}/pytorch/pytorch/releases/download/v2.10.0/pytorch-v2.10.0.tar.gz`], in: ['Python'] }, 'jq': { from: [`${GITHUB}/jqlang/jq/archive/jq-1.8.1.tar.gz`] },
  };
  const there = { 'crates.io rattler-bin 0.8.0': ['crates.io', 'rattler-bin'], 'crates.io rattler 0.8.0': ['crates.io', 'rattler'], 'crates.io rattler 0.34.12': ['crates.io', 'rattler'], 'PyPI black 26.1.0': ['PyPI', 'black'], 'crates.io ripgrep 15.1.0': ['crates.io', 'ripgrep'], 'Go github.com/cli/cli 2.90.0': ['Go', 'github.com/cli/cli/v2'], 'PyPI torch 2.10.0': ['PyPI', 'torch'] };
  const trace = (remembered) => findOrigins(new Map(Object.entries({
    'httpie': ['3.2.4', true], 'black': ['26.1.0', true], 'ripgrep': ['15.1.0'], 'rattler': ['0.8.0'], 'rattler-index': ['0.34.12'], 'gh': ['2.90.0'], 'pytorch': ['1!2.10.0', true], 'jq': ['1.8.1'], 'airflow': ['3.4.1', true], 'r-dplyr': ['1.1.4'], 'never-seen': [undefined],
  }).map(([name, [version, needsPython]]) => [name, { version, file: name, needsPython }])), {
    'httpie': { source_url: 'https://pypi.org/packages/source/h/httpie/httpie-3.2.4.tar.gz', dev_url: `${GITHUB}/httpie/cli` }, 'black': { source_url: 'https://pypi.org/packages/source/b/black/black-22.1.0.tar.gz', home: `${GITHUB}/conda-forge/black-feedstock` },
    'airflow': { source_url: ['https://pypi.org/packages/source/a/apache-airflow/apache_airflow-3.4.1.tar.gz'], dev_url: `${GITHUB}/apache/airflow/` }, 'r-dplyr': { dev_url: `${GITHUB}/tidyverse/dplyr` },
  }, new Answers(async (file) => {
    read.push(file);
    return made[file] ?? {};
  }, remembered), new Answers(async ({ version, candidates }) => {
    asked.push([...candidates.map((one) => one.join(' ')), version].join(' '));
    return candidates.map((one) => there[`${one.join(' ')} ${version}`]).find(Boolean) ?? [];
  }));

  const origins = await trace();
  assert.deepEqual(Object.fromEntries([...origins].map(([name, { registry, name: its, repositories }]) => [name, [registry, its, ...repositories].join(' ').trim()])), {
    'httpie': 'PyPI httpie httpie/cli', 'black': 'PyPI black', 'ripgrep': 'crates.io ripgrep burntsushi/ripgrep', 'gh': 'Go github.com/cli/cli/v2 cli/cli', 'pytorch': 'PyPI torch pytorch/pytorch', 'jq': 'jqlang/jq',
    // The tag says which one of the many programs in a repository it is. Another one had the same version once.
    'rattler': 'crates.io rattler-bin conda/rattler', 'rattler-index': 'conda/rattler',
    // Its own name is asked for first, and then the one in the address counts.
    'airflow': 'PyPI apache-airflow apache/airflow', 'r-dplyr': 'tidyverse/dplyr', 'never-seen': '',
  });
  // The channel says enough about httpie and airflow. What it says about black is about an older version.
  assert.deepEqual(read.sort(), ['black', 'gh', 'jq', 'never-seen', 'pytorch', 'rattler', 'rattler-index', 'ripgrep']);
  assert.deepEqual(asked.sort(), ['Go github.com/cli/cli 2.90.0', 'PyPI airflow 3.4.1', 'PyPI torch PyPI pytorch 2.10.0', 'crates.io rattler-bin crates.io rattler 0.8.0', 'crates.io rattler_index crates.io rattler-index 0.34.12', 'crates.io ripgrep 15.1.0']);
  // What an earlier run came to know must not change what this one says.
  assert.deepEqual(await trace({ httpie: { from: [`${GITHUB}/some/where/archive/v1.tar.gz`], in: ['Go'] } }), origins);
});

test('a repository that is written down has the name that is used for it here', () => {
  for (const repository of SAME_VERSIONS.values()) assert.equal(repositoryIn(`https://${repository.split('/').length > 2 ? '' : 'github.com/'}${repository}`), repository);
});

test('each package only gets the reports about its own part of a repository', () => {
  const repositories = ['protocolbuffers/protobuf', 'a/suite', 'gradio-app/gradio', 'postgres/postgres', 'kubernetes/kubernetes', 'golang/go'];
  const data = new Vulnerabilities();
  const report = (repository, i) => JSON.stringify({ id: `CVE-2026-${i}`, affected: [{ ranges: [{ type: 'GIT', repo: `${GITHUB}/${repository}`, events: [] }], versions: ['v1.0'] }] });
  const from = (repository, version, address = `${GITHUB}/${repository}/archive/v${version}.tar.gz`) => ({ repositories: [repository], from: [address], said: [], version });
  const python = (repository, name, version) => ({ ...from(repository, version, `https://pypi.org/packages/source/x/${name}/${name.replaceAll('-', '_')}-${version}.tar.gz`), registry: 'PyPI', name });
  const origins = new Map(Object.entries({
    'libprotobuf': from('protocolbuffers/protobuf', '6.33.5', `${GITHUB}/protocolbuffers/protobuf/archive/v33.5.tar.gz`),
    'suite': from('a/suite', '2.0'), 'suite-viewer': from('a/suite', '5.1', `${GITHUB}/a/suite/archive/suite-viewer-5.1.tar.gz`), 'suite-helper': { ...from('a/suite', '0.3'), from: [] },
    'gradio': python('gradio-app/gradio', 'gradio', '6.1.0'), 'gradio-client': python('gradio-app/gradio', 'gradio-client', '2.0.1'), 'gradio-themes': { ...from('gradio-app/gradio', '6.1.0'), registry: 'PyPI', name: 'gradio-themes' },
    'postgresql': from('postgres/postgres', '19.0'), 'libpq': from('postgres/postgres', '19.0'), 'pg-extra': from('postgres/postgres', '1.4', 'https://example.com/pg-extra-1.4.tar.gz'),
    'kubernetes-client': from('kubernetes/kubernetes', '1.35.0', 'https://example.com/client.tar.gz'), 'go': from('golang/go', '1.25.5', 'https://go.dev/dl/go1.25.5.src.tar.gz'),
    'jq': from('jqlang/jq', '1.8.1'), 'nowhere': { ...from('example.com/x', '1'), repositories: [] },
  }));
  data.addRepositories(makeZip(repositories.map(report)), new Map(repositories.map((repository) => [repository, new Set([...origins].filter(([, origin]) => origin.repositories.includes(repository)).map(([name]) => name))])));
  const versions = new Map([...origins].map(([name, { version }]) => [name, new Set([version])]));
  chooseRepositories(origins, data, (name) => versions.get(name), new Map([['kubernetes-client', 'kubernetes/kubernetes']]));

  const inWords = ({ registry, name, project, repository, part }) => [registry && `${registry} ${name}`, repository ?? `not ${project}`, part && [part.isSure ? 'sure' : 'by name', part.product, part.skip && `skip ${part.skip}`, part.others && `not ${[...part.others].join('+')}`].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  assert.deepEqual(Object.fromEntries([...origins].map(([name, origin]) => [name, inWords(origin)])), {
    'libprotobuf': 'protocolbuffers/protobuf, sure skip 1',
    'suite': 'a/suite, sure not suite-viewer+suite-helper', 'suite-viewer': 'a/suite, sure suite-viewer not suite+suite-helper', 'suite-helper': 'a/suite',
    // The list of PyPI is the better one for something that has versions of its own.
    'gradio': 'PyPI gradio, gradio-app/gradio, sure not gradio-client', 'gradio-client': 'PyPI gradio-client, gradio-app/gradio', 'gradio-themes': 'PyPI gradio-themes, gradio-app/gradio',
    'postgresql': 'postgres/postgres, sure not pg-extra', 'libpq': 'postgres/postgres, sure not pg-extra', 'pg-extra': 'postgres/postgres, sure pg-extra not postgresql+libpq',
    'kubernetes-client': 'kubernetes/kubernetes, sure', 'go': 'Go stdlib, golang/go, sure', 'jq': 'not jqlang/jq', 'nowhere': 'not undefined',
  });
});
