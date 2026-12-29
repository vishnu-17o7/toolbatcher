import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isAbout, namedInTitle, tagReader } from '../jobs/lib/tags.mjs';
import { Vulnerabilities, plainVersion } from '../jobs/lib/vulnerabilities.mjs';
import { makeZip } from './make-archives.mjs';

test('tags are read as versions, each by the habits of its project', () => {
  // "tag=version", with the name of the package behind it when it is only about that one. "-" is no version at all.
  for (const [repository, packages, tags] of [
    ['git/git', [], 'v2.45.1=2.45.1 v2.53.0.windows.3=2.53.0 4.5.0-na=4.5.0'], ['jqlang/jq', [], 'jq-1.7.1=1.7.1 1.6=1.6 nightly=-'], ['curl/curl', ['libcurl'], 'curl-8_5_0=8.5.0 tiny-curl-8_4_0=-'],
    ['freetype/freetype', [], 'VER-2-13-0=2.13.0'], ['openldap/openldap', [], 'OPENLDAP_REL_ENG_2_6_9=2.6.9'], ['krb5/krb5', [], 'krb5-1.22-final=1.22 samba-4.0.0=-'], ['libexpat/libexpat', [], 'R_2_5_0=2.5.0'],
    ['openssl/openssl', [], 'openssl-3.0.8=3.0.8 OpenSSL_1_1_1k=1.1.1k'], ['libfuse/libfuse', [], 'fuse_2_9_4=2.9.4'], ['mm2/little-cms', ['lcms2'], 'lcms2.12=2.12:lcms2 lcms2-2.0=2.0:lcms2'], ['golang/go', [], 'go1.21.3=1.21.3'],
    ['ffmpeg/ffmpeg', [], 'n6.1.1=6.1.1'], ['openjdk/jdk', [], 'jdk-21.0.2+13=21.0.2 jdk-21-ga=21'], ['llvm/llvm-project', ['clang'], 'llvmorg-19.1.0=19.1.0'], ['python/cpython', ['python'], 'v3.13.1=3.13.1'],
    ['a/b', [], '9a32b863074ed4140141e0d3613905c6f1fe61c5=- 20210101=20210101 abcdef1=-'], ['netty/netty', [], 'netty-4.1.100.Final=4.1.100'], ['hashicorp/vault', [], 'sdk/v0.1.2=- v1.15.0=1.15.0 api/auth/gcp/v0.1=-'],
    ['minio/minio', [], 'RELEASE.2025-10-15T17-29-55Z=2025-10-15.17-29-55'], ['perl/perl5', ['perl'], 'v5.42.0=5.42.0 perl-5.8.0=5.8.0'], ['msgpack/msgpack-c', ['msgpack-cxx', 'msgpack-c'], 'cpp-9.0.0=9.0.0:msgpack-cxx c-7.0.1=7.0.1'],
    ['sourceware.org/binutils-gdb', ['binutils', 'gdb'], 'binutils-2_47=2.47:binutils gdb-17.1-release=17.1:gdb'], ['bitwarden/clients', ['bitwarden-cli'], 'cli-v2026.11.2=2026.11.2:bitwarden-cli web-v2026.11.1=-'],
    ['tauri-apps/tauri', ['tauri-cli'], 'tauri-v2.1.0=2.1.0 tauri-cli-v2.0.1=2.0.1:tauri-cli tauri-bundler-v2.0=-'], ['girder/large_image', ['large-image', 'large-image-source-gdal'], 'large_image-1.37.0=1.37.0 large_image_source_gdal-1.2=1.2:large-image-source-gdal'],
  ]) {
    const read = tagReader(repository, packages);
    for (const [, tag, expected] of tags.matchAll(/(\S+)=(\S+)/g)) {
      const { version, product } = read(tag) ?? {};
      assert.equal([version ?? '-', product].filter(Boolean).join(':'), expected, `${tag} of ${repository}`);
    }
  }
});

