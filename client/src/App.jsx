
import React, { useEffect, useState } from 'react';
import { getConfig } from './api.js';
import Login from './Login.jsx';
import Logo from './Logo.jsx';

export default function App() {
    const [config, setConfig] = useState(null);
    const [session, setSession] = useState(null);
    const [error, setError] = useState('');

    function loadConfig() {
        setError('');

        getConfig()
            .then(setConfig)
            .catch(err => setError(err.message));
    }

    useEffect(() => {
        loadConfig();
    }, []);

    if (error) {
        return (
            <div className="screen-center">
                <Logo />
                <h2>Unable to reach the server</h2>
                <p className="muted">{error}</p>
                <button
                    className="primary-button"
                    onClick={loadConfig}
                >
                    Try again
                </button>
            </div>
        );
    }

    if (!config) {
        return (
            <div className="screen-center">
                <Logo />
                <h2>Opening the archive...</h2>
            </div>
        );
    }

    if (!session) {
        return (
            <Login
                accounts={config.accounts}
                onLogin={setSession}
            />
        );
    }

    return (
        <div className="screen-center">
            <Logo size={100} />

            <h2>Welcome, {session.user}.</h2>

            <p className="muted">
                Selected protocol:
                {' '}
                {session.protocol === 'ws'
                    ? 'WebSocket'
                    : 'HTTP + SSE'}
            </p>

            <button
                className="primary-button"
                onClick={() => setSession(null)}
            >
                Sign out
            </button>
        </div>
    );
}
