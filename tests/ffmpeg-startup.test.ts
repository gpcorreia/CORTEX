import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";

test("Missing ffmpeg-static does not block the public API; conversion reports the missing dependency", () => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import Module from 'node:module';
    const load = Module._load;
    Module._load = function(id, ...args) {
      if (id === 'ffmpeg-static') {
        const error = new Error("Cannot find module 'ffmpeg-static'");
        error.code = 'MODULE_NOT_FOUND';
        throw error;
      }
      return load.call(this, id, ...args);
    };
    const { createApp } = await import('./backend/app.ts');
    const { config } = await import('./backend/config.ts');
    const server = createApp(config, async () => []).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
      const base = 'http://127.0.0.1:' + server.address().port;
      assert.equal((await fetch(base + '/api/product-research/health')).status, 200);
      const response = await fetch(base + '/api/product-research/candidates', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      assert.equal(response.status, 400);
      const { convertVideoToGif } = await import('./backend/tools/videos.ts');
      await assert.rejects(convertVideoToGif('unused.mp4', 'unused.gif'), /FFmpeg local não está instalado/);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  `], { encoding: "utf8", timeout: 30000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.error?.message || "Child process failed");
});