test('a product is the project in a repository, a part of it, or something else', () => {
  for (const [product, repository, expected, repositories] of [
    ['curl', 'curl/curl', true], ['kerberos-5', 'krb5/krb5', true], ['nginx-open-source', 'nginx/nginx', true], ['apache-airflow', 'apache/airflow', true], ['aws-command-line-interface', 'aws/aws-cli', true],
    ['protobuf-java', 'protocolbuffers/protobuf', false], ['apache-airflow-providers-git', 'apache/airflow', false], ['selenium-grid', 'seleniumhq/selenium', false],
    ['jupyter-notebook', 'jupyterlab/jupyterlab', false, ['jupyterlab/jupyterlab', 'jupyter/notebook']], ['jupyterlab', 'jupyterlab/jupyterlab', true, ['jupyterlab/jupyterlab', 'jupyter/notebook']],
  ]) assert.equal(isAbout(product, repository, repositories), expected, `${product} at ${repository}`);
});

test('a title can say that it is about another package of the same project', () => {
  const airflow = ['airflow', 'apache-airflow-providers-fab', 'apache-airflow-providers-common-sql'];
  const arrow = ['arrow-cpp', 'pyarrow', 'pyarrow-tests', 'libarrow-flight'];
  for (const [title, repository, packages, expected] of [
    ['Apache Airflow FAB provider: a login too many', 'apache/airflow', airflow, 'apache-airflow-providers-fab'], ['Apache Airflow: Users with too many rights', 'apache/airflow', airflow, ''],
    ['Apache Arrow C++, PyArrow: a bad file', 'apache/arrow', arrow, ''], ['Apache Arrow Flight: a bad stream', 'apache/arrow', arrow, 'libarrow-flight'],
    ['tarfile: endless loop', 'python/cpython', ['python', 'cpython'], ''], ['Gitea Stored XSS: a bad name', 'go-gitea/gitea', ['gitea'], ''], ['no name in it', 'a/b', ['b'], ''], [undefined, 'a/b', ['b'], ''],
  ]) assert.equal(namedInTitle(title, repository, packages).join(' '), expected, title);
});

const until = (fixed, introduced = '0') => [{ introduced }, { fixed }];
const upTo = (last, introduced = '0') => [{ introduced }, { last_affected: last }];
const zipOf = (entries) => makeZip(entries.map((entry) => JSON.stringify(entry)));
/** A report from the list of a registry. */
const listed = (id, ecosystem, name, events, { more, ...affected } = {}) => ({ id, ...more, affected: [{ package: { ecosystem, name }, ranges: events ? [{ type: 'SEMVER', events }] : [], ...affected }] });
/** A report about repositories, with "words" such as [["vendor:product", events]] and maybe the tags that are bad. */
const reported = (id, repositories, words, versions = [], more = {}) => ({
  id, ...more,
  affected: [{ versions, ranges: [repositories].flat().map((repository) => ({
    type: 'GIT', repo: `https://github.com/${repository}`, events: [],
    database_specific: { extracted_events: words.map(([product, range, source = product ? 'CPE_RANGE' : 'AFFECTED_FIELD']) => ({ range, source, ...(product && { cpe: `cpe:2.3:a:${product}:*:*:*:*:*:*:*:*` }) })) },
  })) }],
});
const found = (data, origin, versions) => versions.split(' ').map((version) => `${version}: ${data.in(version, origin)?.join(' ') ?? 'no data'}`).join(', ');

test('no data is not the same as no known problems', () => {
  const data = new Vulnerabilities();
  data.addRegistry('PyPI', zipOf([
    listed('GHSA-aaaa-1', 'PyPI', 'HTTPie', undefined, { versions: ['3.2.4'], more: { aliases: ['CVE-2023-48052'] } }),
    listed('PYSEC-2', 'PyPI', 'httpie', [...until('2.0', '1.0'), ...upTo('3.1', '3.0')]),
    listed('GHSA-gone-3', 'PyPI', 'httpie', undefined, { versions: ['3.2.4'], more: { withdrawn: '2024-01-01' } }),
    listed('PYSEC-4', 'PyPI', 'httpie', until('99'), { database_specific: { informational: 'unmaintained' } }),
  ]), new Set(['httpie']));
  data.addRepositories(zipOf([
    reported('CVE-2024-1', 'jqlang/jq', [], ['jq-1.7', 'jq-1.6']), reported('CVE-2024-2', 'not/wanted', [], ['v1']), reported('<img src=x>', 'jqlang/jq', [], ['jq-1.7']),
  ]), new Map([['jqlang/jq', new Set(['jq'])]]));
  assert.equal(found(data, { registry: 'PyPI', name: 'httpie' }, '3.2.4 1.5 3.1 0.9 2.0 2.5 3.2'), '3.2.4: CVE-2023-48052, 1.5: PYSEC-2, 3.1: PYSEC-2, 0.9: , 2.0: , 2.5: , 3.2: ');
  assert.deepEqual(data.in('1.0', { registry: 'PyPI', name: 'never-reported' }), []);
  assert.equal(found(data, { repository: 'jqlang/jq', part: {} }, '1.7 1.7.0 1.8'), '1.7: CVE-2024-1, 1.7.0: CVE-2024-1, 1.8: ');
  // Nothing is claimed for a package that only might be the one that the reports are about.
  for (const origin of [{ repository: 'jqlang/jq' }, { repository: 'not/wanted', part: {} }, {}, undefined]) assert.equal(data.in('1.7', origin), undefined);
});

