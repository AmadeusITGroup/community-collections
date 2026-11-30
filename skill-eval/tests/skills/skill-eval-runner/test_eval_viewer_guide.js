"use strict";

/* Tests for the report's Guide tab: it teaches evals with the report's own
   data (one real case, the run's numbers, the per-case shares) and falls back
   to generic copy when the data is missing. Run: node <this file>. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const scriptsRoot = "skill-eval/skills/skill-eval-runner/eval-viewer/src/scripts/";

function makeContext(data) {
  const context = {
    D: data,
    state: { activePage: "guide", activeIteration: data.served_iteration || 1 },
    $main: { innerHTML: "" },
    $sidebar: { innerHTML: "" },
    window: { __EV: {} },
    sidebarBindings: 0,
    bindSidebarLinks: function () { context.sidebarBindings += 1; },
    /* Same output as the viewer's DOM-based esc() for text content. */
    esc: function (value) {
      return value ? String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : "";
    },
  };
  vm.createContext(context);
  const filename = scriptsRoot + "20-tabs/guide.js";
  vm.runInContext(fs.readFileSync(filename, "utf8"), context, { filename });
  return context;
}

function run(evalId, variant, checks, extra) {
  return Object.assign({
    eval_id: evalId,
    eval_name: "case-" + evalId,
    variant: variant,
    prompt: "Prompt <" + evalId + ">",
    expectations: checks.map(function (c) { return c[0]; }),
    grading: {
      expectations: checks.map(function (c) { return { text: c[0], passed: c[1] }; }),
      summary: { passed: checks.filter(function (c) { return c[1]; }).length, total: checks.length },
    },
  }, extra || {});
}

const checksWith = [["Names the N+1 calls", true], ["Says <what> to fix first", true], ["Gives a number", true]];
const checksWithout = [["Names the N+1 calls", false], ["Says <what> to fix first", true], ["Gives a number", false]];
const comparison = { assignment: { A: "without_skill", B: "current_skill" }, winner: "B", rubric: { A: { overall_score: 6.1 }, B: { overall_score: 9.2 } } };

function fullData() {
  return {
    served_iteration: 2,
    iterations: [
      { iteration: 1, comparison_mode: "baseline", per_eval: [] },
      {
        iteration: 2, comparison_mode: "regression",
        per_eval: [
          { eval_id: 1, eval_name: "case-1", current_skill_pass_rate: 1.0, without_skill_pass_rate: 0.4 },
          { eval_id: 2, eval_name: "case-2", current_skill_pass_rate: 0.75, without_skill_pass_rate: 0.75 },
        ],
        run_summary: { current_skill: { pass_rate: { mean: 0.875 } }, without_skill: { pass_rate: { mean: 0.575 } } },
      },
    ],
    skill_name: "green-<code>-skill",
    iteration_benchmarks: { "1": { metadata: { skill_version: "0.1.0" } }, "2": { metadata: { skill_version: "0.2.0", baseline_iteration: 1 } } },
    iteration_runs: {
      "1": [
        run(2, "current_skill", [["Other check", true]]),
        run(2, "without_skill", [["Other check", true]]),
        run(1, "without_skill", checksWithout),
        run(1, "current_skill", checksWith, { comparison: comparison }),
      ],
      "2": [run(1, "current_skill", checksWith), run(2, "current_skill", [["Other check", true]])],
    },
  };
}

function testExampleIsTheFirstCaseOfTheFirstRoundWithBothAnswers() {
  const ctx = makeContext(fullData());
  const m = ctx.buildGuideModel(ctx.D);
  assert.equal(m.example.caseId, 1);
  assert.equal(m.example.round, 1);
  assert.equal(m.example.version, "0.1.0");
  assert.equal(m.example.withMet, 3);
  assert.equal(m.example.withoutMet, 1);
  assert.equal(m.example.total, 3);
  assert.equal(m.example.totalCases, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(m.example.checks)), [
    { text: "Names the N+1 calls", withMet: true, withoutMet: false },
    { text: "Says <what> to fix first", withMet: true, withoutMet: true },
    { text: "Gives a number", withMet: true, withoutMet: false },
  ]);
}

