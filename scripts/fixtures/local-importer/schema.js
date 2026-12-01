const HEADER = '#setcast-history';

/**
 * A tab-separated history export: a header line, then "seconds<TAB>artist<TAB>title" per play.
 * An artist may be empty.
 */
function parse(source) {
  const lines = source.text.split(/\r?\n/).slice(1);
  return lines.flatMap((line, index) => {
    if (!line.trim()) return [];
    const [seconds, artist, title] = line.split('\t');
    if (title === undefined) throw new Error(`line ${index + 2} has fewer than three columns`);
    const play = { at: Number(seconds), title };
    return [artist ? { ...play, artist } : play];
  });
}

export default {
  apiVersion: 1,
  importers: [
    {
      name: 'fixture-history',
      description: 'Tab-separated history export (#setcast-history)',
      test: (source) => source.text.startsWith(HEADER),
      parse,
    },
  ],
};
