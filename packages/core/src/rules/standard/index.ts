import { artefactRules } from './artefacts';
import { caseRules } from './case';
import { gherkinRules } from './gherkin';
import { libraryRules } from './library';
import { specRules } from './spec';

/** Every rule COVA brings along, by id. */
export const standardRules = {
  ...caseRules,
  ...gherkinRules,
  ...libraryRules,
  ...artefactRules,
  ...specRules,
};

export type StandardRuleId = keyof typeof standardRules;

/** The tags of tests COVA knows (`it('…', { tag: ['@smoke'] }, …)`). */
export const standardTags = ['@smoke', '@regression', '@destructive', '@a11y', '@prod-safe'];
