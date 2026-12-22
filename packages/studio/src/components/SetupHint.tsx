import { useState } from 'react';

import { plural } from '../api';
import { navigate } from '../routes';
import { useFirstSteps } from '../useFirstSteps';

const HIDDEN = 'cova-studio:setup-hint-hidden';

/** One line on Home while first steps are open. Not everyone needs every connection, so it can be hidden. */
export function SetupHint() {
  const steps = useFirstSteps();
  const [hidden, setHidden] = useState(() => window.localStorage.getItem(HIDDEN) === '1');
  const open = steps.filter((step) => step.done === false).length;
  // wait for the slow checks, so the line doesn't count up while one looks at it
  if (hidden || open === 0 || steps.some((step) => step.id !== 'sync' && step.done === undefined)) {
    return null;
  }
  return (
    <div className="setup-hint">
      <strong>Setup not finished</strong>
      <span>{plural(open, 'step')} still open.</span>
      <button type="button" className="link" onClick={() => navigate('/start')}>
        Getting started
      </button>
      <button
        type="button"
        className="link quiet"
        aria-label="Hide the setup hint"
        onClick={() => {
          window.localStorage.setItem(HIDDEN, '1');
          setHidden(true);
        }}
      >
        Hide
      </button>
    </div>
  );
}
