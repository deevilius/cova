/** `ticket/QA-123` → `QA-123`; undefined for any other branch. */
export function ticketOf(branch: string | undefined): string | undefined {
  return branch?.startsWith('ticket/') ? branch.slice('ticket/'.length) : undefined;
}

/** Whether sync may work on `branch`: the tester's ticket branches and the personal fallback branch. */
export function isWorkBranch(branch: string): boolean {
  return branch.startsWith('ticket/') || branch.startsWith('tester/');
}

/** `Jäne Doe` → `jane-doe`: the name part of the personal branch. */
export function branchSlug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'tester'
  );
}

/** Conventional commit message of a sync: `docs(qa): …` for test artefacts, `test(<project>): …` otherwise. */
export function commitMessage(files: string[], reason?: string): string {
  const projects = [...new Set(files.map((file) => file.split('/')[1]).filter(Boolean))];
  const artefactsOnly = files.every((file) => /^projects\/[^/]+\/qa\//.test(file));
  const scope = artefactsOnly
    ? 'qa'
    : projects.length === 1
      ? projects[0]!.replace(/[^\w./,-]/g, '-')
      : 'tests';
  const subject = `${artefactsOnly ? 'docs' : 'test'}(${scope}): update ${projects.join(', ') || 'projects'} (${files.length} ${files.length === 1 ? 'file' : 'files'})`;
  const body = [
    ...(reason ? [`Synced by COVA Studio ${reason}.`, ''] : []),
    ...files.map((file) => `- ${file}`),
  ];
  return `${subject}\n\n${body.join('\n')}\n`;
}
