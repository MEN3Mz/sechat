// Tests for the MongoDB message repository. Run from the server folder:
//   node --test "test/*.test.js"
// Needs MongoDB running on this computer. Uses its own database, so real data is safe.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMessageRepository } from '../chat/repositories/mongoMessageRepository.js';

const repo = new MongoMessageRepository();

before(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/chat_test_messages', { serverSelectionTimeoutMS: 4000 });
  await repo.initialize(); // builds the unique index on id
});

// start every test from empty collections (the unique indexes stay)
beforeEach(async () => {
  for (const name of ['messages', 'counters']) {
    await mongoose.connection.collection(name).deleteMany({});
  }
});

after(async () => {
  await mongoose.disconnect();
});

test('add stores a message with increasing seq numbers', async () => {
  const first = await repo.add('ali', 'sara', 'm1', 'hello');
  const second = await repo.add('ali', 'sara', 'm2', 'again');
  assert.equal(first.isNew, true);
  assert.equal(second.isNew, true);
  assert.equal(second.msg.seq, first.msg.seq + 1);
  assert.equal(first.msg.from, 'ali');
  assert.equal(first.msg.body, 'hello');
});

test('the same message id is a duplicate, not a new message', async () => {
  const first = await repo.add('ali', 'sara', 'm1', 'hello');
  const retry = await repo.add('ali', 'sara', 'm1', 'hello');
  assert.equal(retry.isNew, false);
  assert.equal(retry.msg.seq, first.msg.seq);
  assert.equal((await repo.pendingFor('sara')).length, 1);
});

test('retries that arrive at the same moment create only one message', async () => {
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => repo.add('ali', 'sara', 'race', 'x')));
  assert.equal(results.filter((r) => r.isNew).length, 1);
  assert.equal(new Set(results.map((r) => r.msg.seq)).size, 1);
});

test('pendingFor lists unacknowledged messages in order, and acknowledge removes them', async () => {
  await repo.add('ali', 'sara', 'm1', 'one');
  await repo.add('ali', 'sara', 'm2', 'two');
  const pending = await repo.pendingFor('sara');
  assert.deepEqual(pending.map((m) => m.id), ['m1', 'm2']);

  await repo.acknowledge('sara', 'm1');
  assert.deepEqual((await repo.pendingFor('sara')).map((m) => m.id), ['m2']);
});

test('only the recipient can acknowledge a message', async () => {
  await repo.add('ali', 'sara', 'm1', 'hello');
  await repo.acknowledge('omar', 'm1'); // someone else
  assert.equal((await repo.pendingFor('sara')).length, 1);
});

test('history returns messages the user sent and received, oldest first', async () => {
  await repo.add('ali', 'sara', 'm1', 'from ali');
  await repo.add('sara', 'ali', 'm2', 'from sara');
  await repo.add('omar', 'sara', 'm3', 'not for ali');
  const history = await repo.history('ali');
  assert.deepEqual(history.map((m) => m.id), ['m1', 'm2']);
});