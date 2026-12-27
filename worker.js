// Reads the contract on a second thread, so the picture never stutters while the model works.
import { Reader } from "./reader.js";
const ready = Reader.load();
onmessage = async ({ data }) => {
  const reader = await ready, t = performance.now(); let told = 0;
  const chances = data.map((text, i) => { const p = reader.read(text); if (performance.now() - told > 60) { told = performance.now(); postMessage({ done: i + 1 }); } return p; });
  postMessage({ chances, ms: performance.now() - t });
};
