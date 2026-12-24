# The card tables

One React app with two Euchre-family games against three bots:

- [Pfeffer](src/pfeffer/README.md)
- [Five Hundred](src/five-hundred/README.md)

You pick a game, and can leave it and carry on later: each one's game in progress is kept
on your device. The app opens on the game you had open last.

```sh
npm install
npm run dev      # play at http://localhost:5173
npm test         # both games' tests
npm run build    # one self-contained dist/index.html
```

| Path | Contents |
|---|---|
| `src/App.tsx` | The game picker. A new game is added here |
| `src/table.tsx`, `src/index.css` | What both tables share: cards, seats, scoreboard, log |
| `src/saved.ts` | Games in progress |
| `src/pfeffer/`, `src/five-hundred/` | Each game's rules, bots and controls |
| `solver/`, `match.ts` | Five Hundred's solver, and the match that measures its bots |