test('conda puts numbers before and lines behind some versions that nobody else knows', () => {
  assert.deepEqual(['1!4.0.1', '3.8a_', '0.18.0'].map(plainVersion), ['4.0.1', '3.8a', '0.18.0']);
});

test("Go's own list is read with care", () => {
  const data = new Vulnerabilities();
  data.addRegistry('Go', zipOf([
    listed('GO-1', 'Go', 'toolchain', until('1.25.9'), { more: { aliases: ['CVE-2026-1'] } }),
    listed('GO-2', 'Go', 'github.com/cli/cli/v2', until('2.67.0'), { more: { aliases: ['CVE-2026-2'] } }), listed('GO-3', 'Go', 'github.com/cli/cli', until('1.2.0'), { more: { aliases: ['CVE-2026-3'] } }),
    // A draft without an end, and the same problem as others describe it.
    listed('GO-4', 'Go', 'github.com/a/b', [{ introduced: '0' }], { more: { aliases: ['CVE-2026-4'], database_specific: { review_status: 'UNREVIEWED' } } }), listed('GHSA-4', 'Go', 'github.com/a/b', until('1.5.0'), { more: { aliases: ['CVE-2026-4'] } }),
    // The project numbers its versions in its own way, and only the second range knows that.
    listed('GO-5', 'Go', 'github.com/a/b', [{ introduced: '0' }], { more: { aliases: ['CVE-2026-5'] }, ecosystem_specific: { custom_ranges: [{ type: 'ECOSYSTEM', events: until('1.4.0') }] } }),
    listed('GO-6', 'Go', 'github.com/a/b', until('1.3.0'), { more: { aliases: ['CVE-2026-6'] }, ecosystem_specific: { custom_ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }] }] } }),
    // Repaired somewhere after 1.11, which does not say in which release.
    listed('GO-7', 'Go', 'github.com/a/b', until('1.11.0-rc.1.0.20260512123500-2a09fd62c238'), { more: { aliases: ['CVE-2026-7'] } }),
    listed('GO-8', 'Go', 'github.com/a/b', until('1.2.0-rc.1'), { more: { aliases: ['CVE-2026-8'] } }),
  ]), new Set(['stdlib', 'github.com/cli/cli/v2', 'github.com/a/b']));
  const go = (name) => ({ registry: 'Go', name });
  assert.equal(found(data, go('stdlib'), '1.25.8 1.25.9'), '1.25.8: CVE-2026-1, 1.25.9: ');
  assert.equal(found(data, go('github.com/cli/cli/v2'), '2.66.0 2.67.0 1.1.0'), '2.66.0: CVE-2026-2, 2.67.0: , 1.1.0: CVE-2026-3');
  assert.equal(found(data, go('github.com/a/b'), '1.1.0 1.2.0 1.3.0 1.4.0 1.5.0'), '1.1.0: CVE-2026-4 CVE-2026-5 CVE-2026-6 CVE-2026-8, 1.2.0: CVE-2026-4 CVE-2026-5 CVE-2026-6, 1.3.0: CVE-2026-4 CVE-2026-5, 1.4.0: CVE-2026-4, 1.5.0: ');
});

