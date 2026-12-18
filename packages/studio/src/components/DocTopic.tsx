import { docPage, docPathOfTopic, slugOfPath } from '../docs/content';
import { navigate } from '../routes';

/** A `cova docs <topic>` hint as a link to the page in Studio – or as the command, if the page is not bundled. */
export function DocTopic({ topic }: { topic: string }) {
  const path = docPathOfTopic(topic);
  if (!path) {
    return <code>cova docs {topic}</code>;
  }
  return (
    <a
      href={path}
      onClick={(event) => {
        event.preventDefault();
        navigate(path);
      }}
    >
      {docPage(slugOfPath(path.split('#')[0]!))?.title ?? topic}
    </a>
  );
}
