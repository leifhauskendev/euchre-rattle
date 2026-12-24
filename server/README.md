# Pfeffer game server

Serves the app and plays Pfeffer's three bots with the Rattle engine, over a WebSocket. Five
Hundred is in the app too, and doesn't use the server.
The browser only ever gets its own hand; the other hands reach it face down.

| File | Contents |
|---|---|
| `index.ts` | The HTTP and WebSocket server, and one game per connection |
| `engine.ts` | Runs the engine's command line and asks it questions |
| `bots.ts` | Bot moves from the engine: `bidvalue` for bids and trump, `choose` for play |
| `test/` | A stand-in engine and a test that plays whole games over the WebSocket |

The bots track which suits each seat has shown it's out of, and pass them to `choose`.
Early in a hand they look at fewer sample deals, since each takes longest to solve
there: 40 at the first trick, 120 in the middle, 400 near the end. If the engine is
missing or an answer isn't usable, a bot falls back to the rule-of-thumb move, so a
game never stalls.

## Running it on Windows, with WSL

1. In PowerShell as administrator, run `wsl --install`, restart, and finish setting up
   Ubuntu when it opens.
2. In Ubuntu, install Git and a current Node.js:

   ```sh
   sudo apt update && sudo apt install -y git curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   ```

3. Get the code, and the engine you copied from the build server:

   ```sh
   git clone https://github.com/leifhauskendev/euchre-rattle.git
   cp /mnt/c/Users/leifh/cli ~/cli && chmod +x ~/cli
   ```

4. Build the table and start the server:

   ```sh
   cd ~/euchre-rattle/app && npm install && npm run build
   cd ../server && npm install && npm start
   ```

5. Open http://localhost:8080 in your Windows browser and pick Pfeffer. The line under the log says
   which bots you're playing against.

`PFEFFER_ENGINE` sets where the engine is (by default `~/cli`), and `PORT` the port.

## Testing

`npm test` plays two whole games as seat 0 against a stand-in engine, and checks that
the server never shows the browser a hidden hand.
