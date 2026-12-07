
import React, { useEffect, useState } from 'react';
import { getConfig } from './api.js';
import Login from './Login.jsx';
import Logo from './Logo.jsx';
import Chat from './Chat.jsx';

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

    return <Chat session={session} onLogout={() => setSession(null)} />;
}
