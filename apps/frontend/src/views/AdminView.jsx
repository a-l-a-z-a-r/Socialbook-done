import { useState } from 'react';
import Icon from '../components/Icon';
import { Brand } from '../components/Sidebar';
import { Alert, Badge, Card, EmptyState, Spinner } from '../components/ui';
import { authFetch } from '../lib/api';

const jsonPost = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/**
 * Account moderation for admins: find readers and disable, enable or delete
 * their Keycloak accounts. The users service enforces the admin role on these
 * routes; the UI only hides itself from non-admins.
 */
const AdminUsers = ({ getToken, currentUser }) => {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirming, setConfirming] = useState('');
  const [enabled, setEnabled] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const search = async (event) => {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    setLoading(true);
    setError('');
    setNotice('');
    setConfirming('');
    try {
      const data = await authFetch(`/users?search=${encodeURIComponent(term)}`, getToken());
      setUsers(data.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const run = async (username, action, message) => {
    setBusy(username);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
    } catch (err) {
      setError(`${username}: ${err.message}`);
    } finally {
      setBusy('');
      setConfirming('');
    }
  };

  const setAccountEnabled = (username, value) =>
    run(
      username,
      async () => {
        await authFetch(`/admin/users/${encodeURIComponent(username)}/enabled`, getToken(), jsonPost({ enabled: value }));
        setEnabled((current) => ({ ...current, [username]: value }));
      },
      value ? `${username} can sign in again.` : `${username} is disabled and can no longer sign in.`,
    );

  const deleteAccount = (username) =>
    run(
      username,
      async () => {
        await authFetch(`/admin/users/${encodeURIComponent(username)}`, getToken(), { method: 'DELETE' });
        setUsers((current) => (current || []).filter((user) => user.username !== username));
      },
      `${username} was deleted from Keycloak. Their reviews, lists and follows stay in MongoDB.`,
    );

  return (
    <Card title="Users" actions={<span className="muted small">Keycloak accounts</span>}>
      <form className="button-row" onSubmit={search} role="search">
        <input
          id="admin-user-search"
          className="input"
          type="search"
          placeholder="Search by username, name or e-mail"
          aria-label="Search users"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className="btn btn-secondary" type="submit" disabled={loading || !query.trim()}>
          <Icon name="search" size={16} /> Search
        </button>
      </form>

      <Alert>{error}</Alert>
      <Alert tone="success">{notice}</Alert>

      {loading && <Spinner label="Searching…" />}
      {!loading && users === null && (
        <EmptyState icon="users" title="Find a reader">
          Search to disable, enable or delete an account.
        </EmptyState>
      )}
      {!loading && users?.length === 0 && (
        <EmptyState icon="search" title="No users found">
          Try another username or name.
        </EmptyState>
      )}
      {!loading && users?.length > 0 && (
        <ul className="rows">
          {users.map((user) => {
            const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
            const isSelf = user.username === currentUser;
            const isBusy = busy === user.username;
            const state = enabled[user.username];
            return (
              <li key={user.id || user.username} className="row">
                <span className="row-main">
                  <span className="row-title">
                    {user.username} {isSelf && <Badge>You</Badge>}{' '}
                    {state === false && <Badge tone="danger">Disabled</Badge>}
                  </span>
                  {name && <span className="row-meta">{name}</span>}
                </span>
                {!isSelf && (
                  <span className="button-row">
                    {confirming === user.username ? (
                      <>
                        <button
                          className="btn btn-danger btn-sm"
                          type="button"
                          disabled={isBusy}
                          onClick={() => deleteAccount(user.username)}
                        >
                          <Icon name="trash" size={15} /> Confirm delete
                        </button>
                        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setConfirming('')}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        {state === false ? (
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={isBusy}
                            onClick={() => setAccountEnabled(user.username, true)}
                          >
                            <Icon name="check" size={15} /> Enable
                          </button>
                        ) : (
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={isBusy}
                            onClick={() => setAccountEnabled(user.username, false)}
                          >
                            <Icon name="lock" size={15} /> Disable
                          </button>
                        )}
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirming(user.username)}
                        >
                          <Icon name="trash" size={15} /> Delete
                        </button>
                      </>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

const AdminView = ({ onLogout, displayName, getToken, currentUser }) => (
  <div className="admin">
    <header className="admin-topbar">
      <div className="button-row">
        <Brand />
        <Badge tone="danger">Admin</Badge>
      </div>
      <div className="button-row">
        <span className="muted small hide-sm">{displayName}</span>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onLogout}>
          <Icon name="logout" size={15} /> Sign out
        </button>
      </div>
    </header>

    <main className="admin-main">
      <AdminUsers getToken={getToken} currentUser={currentUser} />

    </main>
  </div>
);

export default AdminView;
