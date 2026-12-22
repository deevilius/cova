import { caseRule } from '@comdirect-qa/cova-core/rules';

/** Example of a rule of one project: a title says what the user can do, not what the page is made of. */
export const titleWithoutTechnique = caseRule<{ words: string[] }>({
  id: 'demo/title-without-technique',
  options: { words: ['button', 'field', 'click', 'page'] },
  describe: ({ words }) =>
    `The title says what the user can do or sees, without words for the technique (${words.join(', ')}).`,
  check: ({ title }, { words }) => {
    const word = words.find((entry) => title.toLowerCase().split(/\W+/).includes(entry));
    return word && `the title says "${word}" – write what the user can do or sees`;
  },
});
