// A setup lives entirely in its link, after the #. That part of an address is never sent to a server.
//
//   #tools=node@26,conda:git&name=Web+101

import { plainText, readTool, writeTool } from './names.js';

export const MOST_TOOLS = 100;
export const LONGEST_NAME = 60;

// Characters that chat programs often cut off or change at the end of a link are written as codes.
const encode = (text) => encodeURIComponent(text)
  .replace(/[!'()*~]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
  .replaceAll('%20', '+');

export function writeLink({ tools, name }) {
  if (!tools.length) return '';
  const title = plainText(name, LONGEST_NAME);
  const list = tools.slice(0, MOST_TOOLS).map(writeTool).join(',').replaceAll('+', '%2B');
  return `#tools=${list}${title ? `&name=${encode(title)}` : ''}`;
}

/** Reads a link that anybody could have written. "refused" counts the entries that are no tool names. */
export function readLink(hash) {
  const fields = new URLSearchParams(hash.replace(/^#/, ''));
  const entries = (fields.get('tools') ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);
  const tools = new Map();
  let refused = 0;
  for (const entry of entries) {
    const tool = readTool(entry);
    if (!tool || (tools.size >= MOST_TOOLS && !tools.has(tool.id))) refused++;
    else if (!tools.has(tool.id)) tools.set(tool.id, tool);
  }
  return { tools: [...tools.values()], name: plainText(fields.get('name'), LONGEST_NAME), refused };
}