function testVerdictFollowsTheBlindAssignment() {
  const ctx = makeContext(fullData());
  const v = ctx.buildGuideModel(ctx.D).example.verdict;
  assert.equal(v.preferred, "with");
  assert.equal(v.withScore, 9.2);
  assert.equal(v.withoutScore, 6.1);
}

function testCountsAndRounds() {
  const ctx = makeContext(fullData());
  const m = ctx.buildGuideModel(ctx.D);
  assert.deepEqual(JSON.parse(JSON.stringify(m.counts)), { cases: 2, answers: 4, checks: 8, comparisons: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(m.rounds)), [
    { iteration: 1, version: "0.1.0", mode: "baseline", baseline: null },
    { iteration: 2, version: "0.2.0", mode: "regression", baseline: 1 },
  ]);
}

function testPerCaseSharesComeFromTheServedRound() {
  const ctx = makeContext(fullData());
  const p = ctx.buildGuideModel(ctx.D).perCase;
  assert.equal(p.round, 2);
  assert.equal(p.rows.length, 2);
  assert.equal(p.meanWith, 0.875);
  assert.equal(p.meanWithout, 0.575);
}

function testModelWithoutDataIsEmptyButSafe() {
  const ctx = makeContext({ served_iteration: 1 });
  const m = ctx.buildGuideModel(ctx.D);
  assert.equal(m.example, null);
  assert.equal(m.counts, null);
  assert.equal(m.perCase, null);
  assert.equal(m.rounds.length, 0);
}

function render(data) {
  const ctx = makeContext(data);
  ctx.renderGuidePage();
  return ctx;
}

function testGuideTeachesWithTheRealCase() {
  const html = render(fullData()).$main.innerHTML;
  assert.ok(html.includes("Prompt &lt;1&gt;"), "the real request, escaped");
  assert.ok(html.includes("Says &lt;what&gt; to fix first"), "the real checks, escaped");
  assert.ok(!html.includes("Prompt <1>"));
  assert.ok(html.includes("3 of 3"), "checks met with the skill");
  assert.ok(html.includes("1 of 3"), "checks met without the skill");
  assert.ok(html.includes("preferred the answer with the skill"));
  assert.equal((html.match(/class="g-mark g-yes"/g) || []).length, 4);
  assert.equal((html.match(/class="g-mark g-no"/g) || []).length, 2);
}

function testGuideShowsTheRunAndItsRounds() {
  const html = render(fullData()).$main.innerHTML;
  ["2 cases", "4 answers", "8 checks graded", "1 blind comparison"].forEach(function (s) {
    assert.ok(html.includes(s), "missing count: " + s);
  });
  assert.ok(html.includes("Iteration 1") && html.includes("v0.1.0") && html.includes("Iteration 2") && html.includes("v0.2.0"));
  assert.ok(html.includes("Iterations bar at the top"));
}

function testGuideSaysIterationLikeTheRestOfTheReport() {
  const text = render(fullData()).$main.innerHTML.replace(/<[^>]+>/g, " ");
  assert.ok(!/\brounds?\b/i.test(text), "the report calls them iterations: " + (text.match(/.{30}\brounds?\b.{30}/i) || [""])[0]);
}

function testStepMarkersSitOnWhatTheyDescribe() {
  const html = render(fullData()).$main.innerHTML;
  assert.ok(/<th class="g-th-step">\s*<span class="g-step">2<\/span>\s*The checks, written before the run/.test(html), "step 2 heads the Check column");
  assert.ok(/<th class="g-th-step" colspan="2">\s*<span class="g-step">3<\/span>\s*Marked by a grader model/.test(html), "step 3 heads the two mark columns");
  assert.ok(!html.includes("g-step-inline"), "all step markers have the same size");
}

