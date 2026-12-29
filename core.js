// Build and check tool definitions. No DOM access.
export const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object'];
export const NAME = /^[a-zA-Z0-9_-]{1,64}$/;
const PARAM = /^[a-zA-Z0-9_.-]{1,64}$/;
export const MAX_CHARS = 500000;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v.trim() : '');

const matches = (type, v) => ({
  string: typeof v === 'string', number: typeof v === 'number', integer: Number.isInteger(v), boolean: typeof v === 'boolean',
  array: Array.isArray(v), object: isObj(v), null: v === null,
}[type] ?? true);

/** Split "a, b" or one per line into values of the right type. */
export function parseEnum(text, type) {
  const parts = str(text).split(/\n|,/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { values: null };
  if (type !== 'string' && type !== 'number' && type !== 'integer') return { error: 'Allowed values only work with text and number types.' };
  const values = parts.map((p) => (type === 'string' ? p : Number(p)));
  const bad = values.findIndex((v) => type !== 'string' && !(type === 'integer' ? Number.isInteger(v) : Number.isFinite(v)));
  if (bad >= 0) return { error: `"${parts[bad].slice(0, 40)}" isn't ${type === 'integer' ? 'a whole number' : 'a number'}.` };
  if (new Set(values).size !== values.length) return { error: 'The same allowed value is listed twice.' };
  return { values };
}

/**
 * tool: { name, description, params: [{ name, type, items, description, required, enum }] }
 * Returns { errors: [{ field, message }], schema, openaiChat, openaiResponses, anthropic }.
 * Fields look like "name" or "params.2.enum". Outputs are null while there are errors.
 */
export function buildTool(tool) {
  const errors = [], add = (field, message) => errors.push({ field, message });
  const name = str(tool.name), description = str(tool.description);
  if (!name) add('name', 'Give the tool a name.');
  else if (!NAME.test(name)) add('name', 'Use up to 64 letters, numbers, underscores or hyphens, with no spaces.');
  if (!description) add('description', 'Describe what the tool does and when to use it.');

  const properties = {}, required = [], seen = new Set();
  (tool.params ?? []).forEach((p, i) => {
    const at = (f) => `params.${i}.${f}`, key = str(p.name);
    if (!key) return add(at('name'), 'Name this parameter or remove it.');
    if (key === '__proto__') return add(at('name'), 'This name is reserved in JavaScript. Choose another.');
    if (!PARAM.test(key)) return add(at('name'), 'Use up to 64 letters, numbers, underscores, dots or hyphens.');
    if (seen.has(key)) return add(at('name'), `"${key}" is already used.`);
    seen.add(key);
    if (!TYPES.includes(p.type)) return add(at('type'), 'Choose a type.');
    const prop = { type: p.type }, leaf = p.type === 'array' ? p.items || 'string' : p.type;
    if (str(p.description)) prop.description = str(p.description);
    if (p.type === 'array') prop.items = { type: leaf };
    const e = parseEnum(p.enum, leaf);
    if (e.error) return add(at('enum'), e.error);
    if (e.values) (p.type === 'array' ? prop.items : prop).enum = e.values;
    properties[key] = prop;
    if (p.required) required.push(key);
  });
  if (errors.length) return { errors, schema: null, openaiChat: null, openaiResponses: null, anthropic: null };
  const schema = { type: 'object', properties, required, additionalProperties: false };
  return {
    errors, schema,
    openaiChat: { type: 'function', function: { name, description, parameters: schema } },
    openaiResponses: { type: 'function', name, description, parameters: schema },
    anthropic: { name, description, input_schema: schema },
  };
}

function lintSchema(s, path, out, depth = 0) {
  const add = (level, p, message) => out.push({ level, path: p, message });
  if (typeof s === 'boolean') return;
  if (!isObj(s)) return add('error', path, 'A schema must be an object.');
  if (depth > 40) return add('warning', path, 'Nested too deeply. Checking stopped here.');
  const has = (k) => Object.hasOwn(s, k);
  const types = has('type') ? [s.type].flat() : [];
  for (const t of types) if (![...TYPES, 'null'].includes(t)) add('error', `${path}.type`, `${JSON.stringify(t)?.slice(0, 40)} isn't a JSON Schema type. Use ${TYPES.join(', ')} or null.`);
  if (!has('type') && !['$ref', 'anyOf', 'oneOf', 'allOf', 'enum', 'const'].some(has)) add('warning', path, 'No type is set, so any value is allowed.');

  if (has('enum')) {
    if (!Array.isArray(s.enum) || !s.enum.length) add('error', `${path}.enum`, 'Must be a list with at least one value.');
    else {
      if (new Set(s.enum.map((v) => JSON.stringify(v))).size !== s.enum.length) add('warning', `${path}.enum`, 'The same value is listed twice.');
      const known = types.filter((t) => [...TYPES, 'null'].includes(t));
      if (known.length) for (const v of s.enum) if (!known.some((t) => matches(t, v))) { add('error', `${path}.enum`, `${JSON.stringify(v).slice(0, 40)} doesn't match type ${known.join(' or ')}.`); break; }
    }
  }
  const props = isObj(s.properties) ? s.properties : {};
  if (has('properties') && !isObj(s.properties)) add('error', `${path}.properties`, 'Must be an object.');
  if (has('required')) {
    if (!Array.isArray(s.required)) add('error', `${path}.required`, typeof s.required === 'boolean' ? 'Must be a list of names on the parent object, not true or false.' : 'Must be a list of parameter names.');
    else for (const r of s.required) if (typeof r !== 'string' || !Object.hasOwn(props, r)) add('error', `${path}.required`, `${JSON.stringify(r)?.slice(0, 60)} isn't listed in properties.`);
  }
  for (const [k, v] of Object.entries(props)) {
    const at = `${path}.properties.${k}`;
    if (isObj(v) && !str(v.description) && !Object.hasOwn(v, '$ref')) add('warning', at, 'Add a description so the model knows what to send.');
    lintSchema(v, at, out, depth + 1);
  }
  if (types.includes('array') && !has('items') && !has('prefixItems')) add('error', path, 'An array needs "items" to say what it holds.');
  if (has('items')) lintSchema(s.items, `${path}.items`, out, depth + 1);
  for (const k of ['anyOf', 'oneOf', 'allOf']) if (has(k)) {
    if (!Array.isArray(s[k]) || !s[k].length) add('error', `${path}.${k}`, 'Must be a list with at least one schema.');
    else s[k].forEach((x, i) => lintSchema(x, `${path}.${k}[${i}]`, out, depth + 1));
  }
  for (const k of ['$defs', 'definitions']) if (isObj(s[k])) for (const [n, x] of Object.entries(s[k])) lintSchema(x, `${path}.${k}.${n}`, out, depth + 1);
}

/** Strict mode: every object needs additionalProperties: false and every property in required. */
function lintStrict(s, path, out, depth = 0) {
  if (!isObj(s) || depth > 40) return;
  if (isObj(s.properties)) {
    if (s.additionalProperties !== false) out.push({ level: 'error', path, message: 'Strict mode needs "additionalProperties": false here.' });
    const req = Array.isArray(s.required) ? s.required : [], gone = Object.keys(s.properties).filter((k) => !req.includes(k));
    if (gone.length) out.push({ level: 'error', path: `${path}.required`, message: `OpenAI strict mode needs every property in required. Missing: ${gone.slice(0, 8).join(', ')}.` });
    for (const [k, v] of Object.entries(s.properties)) lintStrict(v, `${path}.properties.${k}`, out, depth + 1);
  }
  if (isObj(s.items)) lintStrict(s.items, `${path}.items`, out, depth + 1);
  if (Array.isArray(s.anyOf)) s.anyOf.forEach((x, i) => lintStrict(x, `${path}.anyOf[${i}]`, out, depth + 1));
}

function lintOne(t, at, out) {
  const add = (level, p, message) => out.push({ level, path: [at, p].filter(Boolean).join('.'), message });
  if (!isObj(t)) { add('error', '', 'A tool must be an object.'); return { style: 'Unknown', name: '' }; }
  let body = t, key = 'parameters', style = 'OpenAI Responses', base = '';
  if (Object.hasOwn(t, 'function')) {
    style = 'OpenAI Chat Completions'; body = t.function; base = 'function.';
    if (t.type !== 'function') add('error', 'type', 'Must be "function".');
    if (!isObj(body)) { add('error', 'function', 'Must be an object.'); return { style, name: '' }; }
  } else if (Object.hasOwn(t, 'input_schema')) { style = 'Anthropic'; key = 'input_schema'; } else if (Object.hasOwn(t, 'parameters')) {
    if (t.type !== 'function') add('error', 'type', 'Must be "function" in the OpenAI Responses format.');
  } else if (t.type === 'object' && Object.hasOwn(t, 'properties')) {
    lintSchema(t, at || 'schema', out);
    return { style: 'JSON Schema only', name: '' };
  } else if (typeof t.type === 'string' && t.type !== 'function' && t.type !== 'custom') {
    add('warning', 'type', 'This looks like a tool run by the provider, so its settings were not checked.');
    return { style: 'Provider tool', name: str(t.name) };
  } else {
    add('error', '', 'No schema found. Add "parameters" for OpenAI or "input_schema" for Anthropic.');
    style = 'Unknown'; key = null;
  }
  if (style === 'Anthropic' && Object.hasOwn(t, 'parameters')) add('warning', 'parameters', 'This tool has both "parameters" and "input_schema". Keep the one your provider uses.');
  if (typeof body.name !== 'string' || !body.name) add('error', base + 'name', 'Give the tool a name.');
  else if (!NAME.test(body.name)) add('error', base + 'name', 'Use up to 64 letters, numbers, underscores or hyphens, with no spaces.');
  const d = str(body.description);
  if (!d) add('warning', base + 'description', 'Add a description. Models use it to decide when to call the tool.');
  else if (d.length < 20) add('warning', base + 'description', 'This is very short. Say what the tool does and when to use it.');
  if (key && Object.hasOwn(body, key)) {
    const s = body[key], p = [at, base + key].filter(Boolean).join('.');
    if (isObj(s) && s.type !== 'object') out.push({ level: 'error', path: p, message: 'The top level must have "type": "object".' });
    lintSchema(s, p, out);
    if (body.strict === true && style !== 'Anthropic') lintStrict(s, p, out);
  }
  return { style, name: str(body.name) };
}

/** Check pasted JSON: one tool, a list, or an object with a "tools" list. Never throws. */
export function lintText(text) {
  const fail = (message) => ({ tools: [], issues: [{ level: 'error', path: '', message }] });
  if (!text.trim()) return { tools: [], issues: [] };
  if (text.length > MAX_CHARS) return fail('This is too large to check. The limit is 500,000 characters.');
  let data;
  try { data = JSON.parse(text); } catch (e) {
    const pos = /position (\d+)/.exec(e.message), line = pos ? text.slice(0, Number(pos[1])).split('\n').length : 0;
    return fail(`This isn't valid JSON${line ? `. Look near line ${line}` : ''}. Python or JavaScript code needs converting to JSON first.`);
  }
  let list = [data], prefix = null;
  if (Array.isArray(data)) { list = data; prefix = ''; } else if (isObj(data) && Array.isArray(data.tools)) { list = data.tools; prefix = 'tools'; }
  if (!list.length) return fail('The list is empty.');
  const issues = [], names = new Map();
  const tools = list.map((t, i) => {
    const at = prefix === null ? '' : `${prefix}[${i}]`, r = lintOne(t, at, issues);
    if (r.name) {
      if (names.has(r.name)) issues.push({ level: 'error', path: `${at}.name`, message: `"${r.name.slice(0, 64)}" is also used by ${names.get(r.name)}.` });
      else names.set(r.name, at);
    }
    return r;
  });
  return { tools, issues };
}
