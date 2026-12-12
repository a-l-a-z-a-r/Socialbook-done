import { useEffect, useState } from 'react';
import { authFetch } from '../lib/api';
import { Alert, Card, Spinner } from './ui';

/**
 * Opt-in for notification e-mails (GET/PUT /api/email-preferences on the
 * e-mail worker). Off by default: no e-mail is sent until the reader turns it on.
 */
const EmailNotificationsCard = ({ getToken, email }) => {
  const [state, setState] = useState({ loading: true, saving: false, error: '', enabled: false, available: true });

  useEffect(() => {
    let cancelled = false;
    authFetch('/email-preferences', getToken())
      .then((data) =>
        !cancelled &&
        setState((prev) => ({ ...prev, loading: false, enabled: data.enabled, available: data.deliveryAvailable !== false })),
      )
      .catch((error) => !cancelled && setState((prev) => ({ ...prev, loading: false, error: error.message })));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    const enabled = !state.enabled;
    setState((prev) => ({ ...prev, saving: true, error: '' }));
    try {
      const data = await authFetch('/email-preferences', getToken(), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      setState((prev) => ({ ...prev, saving: false, enabled: data.enabled, available: data.deliveryAvailable !== false }));
    } catch (error) {
      setState((prev) => ({ ...prev, saving: false, error: error.message }));
    }
  };

  return (
    <Card title="E-mail notifications">
      {state.loading ? (
        <Spinner label="Loading preference…" />
      ) : (
        <div className="form">
          <label className="toggle-row">
            <input type="checkbox" checked={state.enabled} onChange={toggle} disabled={state.saving} />
            <span>
              E-mail me when someone comments on my review or updates a booklist I follow
              {email ? ` (sent to ${email})` : ''}.
            </span>
          </label>
          {!state.available && (
            <Alert tone="info">E-mail delivery is not set up on this server yet, so nothing will be sent for now.</Alert>
          )}
          <Alert>{state.error}</Alert>
        </div>
      )}
    </Card>
  );
};

export default EmailNotificationsCard;
