import { AccountError } from '../services/accountService.js';

export function accountController(accounts) {
  const bearerToken = (req) => req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  function respond(action) {
    return async (req, res) => {
      try {
        res.json(await action(req));
      } catch (err) {
        if (!(err instanceof AccountError)) throw err;
        res.status(err.status).json({ type: 'error', reason: err.message });
      }
    };
  }

  return {
    register: respond(({ body }) => accounts.register(body?.user, body?.password, body?.publicKey)),
    login: respond(({ body }) => accounts.login(body?.user, body?.password)),
    history: respond(async ({ query }) => ({ messages: await accounts.history(query.token) })),
    publishPublicKey: respond((req) => accounts.publishPublicKey(bearerToken(req), req.body?.publicKey)),
    getPublicKey: respond((req) => accounts.getPublicKey(bearerToken(req), req.params.user)),
  };
}