function testGuideShowsHowTheAverageIsMade() {
  const html = render(fullData()).$main.innerHTML;
  assert.equal((html.match(/class="g-ex-row"/g) || []).length, 3, "a worked example with three cases, not every case");
  assert.ok(html.includes("68%") && html.includes("64%"), "average of shares vs pooled checks");
  assert.ok(html.includes("88%"), "this report's mean with the skill, rounded");
  assert.ok(html.includes("58%"), "this report's mean without the skill, rounded");
  assert.ok(html.includes("+30 points"));
  assert.ok(/data-goto-sec="per-eval">Per-Eval Scorecard/.test(html.slice(html.indexOf('id="sec-guide-numbers"'))), "links to every case");
  assert.ok(!html.includes('class="g-dot g-with"'), "no per-case chart in the guide");
}

function testGuideLinksIntoEveryTab() {
  const html = render(fullData()).$main.innerHTML;
  ["progression", "benchmark", "review"].forEach(function (page) {
    assert.ok(html.includes('data-goto-page="' + page + '"'), "no link into " + page);
  });
  ["trend", "heatmap", "headline", "per-eval", "expectations", "ab-comparison"].forEach(function (sec) {
    assert.ok(html.includes('data-goto-sec="' + sec + '"'), "no link to section " + sec);
  });
}

function testGuideExplainsTheColours() {
  const html = render(fullData()).$main.innerHTML;
  const hero = html.slice(html.indexOf('class="g-hero"'), html.indexOf("</header>"));
  assert.ok(!hero.includes("g-legend") && !hero.includes("Baseline"), "no colour key before the reader knows the terms");
  const charts = html.slice(html.indexOf('id="sec-guide-charts"'));
  assert.ok(charts.includes("<b>Current</b>") && charts.includes("<b>Baseline</b>") && charts.includes("<b>Previous</b>"), "colours explained in Reading the charts");
}

function testGuideWithoutDataStillRenders() {
  const ctx = render({ served_iteration: 1 });
  const html = ctx.$main.innerHTML;
  ["The basics", "One real case, step by step", "How this report was made", "Find your way", "Reading the charts", "Reading the numbers", "Glossary"].forEach(function (h) {
    assert.ok(html.includes(h), "missing part: " + h);
  });
  assert.ok(!html.includes("NaN") && !html.includes("undefined"));
}

function testSidebarListsThePartsAndBindsLinks() {
  const ctx = render(fullData());
  ["sec-guide-basics", "sec-guide-case", "sec-guide-how", "sec-guide-tabs", "sec-guide-charts", "sec-guide-numbers", "sec-guide-glossary"].forEach(function (id) {
    assert.ok(ctx.$main.innerHTML.includes('id="' + id + '"'), "missing anchor " + id);
    assert.ok(ctx.$sidebar.innerHTML.includes('href="#' + id + '"'), "missing sidebar link " + id);
  });
  assert.equal(ctx.sidebarBindings, 1);
}

function testNoviceReviewFixes() {
  const html = render(fullData()).$main.innerHTML;
  assert.ok(html.includes("This report tests green-&lt;code&gt;-skill."), "names the skill, escaped");
  assert.ok(html.includes("its answers without the skill are reused from iteration 1"), "says where reused answers come from");
  assert.ok(html.includes("out of 10"), "judge scale");
  assert.ok(html.includes("overall quality, not the checks"), "judge score is not the checks");
  assert.ok(html.includes("each repeat has its own report"), "this report is one trial");
  assert.ok(html.includes("does not mean that anything got worse"), "regression mode is not a loss");
}

function testBasicsHaveOneBoxPerConcept() {
  const html = render(fullData()).$main.innerHTML;
  ["What is a skill?", "What is an eval?", "What is a check?"].forEach(function (q) {
    assert.ok(html.includes("<h3>" + q + "</h3>"), "missing box: " + q);
  });
  assert.equal((html.match(/class="g-concept"/g) || []).length, 3);
}

