// Tiny local web server for the UI (no internet needed).
// It also simulates each hospital's API and the shared storage, as separate addresses.
// Run with:  node scripts/serve.js   then open http://localhost:3000
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = 3000;
const UI_DIR = path.resolve("ui");
const ETHERS = path.resolve("node_modules/ethers/dist/ethers.min.js"); // library to talk to the blockchain
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };

// Simulated APIs: each one reads a SEPARATE data source
const APIS = {
  "/api/hospital-a/records":              "ui/data/hospital-a.json",     // Hospital A's own system
  "/api/hospital-b/records":              "ui/data/hospital-b.json",     // Hospital B's own system
  "/api/shared-storage/emergency-summary": "ui/data/shared-storage.json", // shared emergency storage
};

function send(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    // no-store: always read the latest data (needed for the tamper demo)
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "text/plain", "Cache-Control": "no-store" });
    res.end(data);
  });
}

http.createServer((req, res) => {
  let url = req.url.split("?")[0];

  if (APIS[url]) {
    console.log(`API call -> ${url}`);   // shows in the terminal which hospital was contacted
    return send(res, path.resolve(APIS[url]));
  }
  if (url === "/ethers.js") return send(res, ETHERS);
  if (url === "/") url = "/index.html";

  const file = path.join(UI_DIR, path.normalize(url));
  if (!file.startsWith(UI_DIR) || file.includes(`${path.sep}data${path.sep}`)) {  // data only via the APIs
    res.writeHead(403); return res.end();
  }
  send(res, file);
}).listen(PORT, () => console.log(`UI running at http://localhost:${PORT}`));
