import { useState } from 'react';

import { useAction } from '../../action';
import { api } from '../../api';
import { navigate } from '../../routes';

/** Starts a chat about the ticket with an agent and goes to it. */
export function useStartChat(ticket: string) {
  const { busy, error, run } = useAction();
  const start = (body: Parameters<typeof api.startChat>[0]) =>
    run(async () => {
      await api.startChat({ ...body, ticket });
      navigate('/ai');
    });
  return { busy, error, start };
}

/** A selection of ids behind check boxes. */
export function useSelection(initial: () => Iterable<string> = () => []) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(initial()));
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) {
      next.add(id);
    }
    setChosen(next);
  };
  return { chosen, toggle, clear: () => setChosen(new Set()) };
}