test('what npm answers counts for exactly the versions that were asked about', () => {
  const data = new Vulnerabilities();
  data.addRepositories(zipOf([reported('CVE-2024-9', 'lodash/lodash', [], ['4.17.20'], { aliases: ['GHSA-abcd'] })]), new Map([['lodash/lodash', new Set(['lodash'])]]));
  data.addAnswers('npm', new Map([['lodash 4.17.20', ['GHSA-abcd', 'GHSA-wxyz']], ['lodash 4.17.21', []]]));
  assert.equal(found(data, { registry: 'npm', name: 'lodash' }, '4.17.20 4.17.21 4.17.22'), '4.17.20: CVE-2024-9 GHSA-wxyz, 4.17.21: , 4.17.22: no data');
});

test('a report about a repository can give a list of tags or a range in words', () => {
  const data = new Vulnerabilities();
  data.addRepositories(zipOf([
    reported('CVE-1-1', 'curl/curl', [['haxx:curl', until('8.4.0', '7.69.0')]]),
    reported('CVE-1-2', 'curl/curl', [['', upTo('8.2.0')]]),
    // When there is a list, it knows better than the words.
    reported('CVE-1-3', 'curl/curl', [['haxx:curl', until('8.4.0')]], ['curl-8_1_0']),
    // Only somebody's words, and then better ones, and then something about what others make of it.
    reported('CVE-1-4', 'curl/curl', [['', until('7.0', '6.0'), 'DESCRIPTION']]),
    reported('CVE-1-5', 'curl/curl', [['', until('9.0'), 'DESCRIPTION'], ['haxx:curl', until('7.0')]]),
    reported('CVE-1-6', 'curl/curl', [['redhat:curl', until('9.0')], ['netapp:clustered_data_ontap', until('9.0')]]),
    reported('CVE-1-7', 'curl/curl', [['', [{ introduced: '0' }]]]), reported('CVE-1-8', 'curl/curl', [['', until('main')]]),
  ]), new Map([['curl/curl', new Set(['curl', 'libcurl'])]]));
  const its = (part) => found(data, { repository: 'curl/curl', part }, '6.5 7.70 8.1.0 8.2.1 8.4.0');
  assert.equal(its({ isSure: true }), '6.5: CVE-1-2 CVE-1-4 CVE-1-5, 7.70: CVE-1-1 CVE-1-2, 8.1.0: CVE-1-1 CVE-1-2 CVE-1-3, 8.2.1: CVE-1-1, 8.4.0: ');
  // A range takes in so much that it only counts for a package that is known to have the versions of the project.
  assert.equal(its({}), '6.5: , 7.70: , 8.1.0: CVE-1-3, 8.2.1: , 8.4.0: ');
});

test('a list of tags is not believed when the report itself says that a later version is fine', () => {
  const data = new Vulnerabilities();
  const tags = ['v1.0.0', 'v1.3.1', 'v1.4.0', 'b5289'];
  const about = (id, end, ...more) => reported(id, 'a/terminal', [['', end], ...more], tags);
  data.addRepositories(zipOf([
    // Repaired on a branch of its own, so all later versions look as if they never got it.
    about('CVE-3-1', until('1.0.1')), about('CVE-3-2', upTo('1.3.1')), about('CVE-3-3', until('1.4.0')),
    // The list was made from the change that repaired it, and somebody only wrote down the versions that were tried.
    about('CVE-3-4', upTo('1.3.1', '1.3.1'), ['', [{ fixed: '1251efbc1ea4' }], 'REFERENCES_COMMIT']),
    // The numbers in the words are not those of the tags.
    about('CVE-3-5', upTo('0.4.0')),
  ]), new Map([['a/terminal', new Set(['terminal'])]]));
  assert.equal(found(data, { repository: 'a/terminal', part: { isSure: true } }, '1.0.0 1.3.1 1.4.0 5289'),
    '1.0.0: CVE-3-1 CVE-3-2 CVE-3-3 CVE-3-4 CVE-3-5, 1.3.1: CVE-3-2 CVE-3-3 CVE-3-4 CVE-3-5, 1.4.0: CVE-3-4 CVE-3-5, 5289: CVE-3-1 CVE-3-2 CVE-3-3 CVE-3-4 CVE-3-5');
});

