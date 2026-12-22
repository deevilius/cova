import type { LibraryInfo } from '../api';

/** The options of a capability select, grouped by domain – optionally of one domain only. */
export function CapabilityOptions({ library, domain }: { library: LibraryInfo; domain?: string }) {
  return library.domains
    .filter(({ name }) => !domain || name === domain)
    .map(({ name, title }) => (
      <optgroup key={name} label={title}>
        {library.capabilities
          .filter((capability) => capability.domain === name)
          .map((capability) => (
            <option key={capability.name} value={capability.name}>
              {capability.title}
            </option>
          ))}
      </optgroup>
    ));
}
