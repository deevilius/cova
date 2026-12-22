/**
 * The page that opens a pull request from `branch` into `base`: Bitbucket Cloud, Bitbucket Data Center (the
 * `/scm/` clone URLs and SSH on port 7999) and GitHub. `undefined` for a host it doesn't know.
 */
export function pullRequestUrl(remote: string, branch: string, base: string): string | undefined {
  const parsed = parseRemote(remote);
  if (!parsed) {
    return undefined;
  }
  const { host, segments } = parsed;
  const [owner, repo] = segments.slice(-2);
  if (!owner || !repo) {
    return undefined;
  }
  if (host === 'bitbucket.org') {
    return `https://bitbucket.org/${owner}/${repo}/pull-requests/new?${new URLSearchParams({ source: branch, dest: base })}`;
  }
  if (host === 'github.com') {
    return `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}?expand=1`;
  }
  // Bitbucket Data Center: https://host[/context]/scm/PROJ/repo.git or ssh://git@host:7999/proj/repo.git
  const scm = segments.indexOf('scm');
  const context = scm > 0 ? `/${segments.slice(0, scm).join('/')}` : '';
  if (scm >= 0 || parsed.ssh) {
    const query = `create&sourceBranch=${encodeURIComponent(`refs/heads/${branch}`)}&targetBranch=${encodeURIComponent(`refs/heads/${base}`)}`;
    return `https://${host}${context}/projects/${encodeURIComponent(owner.toUpperCase())}/repos/${encodeURIComponent(repo)}/pull-requests?${query}`;
  }
  return undefined;
}

function parseRemote(remote: string): { host: string; segments: string[]; ssh: boolean } | undefined {
  const trimmed = remote.trim().replace(/\.git$/, '');
  // scp-like: git@bitbucket.org:team/repo
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(trimmed);
  if (scp && !/^[a-z]+:\/\//i.test(trimmed)) {
    return { host: scp[1]!.toLowerCase(), segments: scp[2]!.split('/').filter(Boolean), ssh: true };
  }
  try {
    const url = new URL(trimmed);
    return {
      host: url.hostname.toLowerCase(),
      segments: url.pathname.split('/').filter(Boolean).map(decodeURIComponent),
      ssh: url.protocol === 'ssh:',
    };
  } catch {
    return undefined;
  }
}
