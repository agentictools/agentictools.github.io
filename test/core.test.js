import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTool, parseEnum, lintText } from '../core.js';

const tool = (params) => ({ name: 'get_weather', description: 'Get the forecast for a city.', params });
const lint = (v) => lintText(JSON.stringify(v)).issues;
const ok = { name: 'find_file', description: 'Find a file by its name.', input_schema: { type: 'object', properties: { q: { type: 'string', description: 'Name' } }, required: ['q'] } };

test('builds the three formats around one schema', () => {
  const r = buildTool(tool([{ name: 'city', type: 'string', description: ' City ', required: true }, { name: 'days', type: 'integer', enum: '1, 3\n7' }]));
  const schema = { type: 'object', properties: { city: { type: 'string', description: 'City' }, days: { type: 'integer', enum: [1, 3, 7] } }, required: ['city'], additionalProperties: false };
  assert.deepEqual(r.schema, schema);
  assert.deepEqual(r.openaiChat, { type: 'function', function: { name: 'get_weather', description: 'Get the forecast for a city.', parameters: schema } });
  assert.deepEqual(r.openaiResponses, { type: 'function', name: 'get_weather', description: 'Get the forecast for a city.', parameters: schema });
  assert.deepEqual(r.anthropic, { name: 'get_weather', description: 'Get the forecast for a city.', input_schema: schema });
});
test('arrays put allowed values on their items', () => {
  const r = buildTool(tool([{ name: 'tags', type: 'array', items: 'string', enum: 'a,b' }]));
  assert.deepEqual(r.schema.properties.tags, { type: 'array', items: { type: 'string', enum: ['a', 'b'] } });
});
test('a tool with no parameters is valid', () => assert.deepEqual(buildTool(tool([])).schema.properties, {}));
test('everything built passes the linter', () => {
  const r = buildTool(tool([{ name: 'a', type: 'object', description: 'x' }, { name: 'b', type: 'array', items: 'number', description: 'x', required: true }]));
  for (const k of ['openaiChat', 'openaiResponses', 'anthropic', 'schema']) assert.deepEqual(lint(r[k]), [], k);
});
test('field errors point at the right place', () => {
  const r = buildTool({ name: 'has space', description: '', params: [{ name: '', type: 'string' }, { name: 'a', type: 'string' }, { name: 'a', type: 'string' }, { name: 'n', type: 'number', enum: '1,x' }, { name: '__proto__', type: 'string' }] });
  assert.deepEqual(r.errors.map((e) => e.field), ['name', 'description', 'params.0.name', 'params.2.name', 'params.3.enum', 'params.4.name']);
  assert.equal(r.schema, null);
});
test('enum parsing', () => {
  assert.deepEqual(parseEnum('', 'string'), { values: null });
  assert.ok(parseEnum('1.5', 'integer').error); assert.ok(parseEnum('a,a', 'string').error); assert.ok(parseEnum('true', 'boolean').error);
});
test('lint accepts one tool, a list and a tools object', () => {
  for (const v of [ok, [ok], { tools: [ok] }]) assert.deepEqual(lint(v), []);
  assert.equal(lintText(JSON.stringify(ok)).tools[0].style, 'Anthropic');
});
test('lint finds common mistakes', () => {
  const bad = { type: 'function', function: { name: 'my tool', parameters: { type: 'object', properties: { a: { type: 'str' }, b: { type: 'array', description: 'x' }, c: { type: 'integer', description: 'x', enum: ['1'] }, d: { type: 'string', description: 'x', required: true } }, required: ['zz'] } } };
  const paths = lint(bad).filter((i) => i.level === 'error').map((i) => i.path.replace('function.parameters.', ''));
  assert.deepEqual(paths.sort(), ['function.name', 'required', 'properties.a.type', 'properties.b', 'properties.c.enum', 'properties.d.required'].sort());
});
test('lint: names inherited from Object are not properties', () => {
  assert.equal(lint({ ...ok, input_schema: { type: 'object', properties: {}, required: ['toString'] } }).length, 1);
});
test('lint: strict mode, duplicates and missing schema', () => {
  const s = { type: 'function', name: 'x_tool', description: 'A tool that does something.', strict: true, parameters: { type: 'object', properties: { a: { type: 'string', description: 'x' } } } };
  assert.equal(lint(s).length, 2);
  assert.match(lint([ok, ok])[0].message, /also used/);
  assert.match(lint({ name: 'a' })[0].message, /No schema/);
  assert.equal(lint({ ...s, strict: false, parameters: { type: 'string' } })[0].level, 'error');
});
test('lint handles junk without throwing', () => {
  for (const v of ['nope', '[]', '[null, 3]', '3', 'null', '{"function":null}', '{"input_schema":null}', '{"tools":[]}', 'x'.repeat(500001)]) assert.ok(lintText(v).issues.length, v.slice(0, 20));
  assert.deepEqual(lintText('').issues, []);
  let deep = { type: 'string' }; for (let i = 0; i < 100; i++) deep = { type: 'array', items: deep };
  assert.ok(lint({ ...ok, input_schema: { type: 'object', properties: { deep } } }).some((i) => /deeply/.test(i.message)));
});
