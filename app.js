import { TYPES, buildTool, lintText } from './core.js';
const $ = (id) => document.getElementById(id);
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids); return e; };
const NAMES = { string: 'text (string)', number: 'number', integer: 'whole number (integer)', boolean: 'true or false (boolean)', array: 'list (array)', object: 'object' };
let serial = 0, text = '';

function addParam(v = {}) {
  const n = ++serial, row = el('div', { className: 'p' }), get = {};
  const field = (key, label, input, cls = '') => { input.id = `${key}${n}`; get[key] = input; const e = el('p', { className: 'e', id: `e-${key}${n}` }); input.setAttribute('aria-describedby', e.id); const box = el('div', { className: cls }, el('label', { htmlFor: input.id, textContent: label }), input, e); row.append(box); return box; };
  const pick = (types, value) => { const s = el('select', {}, ...types.map((t) => el('option', { value: t, textContent: NAMES[t] }))); s.value = value; return s; };
  field('name', 'Name', el('input', { type: 'text', value: v.name ?? '', spellcheck: false, autocapitalize: 'off' }));
  field('type', 'Type', pick(TYPES, v.type ?? 'string'));
  const items = field('items', 'List of', pick(['string', 'number', 'integer', 'boolean', 'object'], v.items ?? 'string'));
  field('description', 'Description', el('input', { type: 'text', value: v.description ?? '' }), 'wide');
  const en = field('enum', 'Allowed values, separated by commas (optional)', el('input', { type: 'text', value: v.enum ?? '', spellcheck: false, autocapitalize: 'off' }), 'wide');
  const req = el('input', { type: 'checkbox', checked: v.required ?? false, id: `req${n}` }), rm = el('button', { type: 'button', textContent: 'Remove' });
  rm.onclick = () => { row.remove(); $('add').focus(); update(); };
  row.append(el('div', { className: 'low' }, el('label', { htmlFor: req.id }, req, 'Required'), rm));
  row.sync = () => { const t = get.type.value; items.hidden = t !== 'array'; const leaf = t === 'array' ? get.items.value : t; en.hidden = !['string', 'number', 'integer'].includes(leaf); rm.setAttribute('aria-label', `Remove ${get.name.value || 'this parameter'}`); };
  row.read = () => ({ name: get.name.value, type: get.type.value, items: get.items.value, description: get.description.value, enum: en.hidden ? '' : get.enum.value, required: req.checked });
  row.error = (key, msg) => { get[key].setAttribute('aria-invalid', Boolean(msg)); $(`e-${key}${n}`).textContent = msg; };
  $('params').append(row); return get.name;
}
function update() {
  const rows = [...$('params').children]; rows.forEach((r) => r.sync());
  const r = buildTool({ name: $('name').value, description: $('description').value, params: rows.map((x) => x.read()) });
  const find = (f) => r.errors.find((e) => e.field === f)?.message ?? '';
  for (const k of ['name', 'description']) { $('e-' + k).textContent = find(k); $(k).setAttribute('aria-invalid', Boolean(find(k))); }
  rows.forEach((row, i) => { for (const k of ['name', 'type', 'enum']) row.error(k, find(`params.${i}.${k}`)); });
  const n = r.errors.length;
  $('status').className = n ? 'bad' : ''; $('status').textContent = n ? `Fix ${n} field${n === 1 ? '' : 's'} to see the JSON.` : 'Ready to copy.';
  text = n ? '' : JSON.stringify(r[$('format').value], null, 2); $('json').textContent = text; $('copy').disabled = Boolean(n); $('copy').hidden = Boolean(n);
}
function lint() {
  const { tools, issues } = lintText($('paste').value), out = $('result');
  if (!$('paste').value.trim()) { out.replaceChildren(el('p', { textContent: 'Results show up here as you type.' })); return; }
  const errors = issues.filter((i) => i.level === 'error').length, warns = issues.length - errors;
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  out.replaceChildren(el('h2', { textContent: issues.length ? `${count(errors, 'error')}, ${count(warns, 'warning')}` : 'No problems found' }));
  for (const t of tools.slice(0, 50)) out.append(el('p', { textContent: `${t.name || 'Unnamed'}: ${t.style}` }));
  const shown = issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)).slice(0, 200);
  out.append(el('ul', {}, ...shown.map((i) => { const li = el('li', { className: i.level }, el('b', { textContent: i.level === 'error' ? 'Error' : 'Warning' }), ' ', i.message); if (i.path) li.append(el('code', { textContent: i.path })); return li; })));
  if (issues.length > 200) out.append(el('p', { textContent: 'Showing the first 200.' }));
}
const mode = (l) => { $('build').hidden = l; $('lint').hidden = !l; $('mBuild').setAttribute('aria-pressed', !l); $('mLint').setAttribute('aria-pressed', l); };
$('mBuild').onclick = () => mode(false); $('mLint').onclick = () => mode(true);
$('form').onsubmit = (e) => e.preventDefault(); $('form').oninput = $('format').onchange = update;
$('add').onclick = () => { addParam().focus(); update(); };
$('copy').onclick = async () => { let t = 'Copied'; try { await navigator.clipboard.writeText(text); } catch { t = 'Copy failed'; } $('copy').textContent = t; setTimeout(() => { $('copy').textContent = 'Copy JSON'; }, 1600); };
$('paste').oninput = lint;
$('sample').onclick = () => { $('paste').value = JSON.stringify({ type: 'function', function: { name: 'send report', description: 'Send it.', parameters: { type: 'object', properties: { to: { type: 'str', description: 'Email address' }, copies: { type: 'array', description: 'People to copy in' }, priority: { type: 'integer', enum: ['high', 'low'] } }, required: ['to', 'subject'] } } }, null, 2); lint(); };
addParam({ name: 'customer_id', type: 'string', description: 'The ID on the customer record, such as C-1042', required: true });
addParam({ name: 'status', type: 'string', description: 'Only return orders with this status', enum: 'open, shipped, returned' });
update();
