import { createContext, useContext } from 'react';

/**
 * Set by the cova app around a question or view it shows inside its content area: the view then never ends the
 * Ink app, and takes keys only while `active` (the content area has the focus).
 */
export const EmbeddedContext = createContext<{ active: boolean } | undefined>(undefined);

export const useEmbedded = () => useContext(EmbeddedContext);

/** Whether a question takes keys: while it is open and, inside the app, while the content area has the focus. */
export function useQuestionActive(open: boolean): boolean {
  const embedded = useEmbedded();
  return open && (embedded?.active ?? true);
}