function testChartsPartExplainsTheReportsOwnNames() {
  const html = render({ served_iteration: 1 }).$main.innerHTML;
  ["Current", "Baseline", "Previous"].forEach(function (n) {
    assert.ok(html.includes("<b>" + n + "</b>"), "chart name not explained: " + n);
  });
  ["Radar", "Dot and line", "Heatmap", "Trend"].forEach(function (c) {
    assert.ok(html.includes(c), "chart not explained: " + c);
  });
  ["quality-scores", "heatmap", "trend"].forEach(function (sec) {
    assert.ok(html.includes('data-goto-sec="' + sec + '"'), "no link to the chart: " + sec);
  });
  assert.ok(html.includes("lowest to the highest case"), "whiskers explained");
}

function testBlockDescriptionsAreSentences() {
  const html = render({ served_iteration: 1 }).$main.innerHTML;
  const descs = (html.match(/<button type="button" class="g-link"[^>]*>[^<]+<\/button><span>([^<]+)<\/span>/g) || [])
    .map(function (m) { return m.replace(/.*<span>/, "").replace("</span>", ""); });
  assert.equal(descs.length, 16, "every block has a description");
  descs.forEach(function (d) { assert.ok(/^[A-Z].*\.$/.test(d) && d.split(" ").length >= 6, "too terse: " + d); });
}

function testBasicsExplainScriptsAndProgressiveDisclosure() {
  const html = render(fullData()).$main.innerHTML;
  assert.ok(html.includes("scripts"), "skills can include scripts");
  assert.ok(html.includes("progressive disclosure"), "names the principle");
  assert.equal((html.match(/class="g-layer"/g) || []).length, 3, "three layers: description, instructions, notes and scripts");
  assert.ok(html.includes("A test for an AI assistant"));
  assert.ok(html.includes("or an <b>expectation</b>, the word this report uses"), "bridges check, assertion and expectation");
}

function testIndustryTermsAreBridged() {
  const html = render(fullData()).$main.innerHTML;
  assert.ok(html.includes("<b>test case</b>") && html.includes("<b>eval suite</b>"), "eval box names test case and suite");
  assert.ok(html.includes("Also called an <b>assertion</b>"), "check box names the industry term");
  const gloss = html.slice(html.indexOf('class="g-gloss"'));
  [["Check", "assertion or expectation"], ["Case", "test case"], ["Grader", "scorer"], ["Comparator", "LLM-as-a-judge"], ["AI assistant", "agent"], ["Trial", "repetition"], ["Harness", "agent harness"]]
    .forEach(function (t) {
      const at = gloss.indexOf("<dt>" + t[0] + "</dt>");
      assert.ok(at >= 0, "glossary term missing: " + t[0]);
      const entry = gloss.slice(at, gloss.indexOf("</div>", at));
      assert.ok(entry.includes("Also called") && entry.includes(t[1]), "no industry name for " + t[0] + ": " + entry);
    });
  assert.ok(gloss.includes("to catch anything that got worse"), "regression mode, industry meaning");
}

testExampleIsTheFirstCaseOfTheFirstRoundWithBothAnswers();
testNoviceReviewFixes();
testBasicsExplainScriptsAndProgressiveDisclosure();
testIndustryTermsAreBridged();
testBasicsHaveOneBoxPerConcept();
testChartsPartExplainsTheReportsOwnNames();
testBlockDescriptionsAreSentences();
testVerdictFollowsTheBlindAssignment();
testCountsAndRounds();
testPerCaseSharesComeFromTheServedRound();
testModelWithoutDataIsEmptyButSafe();
testGuideTeachesWithTheRealCase();
testGuideShowsTheRunAndItsRounds();
testGuideSaysIterationLikeTheRestOfTheReport();
testStepMarkersSitOnWhatTheyDescribe();
testGuideShowsHowTheAverageIsMade();
testGuideLinksIntoEveryTab();
testGuideExplainsTheColours();
testGuideWithoutDataStillRenders();
testSidebarListsThePartsAndBindsLinks();

console.log("PASS: eval-viewer guide tab");