test('packages that share a repository only get what is about them', () => {
  const data = new Vulnerabilities();
  data.addRepositories(zipOf([
    reported('CVE-2-1', 'a/suite', [], ['suite-v2.0.0', 'viewer-v1.9.0', 'suite-tests-v3.0.0']),
    reported('CVE-2-2', 'a/suite', [['a:suite-viewer', until('3.0')]]), reported('CVE-2-3', 'a/suite', [['a:suite', until('3.0')]]),
    reported('CVE-2-4', 'a/suite', [['a:suite-tests', until('9.0')]]), reported('CVE-2-5', 'a/suite', [['', until('9.0')]], [], { summary: 'Suite viewer: something bad' }),
    // One list of tags for two repositories says nothing about either of them.
    reported('CVE-2-6', ['a/suite', 'someone/else'], [['a:suite', until('1.0')]], ['v2.0.0', 'v1.9.0']),
    { id: 'OSV-2-7', affected: [{ package: { ecosystem: 'OSS-Fuzz', name: 'suite-viewer' }, ranges: [{ type: 'GIT', repo: 'https://github.com/a/suite', events: [] }], versions: ['suite-v2.0.0', 'suite-viewer-v2.0.0'] }] },
  ]), new Map([['a/suite', new Set(['suite', 'suite-viewer'])]]));
  const at = (part) => ({ repository: 'a/suite', part });
  assert.equal(found(data, at({ isSure: true, core: 'suite', others: new Set(['suite-viewer']) }), '2.0.0 1.9.0'), '2.0.0: CVE-2-1 CVE-2-3, 1.9.0: CVE-2-3');
  assert.equal(found(data, at({ isSure: true, product: 'suite-viewer', core: 'suiteviewer' }), '2.0.0 1.9.0'), '2.0.0: CVE-2-2 CVE-2-5 OSV-2-7, 1.9.0: CVE-2-1 CVE-2-2 CVE-2-5');
});

test('a registry knows better than a repository which of its packages is meant', () => {
  const data = new Vulnerabilities();
  data.addRegistry('PyPI', zipOf([
    listed('CVE-3-1', 'PyPI', 'mlflow', until('2.0')), listed('CVE-3-2', 'PyPI', 'mlflow-skinny', until('2.0')), listed('CVE-3-3', 'PyPI', 'bentoml', until('2.0')),
  ]), new Set(['mlflow']));
  data.addRepositories(zipOf([
    reported('CVE-3-1', 'mlflow/mlflow', [['lfprojects:mlflow', until('9.0')]]), reported('CVE-3-2', 'mlflow/mlflow', [['', until('9.0')]]),
    // The registry has it for something else, but the report says the very name of the project.
    reported('CVE-3-3', 'mlflow/mlflow', [['lfprojects:mlflow', until('9.0')]]), reported('CVE-3-4', 'mlflow/mlflow', [['', until('9.0')]]),
  ]), new Map([['mlflow/mlflow', new Set(['mlflow'])]]));
  const part = { isSure: true, core: 'mlflow' };
  assert.equal(found(data, { registry: 'PyPI', name: 'mlflow', repository: 'mlflow/mlflow', part }, '1.0 3.0'), '1.0: CVE-3-1 CVE-3-3 CVE-3-4, 3.0: CVE-3-3 CVE-3-4');
  assert.equal(found(data, { repository: 'mlflow/mlflow', part }, '3.0'), '3.0: CVE-3-1 CVE-3-2 CVE-3-3 CVE-3-4');
});

test('some packages have numbers before those of the project', () => {
  const data = new Vulnerabilities();
  data.addRepositories(zipOf([reported('CVE-4-1', 'protocolbuffers/protobuf', [], ['v33.0', 'v7.33']), reported('CVE-4-2', 'protocolbuffers/protobuf', [['google:protobuf', until('34.0')]])]), new Map([['protocolbuffers/protobuf', new Set(['protobuf'])]]));
  assert.equal(found(data, { repository: 'protocolbuffers/protobuf', part: { isSure: true, skip: 1 } }, '6.33.0 7.34.1'), '6.33.0: CVE-4-1 CVE-4-2, 7.34.1: ');
});
