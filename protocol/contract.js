import { normalizeReading, sameReading } from '../model/readings.js';

export class RoundError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function whole(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RoundError(422, 'counter', name + ' 应为非负整数');
  }
  return value;
}

export function decodeSnapshot(area, body) {
  if (!body || body.confirmed !== true) {
    throw new RoundError(422, 'unconfirmed', '区域尚未完成接管');
  }
  let value;
  try {
    value = normalizeReading(area, body.value);
  } catch (error) {
    throw new RoundError(422, 'reading', error.message);
  }
  const actions = whole(body.actions, '操作数');
  const replayed = whole(body.replayed, '重放数');
  const revision = whole(body.revision, '快照序号');
  if (revision === 0 || replayed > actions) {
    throw new RoundError(422, 'sequence', '区域接管计数不一致');
  }
  return { confirmed: true, value, actions, replayed, revision };
}

export function compareSnapshot(previous, incoming) {
  if (incoming.revision < previous.revision) {
    throw new RoundError(409, 'stale', '该区域已有更新的读数');
  }
  if (incoming.revision === previous.revision) {
    if (sameReading(previous.value, incoming.value)
        && previous.actions === incoming.actions
        && previous.replayed === incoming.replayed
        && previous.confirmed === incoming.confirmed) {
      return 'duplicate';
    }
    throw new RoundError(409, 'conflict', '相同序号对应不同读数');
  }
  if (incoming.actions < previous.actions || incoming.replayed < previous.replayed) {
    throw new RoundError(409, 'regression', '操作计数不能回退');
  }
  return 'advance';
}

export function decodeInclude(route, value) {
  if (!Array.isArray(value) || !value.length) {
    throw new RoundError(422, 'include', '请勾选本次交班收录的区域');
  }
  const known = new Set(route.sections.map(section => section.id));
  const include = new Set();
  for (const id of value) {
    if (typeof id !== 'string' || !known.has(id)) {
      throw new RoundError(422, 'include', '交班区域不属于本路线');
    }
    if (include.has(id)) {
      throw new RoundError(422, 'include', '交班区域重复勾选');
    }
    include.add(id);
  }
  return include;
}

export function matchRevisions(records, proposed, include) {
  if (!proposed || typeof proposed !== 'object' || Array.isArray(proposed)) return false;
  return [...include].every(id =>
    Object.hasOwn(records, id)
    && Object.hasOwn(proposed, id)
    && proposed[id] === records[id].revision);
}

export function revisionVector(records) {
  return Object.fromEntries(Object.entries(records).map(([id, row]) => [id, row.revision]));
}
