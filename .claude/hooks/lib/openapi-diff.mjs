// Minimal OpenAPI 3 contract diff - enough to tell breaking from non-breaking
// for the common cases: removed operations, removed response fields, field
// type changes, new required request fields, removed/required parameters.
const METHODS = ['get', 'put', 'post', 'delete', 'patch'];

function resolve(doc, schema, seen = new Set()) {
  if (!schema || typeof schema !== 'object') return schema;
  if (schema.$ref) {
    if (seen.has(schema.$ref)) return {};
    seen.add(schema.$ref);
    const target = schema.$ref
      .replace(/^#\//, '')
      .split('/')
      .reduce((o, k) => o?.[k], doc);
    return resolve(doc, target, seen);
  }
  if (schema.allOf) {
    const merged = { type: 'object', properties: {}, required: [] };
    for (const part of schema.allOf.map(s => resolve(doc, s, new Set(seen)))) {
      Object.assign(merged.properties, part?.properties ?? {});
      merged.required.push(...(part?.required ?? []));
    }
    return merged;
  }
  return schema;
}

function flatten(doc, schema, prefix = '', out = {}, depth = 0) {
  const s = resolve(doc, schema);
  if (!s || depth > 6) return out;
  if (s.type === 'array' && s.items) return flatten(doc, s.items, `${prefix}[]`, out, depth + 1);
  if (s.properties) {
    for (const [name, prop] of Object.entries(s.properties)) {
      const p = resolve(doc, prop);
      const key = prefix ? `${prefix}.${name}` : name;
      out[key] = { type: p?.type ?? (p?.properties ? 'object' : 'any'), required: (s.required ?? []).includes(name) };
      flatten(doc, p, key, out, depth + 1);
    }
  }
  return out;
}

function ops(doc) {
  const res = {};
  for (const [p, item] of Object.entries(doc?.paths ?? {})) {
    for (const m of METHODS) if (item?.[m]) res[`${m.toUpperCase()} ${p}`] = { method: m.toUpperCase(), path: p, op: item[m], params: [...(item.parameters ?? []), ...(item[m].parameters ?? [])] };
  }
  return res;
}

function responseFields(doc, op) {
  const ok = Object.entries(op.responses ?? {}).find(([code]) => /^2/.test(code))?.[1];
  const schema = resolve(doc, ok)?.content?.['application/json']?.schema;
  return flatten(doc, schema);
}

function requestFields(doc, op) {
  const body = resolve(doc, op.requestBody);
  return flatten(doc, body?.content?.['application/json']?.schema);
}

export function diffOpenApi(oldDoc, newDoc) {
  const changes = [];
  const before = ops(oldDoc);
  const after = ops(newDoc);

  for (const [key, o] of Object.entries(before)) {
    const n = after[key];
    if (!n) {
      changes.push({ method: o.method, path: o.path, change: 'operation-removed', breaking: true });
      continue;
    }
    const rOld = responseFields(oldDoc, o.op);
    const rNew = responseFields(newDoc, n.op);
    for (const [field, meta] of Object.entries(rOld)) {
      if (!rNew[field]) {
        changes.push({ method: o.method, path: o.path, change: 'response-field-removed', breaking: true, detail: field });
      } else if (rNew[field].type !== meta.type && meta.type !== 'any') {
        changes.push({ method: o.method, path: o.path, change: 'response-field-type-changed', breaking: true, detail: `${field}: ${meta.type} -> ${rNew[field].type}` });
      }
    }
    for (const field of Object.keys(rNew)) {
      if (!rOld[field]) changes.push({ method: o.method, path: o.path, change: 'response-field-added', breaking: false, detail: field });
    }
    const qOld = requestFields(oldDoc, o.op);
    const qNew = requestFields(newDoc, n.op);
    for (const [field, meta] of Object.entries(qNew)) {
      if (meta.required && !qOld[field]?.required) {
        changes.push({ method: o.method, path: o.path, change: 'request-field-now-required', breaking: true, detail: field });
      }
    }
    const pOld = new Map(o.params.map(p => [`${p.in}:${p.name}`, p]));
    for (const p of n.params) {
      const prev = pOld.get(`${p.in}:${p.name}`);
      if (p.required && !prev?.required) {
        changes.push({ method: o.method, path: o.path, change: 'parameter-now-required', breaking: true, detail: `${p.in} ${p.name}` });
      }
    }
  }
  for (const [key, n] of Object.entries(after)) {
    if (!before[key]) changes.push({ method: n.method, path: n.path, change: 'operation-added', breaking: false });
  }
  return changes;
}
