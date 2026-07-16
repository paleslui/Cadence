// modules/vocab/index.jsx — placeholder tile. The existing Lexicon app gets
// ported in here next increment (now with reliable native delivery + spaced
// repetition), demonstrating that a second module drops in with no skeleton change.
function Screen() {
  return (
    <div className="module">
      <p className="module-lede">
        The four-language word app will live here as a module — reusing the same
        scheduler for its daily word, so notifications are finally reliable.
      </p>
      <div className="card">
        <p className="hint">Coming next: port the word bank, add spaced repetition, wire the daily trigger into the shared core.</p>
      </div>
    </div>
  );
}

export default {
  id: 'vocab',
  title: 'Lexicon',
  tagline: 'Four advanced words a day, four languages',
  accent: '#5B84B1',
  glyph: 'book',
  comingSoon: true,
  summary: async () => ['Not yet ported'],
  Screen
};
