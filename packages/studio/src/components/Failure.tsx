import { missingConnection } from '../api';
import { navigate } from '../routes';
import { StartPractice } from './PracticeMode';

const TITLES: Record<string, string> = {
  jira: 'Jira',
  octane: 'Octane',
  jenkins: 'Jenkins',
  confluence: 'Confluence',
};

/** Leads to the card of a service on the Connections screen. */
export function ConnectButton({ service, className = 'primary' }: { service: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => navigate(`/connections?service=${service}`)}>
      Connect {TITLES[service] ?? service}
    </button>
  );
}

/** Why something failed – and when a service is not connected yet, the way to connect it instead of an error. */
export function Failure({ error }: { error: Error }) {
  const service = missingConnection(error);
  return service ? (
    <div className="notice">
      <p>{error.message}</p>
      <ConnectButton service={service} /> <StartPractice />
    </div>
  ) : (
    <p className="error">{error.message}</p>
  );
}
