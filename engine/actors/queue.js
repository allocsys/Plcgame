// Work queues (todo #4/#5): jobs the hero has lined up for one companion,
// taken up in order by run/party.js. An entry is an order without its own
// clock: it is stamped when it becomes the current order, so waiting in the
// queue never makes it stale. Plain data on the actor, additive in saves.
export const QUEUE_MAX = 5;
export const QUEUE_KINDS = ["do", "go", "rest"]; // share/feed happen now or not at all

export function enqueue(actor, entry) {
  if (!actor || !entry || !QUEUE_KINDS.includes(entry.kind)) return false;
  actor.queue = Array.isArray(actor.queue) ? actor.queue : [];
  if (actor.queue.length >= QUEUE_MAX) return false;
  actor.queue.push({ kind: entry.kind, act: entry.act || null, to: entry.to || null });
  return true;
}
export function dequeue(actor, i) {
  return Number.isInteger(i) && i >= 0 && i < (actor?.queue?.length || 0) ? actor.queue.splice(i, 1)[0] : null;
}
// Swap an entry with its neighbour: dir -1 is sooner, +1 later.
export function moveQueued(actor, i, dir) {
  const q = actor?.queue, j = i + Math.sign(dir);
  if (!q || !q[i] || !q[j] || i === j) return false;
  [q[i], q[j]] = [q[j], q[i]];
  return true;
}
export const clearQueue = actor => { if (actor) actor.queue = []; };
