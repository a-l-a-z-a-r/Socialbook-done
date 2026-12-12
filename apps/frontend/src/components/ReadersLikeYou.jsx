import { useEffect, useState } from 'react';
import { authFetch } from '../lib/api';
import BookCover from './BookCover';
import Icon from './Icon';
import { Alert, Badge, Card, EmptyState, Spinner } from './ui';

/**
 * Suggestions from the recommendations service (GET /api/suggestions):
 * books that readers who rate like you loved. Falls back to popular books
 * until you have rated something that others have rated too.
 */
const ReadersLikeYou = ({ getToken, navigate }) => {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    authFetch('/suggestions?limit=6', getToken())
      .then((data) => !cancelled && setState({ loading: false, error: '', data }))
      .catch((error) => !cancelled && setState({ loading: false, error: error.message, data: null }));
    return () => {
      cancelled = true;
    };
    // getToken reads a ref, so it does not need to be a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const { loading, error, data } = state;
  const suggestions = data?.suggestions ?? [];
  const collaborative = data?.strategy === 'collaborative';

  return (
    <Card
      title="Readers like you loved"
      eyebrow={collaborative ? `Based on ${data.basedOn.similarReaders} similar readers` : 'Popular on SocialBook'}
      padded={false}
      actions={
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setReloadKey((key) => key + 1)}>
          <Icon name="refresh" size={15} /> Refresh
        </button>
      }
    >
      {loading ? (
        <div className="card-pad">
          <Spinner label="Finding books for you…" />
        </div>
      ) : error ? (
        <div className="card-pad">
          <Alert>{error}</Alert>
        </div>
      ) : suggestions.length === 0 ? (
        <EmptyState icon="sparkle" title="No suggestions yet">
          Rate a few books and we will find readers with similar taste.
        </EmptyState>
      ) : (
        <ul className="rows">
          {suggestions.map((suggestion) => (
            <li key={suggestion.book}>
              <button
                className="row row-button"
                type="button"
                onClick={() => navigate(`/book/${encodeURIComponent(suggestion.book)}`)}
              >
                <BookCover title={suggestion.book} size="xs" />
                <span className="row-main">
                  <span className="row-title">{suggestion.book}</span>
                  <span className="row-meta">{suggestion.reason}</span>
                </span>
                {suggestion.genre && <Badge>{suggestion.genre}</Badge>}
                <span className="count" title="Predicted rating">
                  ★ {suggestion.predictedRating.toFixed(1)}
                </span>
                <Icon name="chevron" size={16} className="row-chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

export default ReadersLikeYou;
