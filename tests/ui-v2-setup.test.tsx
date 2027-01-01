import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { originalCast } from "../server/characters";
import { resizeSeats, type Setup } from "../shared/lineup";
import { budgetQuotes } from "../server/request-budget";
import { SetupEditor } from "../client/src/MatchSetup";
import { MoonSetupView, type WizardProps } from "../client/src/ui-v2/MatchWizard";
import { boardLabel, rosterSummary, setupBudget, setupProblem, tablePosition } from "../client/src/ui-v2/setup";
import type { Config } from "../client/src/api";

const agents = [
  { id: "a", modelId: "model-a", brand: "glm" as const, label: "GLM", jsonMode: false },
  { id: "b", modelId: "model-b", brand: "custom" as const, label: "Model B", jsonMode: false },
];
const config: Config = {
  ready: true, model: "", agents, defaultBase: "", hasDefaultKey: false, priced: false, priceDate: null, rules: [], connections: [],
  requestBudgetDefaults: { calls: 120, tokens: 300000, unknown: 5 },
  budgetPrices: [{ agentId: "a", modelId: "model-a", price: { input: 2, output: 8 } }, { agentId: "b", modelId: "model-b", price: null }],
};
const makeDraft = (): Setup => ({ mode: "model", size: 12, board: "standard", winRule: "edge", rounds: 8, calls: 80,
  seats: resizeSeats([{ person: originalCast[0].id, model: "model-a" }], 12) });
const noop = () => {};
function render(step: 0 | 1 | 2, patch: Partial<WizardProps> = {}) {
  const draft = patch.draft ?? makeDraft();
  const cfg = patch.config === undefined ? config : patch.config;
  return renderToStaticMarkup(<MoonSetupView theme="day" people={originalCast} config={cfg} draft={draft}
    busy={false} problem={setupProblem(draft, cfg, originalCast)} notice="" presets={[]} name="" deleting={false}
    onUpdate={noop} onSeat={noop} onLoadPreset={noop} onName={noop} onToggleDelete={noop} onStore={noop}
    onApply={noop} onCancel={noop} onConfig={noop} step={step} onStep={noop} openModels={noop} {...patch} />);
}

test("V2 initial wizard has one board dropdown, all win rules, real counts and no start button; legacy still mounts", () => {
  const html = render(0);
  assert.match(html, /aria-current="step"/);
  assert.match(html, /aria-label="人数与板型"/);
  assert.doesNotMatch(html, /type="radio"/);
  assert.match(html, /人数优势/);
  assert.match(html, /屠边/);
  assert.match(html, /屠城/);
  assert.match(html, /4 狼 \/ 4 神 \/ 4 民/);
  assert.match(html, /\/cards\/fool.webp/);
  assert.match(html, /下一步：安排阵容/);
  assert.doesNotMatch(html, /开始 AI 观战/);
  const p = { initial: makeDraft(), config, busy: false, people: originalCast, onApply: noop };
  assert.match(renderToStaticMarkup(<SetupEditor {...p} moonTheme="night" onCancel={noop} />), /新版对局配置中心/);
  assert.match(renderToStaticMarkup(<SetupEditor {...p} />), /match-advanced/);
});

test("the selection shows the authoritative role compositions for all four boards and supports smaller tables", () => {
  const draft = makeDraft();
  for (const [size, board, summary] of [[6,"standard","2 狼 / 2 神 / 2 民"],[9,"standard","3 狼 / 3 神 / 3 民"],[12,"standard","4 狼 / 4 神 / 4 民"],[12,"wolfKing","4 狼 / 4 神 / 4 民"]] as const) {
    const changed = {...draft, size, board, seats: resizeSeats(draft.seats,size)};
    assert.equal(rosterSummary(changed), summary);
    assert.match(boardLabel(changed), new RegExp(String(size)));
    const html = render(0, { draft: changed });
    assert.equal(html.match(/class="moon-seat-number"/g)?.length, size);
    if (board === "wolfKing") assert.match(html, /\/cards\/wolfKing.webp/);
    for (let i=0;i<size;i++) {
      const {x,y} = tablePosition(i,size);
      assert.ok(x>=0&&x<=100&&y>=0&&y<=100);
    }
  }
});

