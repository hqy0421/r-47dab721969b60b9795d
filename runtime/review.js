import { buildDispatch, dispatchSummary, nextRequired } from '../model/dispatch.js';

export function reviewRound(route, owners, journal, channel, selected) {
  const records = {};
  const unconfirmed = [];
  const loading = [];
  const failed = [];
  let pending = 0;
  for (const area of route.sections) {
    const owner = owners.get(area.id);
    records[area.id] = owner.snapshot();
    if (!selected.has(area.id)) continue;
    if (!records[area.id].confirmed) unconfirmed.push(area.id);
    if (owner.phase === 'failed') failed.push(area.id);
    if (['queued', 'loading', 'binding'].includes(owner.phase)) loading.push(area.id);
    pending += journal.count(area.id);
  }
  const dispatch = buildDispatch(route, records, selected);
  const synced = channel.settled(records);
  const issues = [];
  if (!selected.size) issues.push('尚未勾选本次交班区域');
  if (failed.length) issues.push('区域接管中止');
  if (pending) issues.push('仍有 ' + pending + ' 次操作待重放');
  if (unconfirmed.length) issues.push('待接管确认 ' + unconfirmed.length + ' 处');
  if (loading.length) issues.push('正在接管 ' + loading.length + ' 处');
  if (!synced) issues.push(channel.status());
  const missing = nextRequired(route, records, selected);
  return {
    records,
    selected,
    dispatch,
    issues,
    failed,
    pending,
    synced,
    next: missing?.id ?? null,
    summary: dispatchSummary(dispatch),
    ready: dispatch.ready && !issues.length && !channel.closed
  };
}

function dutyLine(duty) {
  const item = document.createElement('li');
  const title = document.createElement('strong');
  const detail = document.createElement('span');
  title.textContent = duty.room + ' · ' + duty.team;
  detail.textContent = duty.instruction;
  item.dataset.severity = String(duty.level);
  item.append(title, detail);
  return item;
}

export class ReviewDesk {
  constructor(onNext, onSync, onSubmit, onSelect) {
    this.root = document.querySelector('.desk');
    this.summary = this.root.querySelector('[data-summary]');
    this.duties = this.root.querySelector('[data-duties]');
    this.wire = this.root.querySelector('[data-wire]');
    this.result = this.root.querySelector('[data-result]');
    this.next = this.root.querySelector('[data-next]');
    this.sync = this.root.querySelector('[data-sync]');
    this.submit = this.root.querySelector('[data-submit]');
    this.next.addEventListener('click', onNext);
    this.sync.addEventListener('click', onSync);
    this.submit.addEventListener('click', onSubmit);
    this.links = [...document.querySelectorAll('[data-link-state]')];
    this.boxes = new Map();
    this.manual = new Map();
    for (const box of this.root.querySelectorAll('[data-include]')) {
      this.boxes.set(box.dataset.include, box);
      box.addEventListener('change', () => {
        this.manual.set(box.dataset.include, box.checked);
        onSelect();
      });
    }
    this.fingerprint = '';
  }

  selection(route, records) {
    const picked = new Set();
    for (const [id, box] of this.boxes) {
      const area = route.sections.find(section => section.id === id);
      const want = this.manual.get(id) ?? Boolean(area?.required || records[id]?.confirmed);
      if (box.checked !== want) box.checked = want;
      if (want) picked.add(id);
    }
    return picked;
  }

  render(review, owners, channel, locking) {
    this.summary.textContent = review.summary;
    this.wire.textContent = review.issues.join(' · ') || channel.status();
    this.next.disabled = locking || !review.next;
    this.sync.hidden = !channel.problem;
    this.sync.disabled = locking;
    this.submit.disabled = locking || !review.ready;
    this.submit.textContent = locking ? '正在封存…' : '确认交班';
    for (const box of this.boxes.values()) box.disabled = locking;
    const signature = JSON.stringify(review.dispatch.duties);
    if (signature !== this.fingerprint) {
      this.duties.replaceChildren(...review.dispatch.duties.map(dutyLine));
      this.fingerprint = signature;
    }
    for (const link of this.links) {
      const owner = owners.get(link.dataset.linkState);
      if (!owner) continue;
      const text = owner.phaseLabel.textContent;
      if (link.textContent !== text) link.textContent = text;
    }
  }

  error(message) {
    this.result.textContent = message;
  }

  sealed(receipt) {
    const link = document.createElement('a');
    link.href = '/round/' + receipt.id;
    link.textContent = '打开派工回执 ' + receipt.number;
    this.result.replaceChildren(link);
    this.wire.textContent = '已封存 · ' + receipt.dispatch.status;
    this.submit.textContent = '已交班';
    this.submit.disabled = true;
    this.next.disabled = true;
    for (const box of this.boxes.values()) box.disabled = true;
  }
}
