import { test } from "node:test";
import assert from "node:assert/strict";
import { workspaceRoot } from "../backend/config.js";
import { readFunnelRules } from "../backend/services/funnelRules.js";

test("the active playbook gives each stage only its own rules and the shared contract", async () => {
  const [reading, composition, review] = await Promise.all(
    (["reading", "composition", "review"] as const).map(phase => readFunnelRules(workspaceRoot, phase)),
  );
  for (const rules of [reading, composition, review]) {
    assert.match(rules, /A origem editorial é a captura do concorrente deste produto/);
    assert.match(rules, /decisão mais recente sobre o mesmo tema e âmbito/);
    assert.match(rules, /Uma escolha específica de um produto vale para esse produto/);
    assert.doesNotMatch(rules, /Rollora|Dentiva|Knipora|90 dias sempre|funnel-rules:/);
    assert.doesNotMatch(rules, /60 dias não vira 90|a página inteira é \*\*uma row\*\*|240 especialistas holandeses/);
  }
  assert.match(reading, /primeiro benefício/);
  assert.doesNotMatch(reading, /cadeias de containers vazios/);
  assert.match(composition, /cadeias de containers vazios/);
  assert.match(composition, /Ao usar o componente autorizado de reviews/);
  assert.match(composition, /A quantidade de comentários por si só não decide/);
  assert.doesNotMatch(composition, /revisão exata/);
  assert.match(review, /revisão exata/);
  assert.doesNotMatch(review, /primeiro benefício/);
});