test("lineup is a genuine 12-seat preview, with no fabricated names or model bindings in random seats", () => {
  const html = render(1, {theme:"night"});
  assert.match(html, /\/stage\/night.webp/);
  assert.equal(html.match(/号人物"/g)?.length,12);
  assert.equal(html.match(/号模型"/g)?.length,12);
  assert.equal(html.match(/class="moon-seat-number"/g)?.length,12);
  assert.match(html, /1\/12 已指定人物/);
  assert.match(html, /1\/12 已绑定模型/);
  assert.match(html, /11 席将在开局随机选人/);
  assert.match(html, /恢复全随机/);
  assert.match(render(1,{draft:{...makeDraft(),seats:resizeSeats([],12)}}),/当前全部随机/);
  assert.match(html, /管理模型/);
  assert.doesNotMatch(html, /开始 AI 观战/);
  const draft = makeDraft(); draft.mode = "demo"; draft.seats = resizeSeats(draft.seats,12,true);
  assert.doesNotMatch(render(1,{draft}), /号模型"/);
});

test("budget exposes actual verified price rows and dormant/active circuit breaker, not hypothetical costs", () => {
  const draft = makeDraft();
  assert.equal(setupBudget(draft,config).amount,undefined);
  assert.equal(setupBudget(draft,config).tokens,300000);
  const html = render(2,{draft});
  assert.match(html, /单价待核验/);
  assert.match(html, /已核验/);
  assert.match(html, /待核验/);
  assert.match(html, /未设置金额上限/);
  assert.match(html, /实际费用以服务商账单为准/);
  assert.match(html,/开始 AI 观战/);
  assert.doesNotMatch(html,/disabled=""[^>]*>开始 AI 观战/);
  draft.maxCny=2;
  assert.match(setupBudget(draft,config).priceProblem, /请先核验/);
  assert.match(render(2,{draft}),/disabled=""[^>]*>开始 AI 观战/);
  draft.seats.forEach(s => {s.model="model-a";});
  const verified=setupBudget(draft,config);
  assert.equal(verified.rows.length,1);
  assert.equal(verified.unknown,false);
  assert.equal(verified.priceProblem,"");
  assert.doesNotMatch(render(2,{draft}),/disabled=""[^>]*>开始 AI 观战/);
  assert.match(render(2,{draft}),/金额保护上限 ¥2/);
  const defaults = { ...config, requestBudgetDefaults: { ...config.requestBudgetDefaults!, costMicros: 1_000_000 } };
  draft.maxCny=undefined;
  assert.equal(setupBudget(draft,defaults).amount,1);
});

test("invalid configuration, stale model, duplication and busy state prevent final submission in V2", () => {
  const draft=makeDraft();
  for (const invalid of [
    {...draft, rounds:0}, {...draft, calls:201}, {...draft, maxTokens:300001},
    {...draft, seats:resizeSeats([{ person:"gone", model:"" }],12)},
    {...draft, seats:resizeSeats([{ person:originalCast[0].id,model:"" },{ person:originalCast[0].id,model:"" }],12)},
    {...draft, seats:resizeSeats([{ person:"",model:"gone" }],12)}
  ]) {
    assert.ok(setupProblem(invalid,config,originalCast));
    assert.match(render(2,{draft:invalid}),/disabled=""[^>]*>开始 AI 观战/);
  }
  assert.match(render(2,{config:{...config,ready:false}}),/disabled=""[^>]*>开始 AI 观战/);
  assert.match(render(2,{busy:true}),/disabled=""[^>]*>正在入席/);
  const demo={...draft,mode:"demo" as const,seats:resizeSeats(draft.seats,12,true),maxCny:1};
  const html=render(2,{draft:demo,config:null});
  assert.match(html,/演示局不调用外部模型/);
  assert.doesNotMatch(html,/单价待核验/);
  assert.match(html,/开始免费演示/);
  assert.doesNotMatch(html,/disabled=""[^>]*>开始免费演示/);
});

test("public budget quotes use exact connection/model identity and fail closed without exposing raw env", () => {
  const env = { MODEL_API_KEY:"secret", MODEL_BUDGET_PRICES:JSON.stringify([
    {agentId:"a",modelId:"model-a",currency:"CNY",verifiedDate:"2026-12-31",input:2,output:8},
    {agentId:"wrong-connection",modelId:"model-b",currency:"CNY",verifiedDate:"2026-12-31",input:3,output:9}
  ]) };
  const result=budgetQuotes(agents,env);
  assert.deepEqual(result,[{agentId:"a",modelId:"model-a",price:{input:2,output:8}},{agentId:"b",modelId:"model-b",price:null}]);
  assert.doesNotMatch(JSON.stringify(result),/secret|wrong-connection/);
  assert.ok(budgetQuotes(agents,{ MODEL_BUDGET_PRICES:"invalid" }).every(q=>q.price===null));
});

test("disabled confirmation explains exact monetary ceiling and missing quotes, offers repair rather than removing protections",()=>{
  const draft=makeDraft();
  draft.maxCny=2;
  const html=render(2,{draft,onRefreshPricing:noop});
  assert.match(html,/暂不能开演/);
  assert.match(html,/当前金额上限 ¥2（本局设置）/);
  assert.match(html,/未核价：Model B/);
  assert.match(html,/刷新核价状态/);
  assert.match(html,/检查阵容/);
  assert.match(html,/aria-describedby="moon-setup-blocker-reason"/);
  assert.match(html,/disabled=""[^>]*>开始 AI 观战/);
  const oldServer={...config,budgetPrices:undefined};
  assert.match(render(2,{draft,config:oldServer}),/当前接口未提供核价数据/);
  const inherited={...config,requestBudgetDefaults:{...config.requestBudgetDefaults!,costMicros:1000000}};
  draft.maxCny=undefined;
  assert.match(render(2,{draft,config:inherited}),/当前金额上限 ¥1（服务端默认）/);
  assert.doesNotMatch(render(2,{draft}),/暂不能开演/);
  draft.seats[0].model="gone";
  assert.match(render(2,{draft}),/1 号席的人物或模型已失效/);
  draft.seats[0].model="model-a";draft.calls=0;
  assert.match(render(2,{draft}),/请求上限须为 1–200 的整数/);
});
