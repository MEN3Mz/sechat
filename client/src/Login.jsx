
import React, { useState } from 'react';
import { login, publishPublicKey, register } from './api.js';
import { deviceIdentity } from './deviceKeys.js';
import Logo from './Logo.jsx';

export default function Login({ accounts, onLogin }) {
    const [user, setUser] = useState('');
    const [password, setPassword] = useState('');
    const [isRegister, setIsRegister] = useState(false);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');

        const username = user.trim();

        if (!/^[A-Za-z0-9_]{1,20}$/.test(username)) {
            setError(
                'Use 1–20 letters, numbers or underscores.'
            );
            return;
        }

        setLoading(true);

        try {
            if (!accounts) throw new Error('Encrypted chat requires the server to run with MongoDB.');
            const session = isRegister ? null : await login(username, password);
            const identity = await deviceIdentity(username);
            if (session) {
                await publishPublicKey(session.token, identity.publicKey);
                onLogin({ ...session, identity, protocol: 'ws' });
            } else {
                const registered = await register(username, password, identity.publicKey);
                onLogin({ ...registered, identity, protocol: 'ws' });
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="login-page seshat-login">

            <section className="seshat-art" aria-hidden="true" />

            <section className="login-panel">

                <form
                    className="login-form"
                    onSubmit={handleSubmit}
                >

                    <header className="seshat-brand">
                        <Logo size={76} />
                        <h1>sechat</h1>
                        <p>Every message, a legacy.</p>
                        <div className="lotus-divider" aria-hidden="true"><svg viewBox="0 0 60 40" width="42" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M30 35Q8 35 3 16Q22 15 30 35Q38 15 57 16Q52 35 30 35M30 35Q12 20 19 5Q30 10 30 35Q30 10 41 5Q48 20 30 35M30 35Q20 14 30 2Q40 14 30 35"/></svg></div>
                    </header>
                    <h2>
                        {isRegister
                            ? 'Create your account'
                            : 'Welcome back'}
                    </h2>

                    <p className="muted">
                        Connect with the people who matter.
                    </p>

                    <label htmlFor="username">
                        Username
                    </label>

                    <input
                        id="username"
                        value={user}
                        onChange={e => setUser(e.target.value)}
                        placeholder="Enter your username"
                        autoComplete="username"
                        maxLength={20}
                        required
                    />

                    {accounts && (
                        <>
                            <label htmlFor="password">
                                Password
                            </label>

                            <input
                                id="password"
                                type="password"
                                value={password}
                                onChange={e =>
                                    setPassword(e.target.value)
                                }
                                placeholder="Enter your password"
                                autoComplete={
                                    isRegister
                                        ? 'new-password'
                                        : 'current-password'
                                }
                                minLength={4}
                                required
                            />
                        </>
                    )}

                    {error && (
                        <p className="error-message" role="alert">
                            {error}
                        </p>
                    )}

                    <button
                        className="primary-button"
                        disabled={loading}
                    >
                        {loading
                            ? 'Please wait...'
                            : isRegister
                                ? 'Create account'
                                : accounts ? 'Sign in →' : 'Continue →'}
                    </button>

                    {accounts && (
                        <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                                setIsRegister(!isRegister);
                                setError('');
                            }}
                        >
                            {isRegister
                                ? 'Already have an account? Sign in'
                                : 'New to Sechat? Create an account'}
                        </button>
                    )}



                </form>

            </section>

        </main>
    );
}
