// Tests for register, login and history. Run from the server folder:
//   node --test "test/*.test.js"
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { UserRepository } from '../accounts/repositories/userRepository.js';
import { accountRoutes } from '../accounts/routes/accountRoutes.js';
import { AccountService } from '../accounts/services/accountService.js';
import { MongoMessageRepository } from '../chat/repositories/mongoMessageRepository.js';

const users = new UserRepository();
const messages = new MongoMessageRepository();
const accounts = new AccountService(users, messages);
let server;
let base;

async function post(path, body) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() };
}

before(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/chat_test_accounts', { serverSelectionTimeoutMS: 4000 });
  await users.initialize();
  await messages.initialize();
  const app = express();
  app.use(express.json());
  accountRoutes(app, accounts);
  await new Promise((resolve) => {
    server = app.listen(0, resolve); // port 0 = pick any free port
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  for (const name of ['messages', 'users', 'counters']) {
    await mongoose.connection.collection(name).deleteMany({});
  }
});

after(async () => {
  server.close();
  await mongoose.disconnect();
});

test('register returns a token that verifyToken accepts, and rejects a forged one', async () => {
  const result = await post('/register', { user: 'ali', password: '1234' });
  assert.equal(result.status, 200);
  assert.equal(typeof result.json.token, 'string');
  assert.equal(accounts.verifyToken(result.json.token), 'ali');
  assert.equal(accounts.verifyToken('forged.token.value'), null);
});

test('register rejects a taken name, a bad name and a short password', async () => {
  await post('/register', { user: 'ali', password: '1234' });
  assert.equal((await post('/register', { user: 'ali', password: '1234' })).status, 409);
  assert.equal((await post('/register', { user: 'bad name!', password: '1234' })).status, 400);
  assert.equal((await post('/register', { user: 'sara', password: '12' })).status, 400);
});

test('the password is stored as a hash, never as text', async () => {
  await post('/register', { user: 'ali', password: '1234' });
  const hash = await users.getPasswordHash('ali');
  assert.notEqual(hash, '1234');
  assert.match(hash, /^\$2[aby]\$/);
});

test('createUser refuses a name that is already taken', async () => {
  assert.equal(await users.createUser('ali', 'hash1'), true);
  assert.equal(await users.createUser('ali', 'hash2'), false);
  assert.equal(await users.getPasswordHash('ali'), 'hash1');
  assert.equal(await users.getPasswordHash('nobody'), null);
});

test('login works with the right password and fails with the wrong one', async () => {
  await post('/register', { user: 'ali', password: '1234' });
  assert.equal((await post('/login', { user: 'ali', password: '1234' })).status, 200);
  assert.equal((await post('/login', { user: 'ali', password: 'wrong' })).status, 401);
  assert.equal((await post('/login', { user: 'nobody', password: '1234' })).status, 401);
});

test('history needs a valid token and returns only your messages', async () => {
  const { json } = await post('/register', { user: 'ali', password: '1234' });
  await messages.add('ali', 'sara', 'm1', 'hello');
  await messages.add('omar', 'sara', 'm2', 'private');

  const denied = await fetch(`${base}/history?token=fake`);
  assert.equal(denied.status, 401);

  const allowed = await fetch(`${base}/history?token=${encodeURIComponent(json.token)}`);
  assert.equal(allowed.status, 200);
  const { messages: list } = await allowed.json();
  assert.deepEqual(list.map((m) => m.id), ['m1']);
});