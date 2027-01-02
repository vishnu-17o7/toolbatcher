// Reads the list of Flathub, where most Linux apps are. It is one long file in the form that app stores on Linux use:
// https://www.freedesktop.org/software/appstream/docs/

import { gunzipSync } from 'node:zlib';

import { DAY } from '../../src/core/list.js';
import { STORES, isToolId } from '../../src/core/names.js';

const ADDRESS = 'https://dl.flathub.org/repo/appstream';
const CHIPS = { x86_64: 'linux-x64', aarch64: 'linux-arm64' };
const APP = /<component type="(?:desktop|desktop-application|console-application|web-application)"[^>]*>(.*?)<\/component>/gs;
const BUNDLE = /<bundle type="flatpak"[^>]*>app\/([^/<]+)\/[^/<]+\/stable<\/bundle>/;
const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const readText = (text) => text.replace(/<[^>]*>/g, '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => (name ? SIGNS[name] ?? all : String.fromCodePoint(parseInt(hex ?? number, hex ? 16 : 10))));

/** What stands in every <name> of this kind. Translations carry a language and are left out. */
const allOf = (tag, xml) => [...xml.matchAll(new RegExp(`<${tag}(?: type="[^"]*")?>(.*?)</${tag}>`, 'gs'))].map(([, text]) => readText(text));

/** Every app in the file for one kind of chip. */
export function* describeFlathub(xml, computer) {
  for (const [, app] of xml.matchAll(APP)) {
    const name = BUNDLE.exec(app)?.[1];
    const id = STORES.linux + name;
    if (!name || !isToolId(id)) continue;
    const developer = /<developer\b[^>]*>(.*?)<\/developer>/s.exec(app)?.[1];
    // The name of the developer is a <name> too, and so are those of the versions and pictures.
    const own = app.replace(/<(developer|releases|screenshots|provides|branding)\b.*?<\/\1>/gs, '');
    const [title = name] = allOf('name', own);
    const release = /<release\b[^>]*>/.exec(app)?.[0] ?? '';
    const says = (what) => new RegExp(`\\b${what}="([^"]*)"`).exec(release)?.[1];
    const day = says('timestamp') ? Number(says('timestamp')) * 1000 : Date.parse(says('date'));
    const version = says('version') && readText(says('version'));
    yield {
      id,
      name: title,
      names: [title, name.split('.').at(-1)],
      publisher: (developer ? allOf('name', developer) : allOf('developer_name', app))[0] ?? '',
      about: allOf('summary', own)[0] ?? '',
      version,
      on: { [computer]: { id, version, day: day ? Math.floor(day / DAY) : undefined } },
      words: [],
      sites: allOf('url', own),
    };
  }
}

/** Every app for Linux. "read" gets a file by its name and address. */
export async function readFlathub(read) {
  const apps = new Map();
  for (const [chip, computer] of Object.entries(CHIPS)) {
    const file = await read(`flathub-${chip}.xml.gz`, `${ADDRESS}/${chip}/appstream.xml.gz`);
    for (const app of describeFlathub(gunzipSync(file).toString('utf8'), computer)) {
      const known = apps.get(app.id);
      if (known) Object.assign(known.on, app.on);
      else apps.set(app.id, app);
    }
  }
  return [...apps.values()];
}
