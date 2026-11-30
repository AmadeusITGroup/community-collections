/* Guide tab — teaches evals to readers who have never seen one, with this
   report's own data: one real case (the request, its checks, both answers
   and the blind verdict), the run's numbers and iterations, a map of the other
   tabs with links into them, and how the share of checks met is averaged.
   Every data-driven part falls back to generic copy when data is missing. */

var GUIDE_PROMPT_MAX = 280;

function guideChecksOf(run){
  return (run && run.grading && run.grading.expectations) || [];
}

function guideVersion(data, iteration){
  var bench = data.iteration_benchmarks && data.iteration_benchmarks[String(iteration)];
  return (bench && bench.metadata && bench.metadata.skill_version) || null;
}

function guideVerdict(comparison){
  if(!comparison || !comparison.assignment) return null;
  var a = comparison.assignment;
  var withSlot = a.A === "current_skill" ? "A" : (a.B === "current_skill" ? "B" : null);
  var withoutSlot = a.A === "without_skill" ? "A" : (a.B === "without_skill" ? "B" : null);
  if(!withSlot || !withoutSlot) return null;
  var score = function(slot){
    var r = comparison.rubric && comparison.rubric[slot];
    return r && typeof r.overall_score === "number" ? r.overall_score : null;
  };
  var preferred = comparison.winner === withSlot ? "with" : (comparison.winner === withoutSlot ? "without" : "tie");
  return { preferred: preferred, withScore: score(withSlot), withoutScore: score(withoutSlot) };
}

/* Everything the guide shows, computed from the embedded data. */
function buildGuideModel(data){
  data = data || {};
  var model = { skillName: data.skill_name || null, example: null, counts: null, rounds: [], perCase: null };
  var iters = Object.keys(data.iteration_runs || {}).map(Number).filter(function(n){ return isFinite(n); })
    .sort(function(a, b){ return a - b; });

  for(var k = 0; k < iters.length && !model.example; k++){
    var runs = data.iteration_runs[String(iters[k])] || [];
    var byCase = {};
    runs.forEach(function(r){ var id = String(r.eval_id); (byCase[id] = byCase[id] || {})[r.variant] = r; });
    var ids = Object.keys(byCase).sort(function(a, b){ return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
    for(var j = 0; j < ids.length; j++){
      var w = byCase[ids[j]].current_skill, wo = byCase[ids[j]].without_skill;
      if(!w || !wo || !w.prompt || !guideChecksOf(w).length || !guideChecksOf(wo).length) continue;
      var woChecks = guideChecksOf(wo);
      var woByText = {};
      woChecks.forEach(function(c){ woByText[c.text] = c; });
      var checks = guideChecksOf(w).map(function(c, i){
        var other = woByText[c.text] || woChecks[i] || null;
        return { text: String(c.text || ""), withMet: c.passed === true, withoutMet: other ? other.passed === true : null };
      });
      var prompt = String(w.prompt);
      if(prompt.length > GUIDE_PROMPT_MAX) prompt = prompt.slice(0, GUIDE_PROMPT_MAX) + "…";
      model.example = {
        round: iters[k], version: guideVersion(data, iters[k]), caseId: w.eval_id, name: w.eval_name || "",
        prompt: prompt, checks: checks,
        withMet: checks.filter(function(c){ return c.withMet; }).length,
        withoutMet: woChecks.filter(function(c){ return c.passed === true; }).length,
        total: checks.length, totalCases: ids.length,
        verdict: guideVerdict(w.comparison || wo.comparison)
      };
      model.counts = {
        cases: ids.length,
        answers: runs.length,
        checks: runs.reduce(function(n, r){
          var s = r.grading && r.grading.summary;
          return n + ((s && typeof s.total === "number") ? s.total : guideChecksOf(r).length);
        }, 0),
        comparisons: ids.filter(function(id){
          var pair = byCase[id];
          return Object.keys(pair).some(function(v){ return pair[v] && pair[v].comparison; });
        }).length
      };
      break;
    }
  }

  var its = (data.iterations || []).slice().sort(function(a, b){ return a.iteration - b.iteration; });
  model.rounds = its.map(function(it){
    var bench = data.iteration_benchmarks && data.iteration_benchmarks[String(it.iteration)];
    var base = bench && bench.metadata && bench.metadata.baseline_iteration;
    return { iteration: it.iteration, version: guideVersion(data, it.iteration), mode: it.comparison_mode || "baseline",
      baseline: (it.comparison_mode === "regression" && typeof base === "number") ? base : null };
  });

  var served = its.filter(function(it){ return it.iteration === data.served_iteration; })[0] || its[its.length - 1];
  if(served){
    var rows = (served.per_eval || []).filter(function(p){
      return typeof p.current_skill_pass_rate === "number" && typeof p.without_skill_pass_rate === "number";
    }).map(function(p){
      return { id: p.eval_id, name: p.eval_name || ("case " + p.eval_id), with: p.current_skill_pass_rate, without: p.without_skill_pass_rate };
    });
    if(rows.length){
      var avg = function(key){ return rows.reduce(function(n, r){ return n + r[key]; }, 0) / rows.length; };
      var rs = served.run_summary || {};
      var mean = function(arm, key){
        var pr = rs[arm] && rs[arm].pass_rate;
        return pr && typeof pr.mean === "number" ? pr.mean : avg(key);
      };
      model.perCase = {
        round: served.iteration, version: guideVersion(data, served.iteration), rows: rows,
        meanWith: mean("current_skill", "with"), meanWithout: mean("without_skill", "without")
      };
    }
  }
  return model;
}

/* ── rendering helpers ───────────────────────────────────────── */

/* Percent, rounded half up; toFixed absorbs float error (0.575 * 100 = 57.4999…). */
function guidePct(x){ return Math.round(Number((x * 100).toFixed(6))); }

function guidePoints(n){ return (n < 0 ? "−" + Math.abs(n) : "+" + n) + " points"; }

function guideNum(n){ return '<span class="g-num" aria-hidden="true">' + n + "</span>"; }

function guideSection(id, n, title, body){
  return '<section class="g-sec" id="sec-' + id + '" data-section="' + id + '">' +
    "<h2>" + guideNum(n) + esc(title) + "</h2>" + body + "</section>";
}

function guideIcon(name){
  var paths = {
    skill: '<path d="M6 3h9l3 3v15H6z"/><path d="M15 3v3h3M9 11l2 2 4-4M9 17h6"/>',
    cases: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    answers: '<path d="M4 5h10v7H8l-4 3z"/><path d="M14 9h6v7l-3-2h-5v-2"/>',
    grading: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
    report: '<path d="M5 20V10M10 20V5M15 20v-7M20 20V8"/>',
    model: '<rect x="4" y="6" width="16" height="12" rx="3"/><path d="M9 11h.01M15 11h.01M9 15h6"/>',
    scope: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    cost: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'
  };
  return '<svg class="g-ico" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || "") + "</svg>";
}

function guideMeter(met, total, cls){
  if(!total) return "";
  var cells = "";
  for(var i = 0; i < Math.min(total, 20); i++) cells += '<i class="' + (i < met ? "on" : "") + '"></i>';
  return '<span class="g-meter ' + cls + '" aria-hidden="true">' + cells + "</span>";
}

function guideMark(met){
  if(met === true) return '<span class="g-mark g-yes" role="img" aria-label="met">✓</span>';
  if(met === false) return '<span class="g-mark g-no" role="img" aria-label="not met">✗</span>';
  return '<span class="g-mark g-unknown" role="img" aria-label="not graded">–</span>';
}

function guideRoundLabel(iteration, version){
  return "iteration " + iteration + (version ? " (v" + esc(version) + ")" : "");
}

/* ── parts ───────────────────────────────────────────────────── */

function guideCasePart(ex){
  var lede = "<p class=\"g-lede\">The same request is answered with the skill and without it, and both answers are marked against the same checks.";
  if(!ex){
    return lede + "</p>" +
      '<ol class="g-mini">' +
      "<li><b>The request</b><span>What a person would type.</span></li>" +
      "<li><b>Two answers</b><span>With the skill and without it.</span></li>" +
      "<li><b>The checks</b><span>Marked met or not, for each answer.</span></li>" +
      "<li><b>A blind judge</b><span>Says which answer is better.</span></li></ol>";
  }
  lede += " Here is case " + esc(String(ex.caseId)) + " of " + ex.totalCases + ", from " + guideRoundLabel(ex.round, ex.version) +
    ": the request, its checks, how each answer did, and the judge’s verdict.</p>";
  var rows = ex.checks.map(function(c){
    return "<tr><td>" + esc(c.text) + "</td><td class=\"g-c\">" + guideMark(c.withMet) + "</td><td class=\"g-c\">" + guideMark(c.withoutMet) + "</td></tr>";
  }).join("");
  var v = ex.verdict;
  var verdict = "";
  if(v){
    var said = v.preferred === "with" ? "preferred the answer with the skill"
      : (v.preferred === "without" ? "preferred the answer without the skill" : "found both answers equally good");
    var scores = (v.withScore !== null && v.withoutScore !== null)
      ? " Its scores, out of 10: " + v.withScore + " for the answer with the skill, " + v.withoutScore + " without. It rates overall quality, not the checks."
      : "";
    verdict = '<div class="g-verdict"><span class="g-step">4</span><div><b>A blind judge</b> read the two answers as A and B, ' +
      "without knowing which was which, and " + said + "." + scores + "</div></div>";
  }
  return lede +
    '<div class="g-case">' +
      '<div class="g-request"><span class="g-step">1</span><div><span class="g-label">The request' +
        (ex.name ? " · " + esc(ex.name) : "") + "</span><blockquote>" + esc(ex.prompt) + "</blockquote></div></div>" +
      '<div class="g-case-grid">' +
        '<div class="g-checks-wrap">' +
          '<table class="g-checks"><thead>' +
            '<tr><th class="g-th-step"><span class="g-step">2</span> The checks, written before the run</th>' +
            '<th class="g-th-step" colspan="2"><span class="g-step">3</span> Marked by a grader model</th></tr>' +
            '<tr><th>Check</th><th class="g-c g-with-h">With the skill</th><th class="g-c g-without-h">Without</th></tr></thead>' +
          "<tbody>" + rows + "</tbody></table></div>" +
        '<div class="g-side">' +
          '<div class="g-score g-with"><span class="g-label">With the skill</span><b>' + ex.withMet + " of " + ex.total + "</b><span>checks met</span>" + guideMeter(ex.withMet, ex.total, "g-with") + "</div>" +
          '<div class="g-score g-without"><span class="g-label">Without the skill</span><b>' + ex.withoutMet + " of " + ex.total + "</b><span>checks met</span>" + guideMeter(ex.withoutMet, ex.total, "g-without") + "</div>" +
          verdict +
        "</div>" +
      "</div>" +
    "</div>";
}

function guideBasicsPart(skillName){
  var box = function(icon, q, body){ return '<div class="g-concept">' + guideIcon(icon) + "<h3>" + q + "</h3>" + body + "</div>"; };
  return '<div class="g-concepts">' +
    box("skill", "What is a skill?", "<p>A set of instructions an AI assistant can load for one kind of task, like a specialist’s checklist. " +
      "It can also bring reference notes and small scripts the assistant can run.</p>" +
      '<ol class="g-layers">' +
        '<li class="g-layer"><b>Name and description</b><span>always read, so the assistant knows the skill exists</span></li>' +
        '<li class="g-layer"><b>Instructions</b><span>read only when a request needs the skill</span></li>' +
        '<li class="g-layer"><b>Reference notes and scripts</b><span>opened or run only when a step needs them</span></li>' +
      "</ol>" +
      "<p>This is called progressive disclosure: the assistant reads only what the task needs, which saves tokens.</p>" +
      (skillName ? '<p class="g-this">This report tests ' + esc(skillName) + ".</p>" : "")) +
    box("cases", "What is an eval?", "<p>A test for an AI assistant: a realistic request, the kind a person would type, plus the checks a good answer must meet. " +
      "The assistant answers it twice, with the skill and without it, to show what the skill changes.</p>" +
      '<p class="g-aka">Each request with its checks is a <b>test case</b>; all the cases together are the <b>eval suite</b>.</p>') +
    box("grading", "What is a check?", "<p>One thing a good answer must do or say, written before the run. " +
      "A grader model, not a person, marks each check as met or not, for each answer.</p>" +
      '<p class="g-aka">Also called an <b>assertion</b> or an <b>expectation</b>, the word this report uses.</p>') +
    "</div>";
}

function guideHowPart(m){
  var c = m.counts;
  var fig = function(n, one, many){ return c ? '<span class="g-fig">' + n + " " + (n === 1 ? one : many) + "</span>" : ""; };
  var flow = '<ol class="g-flow">' +
    "<li>" + guideIcon("cases") + "<b>Cases</b>" + fig(c && c.cases, "case", "cases") + "<span>Requests, each with its checks. skill-eval can draft them; a person reviews them.</span></li>" +
    "<li>" + guideIcon("answers") + "<b>Answers</b>" + fig(c && c.answers, "answer", "answers") + "<span>Each request answered with and without the skill, each in its own session.</span></li>" +
    "<li>" + guideIcon("grading") + "<b>Grading</b>" + fig(c && c.checks, "check graded", "checks graded") + fig(c && c.comparisons, "blind comparison", "blind comparisons") +
      "<span>A grader marks every check. A judge compares the two answers without knowing which is which.</span></li>" +
    "<li>" + guideIcon("report") + "<b>Report</b>" + (c ? '<span class="g-fig">This page</span>' : "") + "<span>The numbers, every case, and the judges’ notes.</span></li>" +
    "</ol>";
  var note = (c && m.example) ? '<p class="g-note">Numbers for ' + guideRoundLabel(m.example.round, m.example.version) + ".</p>" : "";
  var rounds = "";
  if(m.rounds.length){
    rounds = '<div class="g-rounds"><span class="g-rounds-h">Iterations in this report</span><ol>' + m.rounds.map(function(r, i){
      var what = r.mode === "regression"
        ? "compared with the previous version; its answers without the skill are reused from " + (r.baseline ? "iteration " + r.baseline : "an earlier iteration")
        : (i === 0 ? "with the skill and without it" : "compared with no skill");
      return '<li><b>Iteration ' + r.iteration + "</b>" + (r.version ? ' <span class="g-ver">v' + esc(r.version) + "</span>" : "") + "<span>" + what + "</span></li>";
    }).join("") + "</ol><span class=\"g-rounds-tip\">Switch between them with the Iterations bar at the top.</span></div>";
  }
  return '<p class="g-lede">An iteration is one pass through these four steps. Change the skill, run a new iteration, and compare.</p>' + flow + note + rounds;
}

var GUIDE_TABS = [
  { page: "progression", title: "Progression", q: "How does the skill change from one iteration to the next?",
    sketch: '<rect x="8" y="8" width="42" height="18" rx="3"/><rect x="56" y="8" width="42" height="18" rx="3"/><rect x="104" y="8" width="42" height="18" rx="3"/><rect x="152" y="8" width="42" height="18" rx="3"/>' +
      '<polyline class="g-sk-with" points="10,70 60,58 110,46 190,38"/><polyline class="g-sk-without" points="10,74 60,73 110,72 190,72"/>',
    links: [["overview", "Overview", "The share of checks met, and how it compares."], ["trend", "Pass Rate Trend", "Is the skill improving? One point per iteration."],
      ["heatmap", "Eval Heatmap", "Every case in every iteration, coloured by checks met."], ["health", "Health Signals", "Warnings per iteration: disagreements, and cases the other answer won."],
      ["resources", "Resource Usage", "What each iteration cost: tokens, time and tool calls."]] },
  { page: "benchmark", title: "Benchmark", q: "How did one iteration go, in detail?",
    sketch: '<rect x="8" y="8" width="70" height="30" rx="3"/><rect class="g-sk-with" x="90" y="12" width="100" height="6" rx="3"/><rect class="g-sk-without" x="90" y="26" width="62" height="6" rx="3"/>' +
      '<path d="M8 52h186M8 62h186M8 72h186"/>',
    links: [["headline", "Headline", "This iteration’s share of checks met, with and without the skill."], ["per-eval", "Per-Eval Scorecard", "One row per case, so you can spot the weak ones."],
      ["quality-scores", "Quality Scores", "The judge’s scores out of 10, quality by quality."], ["skill-regressions", "Skill Regressions", "Cases where the judge preferred the other answer."],
      ["insights", "Insights", "The analyzer’s notes: what to fix next, and what works."], ["cost", "Cost Overhead", "Tokens per case, for the answers and for the evaluation itself."]] },
  { page: "review", title: "Review", q: "What happened on one case?",
    sketch: '<rect x="8" y="8" width="88" height="66" rx="3"/><rect x="106" y="8" width="88" height="66" rx="3"/><path d="M16 20h60M16 30h70M16 40h50M114 20h60M114 30h70M114 40h50"/>' +
      '<path class="g-sk-with" d="M18 58l4 4 8-8"/><path class="g-sk-without" d="M116 54l8 8M124 54l-8 8"/>',
    links: [["output", "Output", "The two answers to the request, side by side."], ["expectations", "Expectations", "Each check, met or not, with the quote the grader relied on."],
      ["ab-comparison", "A/B Comparison", "Which answer the blind judge preferred, with its scores and reasons."], ["feedback", "Skill Feedback", "What this case showed missing or unclear in the skill."],
      ["notes", "User Notes", "Your own notes on this case, kept only in this browser."]] }
];

function guideTabsPart(){
  return '<p class="g-lede">Each tab answers one question. Select a block to go straight to it.</p><div class="g-tabs">' +
    GUIDE_TABS.map(function(t){
      return '<article class="g-tab">' +
        '<svg class="g-sketch" viewBox="0 0 202 82" aria-hidden="true">' + t.sketch + "</svg>" +
        "<h3>" + esc(t.title) + "</h3><p class=\"g-q\">" + esc(t.q) + "</p><ul>" +
        t.links.map(function(l){
          return '<li><button type="button" class="g-link" data-goto-page="' + t.page + '" data-goto-sec="' + l[0] + '">' + esc(l[1]) + "</button><span>" + esc(l[2]) + "</span></li>";
        }).join("") +
        '</ul><button type="button" class="g-open" data-goto-page="' + t.page + '">Open ' + esc(t.title) + "</button></article>";
    }).join("") + "</div>";
}

function guideRadarPoints(rs){
  return rs.map(function(r, i){
    var a = (-90 + 60 * i) * Math.PI / 180;
    return (120 + r * Math.cos(a)).toFixed(1) + "," + (88 + r * Math.sin(a)).toFixed(1);
  }).join(" ");
}

function guideGoto(page, sec, label){
  return '<button type="button" class="g-link" data-goto-page="' + page + '" data-goto-sec="' + sec + '">' + esc(label) + "</button>";
}

function guideChartsPart(){
  var names = '<dl class="g-names">' +
    '<div><dt><i class="g-swatch g-with"></i><b>Current</b></dt><dd>The answers with this version of the skill.</dd></div>' +
    '<div><dt><i class="g-swatch g-without"></i><b>Baseline</b></dt><dd>The answers without the skill.</dd></div>' +
    '<div><dt><i class="g-swatch g-prev"></i><b>Previous</b></dt><dd>The answers with the previous version of the skill, scored again by this iteration’s judge.</dd></div>' +
    "</dl>";
  var labels = [["Correctness", 120, 16, "middle"], ["Completeness", 186, 52, "start"], ["Formatting", 186, 130, "start"],
    ["Organization", 120, 168, "middle"], ["Usability", 54, 130, "end"], ["Accuracy", 54, 52, "end"]];
  var radar = '<svg class="g-ill" viewBox="-22 0 284 180" aria-hidden="true">' +
    '<polygon class="g-ill-grid" points="' + guideRadarPoints([62, 62, 62, 62, 62, 62]) + '"/>' +
    '<polygon class="g-ill-grid" points="' + guideRadarPoints([31, 31, 31, 31, 31, 31]) + '"/>' +
    '<polygon class="g-ill-without" points="' + guideRadarPoints([44, 38, 50, 52, 41, 47]) + '"/>' +
    '<polygon class="g-ill-with" points="' + guideRadarPoints([60, 56, 60, 58, 57, 59]) + '"/>' +
    labels.map(function(l){ return '<text x="' + l[1] + '" y="' + l[2] + '" text-anchor="' + l[3] + '">' + l[0] + "</text>"; }).join("") + "</svg>";
  var whisker = '<svg class="g-ill" viewBox="0 0 240 90" aria-hidden="true">' +
    '<line class="g-ill-axis" x1="20" y1="50" x2="220" y2="50"/>' +
    '<line class="g-ill-range" x1="100" y1="50" x2="220" y2="50"/><line class="g-ill-range" x1="100" y1="43" x2="100" y2="57"/><line class="g-ill-range" x1="220" y1="43" x2="220" y2="57"/>' +
    '<circle class="g-ill-dot" cx="206" cy="50" r="6"/>' +
    '<text x="206" y="30" text-anchor="middle">average</text><text x="100" y="76" text-anchor="middle">lowest case</text><text x="220" y="76" text-anchor="end">highest</text>' +
    '<text x="20" y="76">0</text></svg>';
  var cells = [["g", "g", "g"], ["y", "g", "g"], ["r", "y", "g"], ["g", "r", "y"]];
  var heat = '<svg class="g-ill" viewBox="0 0 240 120" aria-hidden="true">' +
    cells.map(function(row, i){
      return '<text x="52" y="' + (28 + i * 24) + '" text-anchor="end">case ' + (i + 1) + "</text>" + row.map(function(c, j){
        return '<rect class="g-ill-' + c + '" x="' + (60 + j * 52) + '" y="' + (14 + i * 24) + '" width="48" height="20" rx="3"/>';
      }).join("");
    }).join("") +
    [1, 2, 3].map(function(n, j){ return '<text x="' + (84 + j * 52) + '" y="116" text-anchor="middle">iteration ' + n + "</text>"; }).join("") + "</svg>";
  var trend = '<svg class="g-ill" viewBox="0 0 240 120" aria-hidden="true">' +
    '<line class="g-ill-axis" x1="30" y1="96" x2="220" y2="96"/>' +
    '<line class="g-ill-base" x1="30" y1="70" x2="220" y2="70"/>' +
    '<polyline class="g-ill-line" points="50,56 125,34 200,22"/>' +
    '<circle class="g-ill-dot" cx="50" cy="56" r="4"/><circle class="g-ill-dot" cx="125" cy="34" r="4"/><circle class="g-ill-dot" cx="200" cy="22" r="4"/>' +
    [1, 2, 3].map(function(n, j){ return '<text x="' + (50 + j * 75) + '" y="112" text-anchor="middle">iteration ' + n + "</text>"; }).join("") +
    '<text x="220" y="84" text-anchor="end">without the skill</text></svg>';
  var card = function(svg, title, text, where){
    return '<figure class="g-chart-card">' + svg + "<figcaption><h3>" + esc(title) + "</h3><p>" + text + '</p><p class="g-where">Where: ' + where + "</p></figcaption></figure>";
  };
  return '<p class="g-lede">The charts use the same three names and colours for the answers they compare.</p>' + names +
    '<div class="g-charts">' +
      card(radar, "Radar: one shape per answer", "Each corner is one quality the judge scores. The further a point is from the centre, the higher the score, so the bigger shape is the better answer.",
        guideGoto("benchmark", "quality-scores", "Quality Scores") + ", " + guideGoto("review", "ab-comparison", "A/B Comparison")) +
      card(whisker, "Dot and line: average and spread", "The dot is the average over the cases; the line runs from the lowest to the highest case. A long line means the cases differ a lot: open the low ones in Review.",
        guideGoto("benchmark", "quality-scores", "Quality Scores")) +
      card(heat, "Heatmap: every case, every iteration", "One row per case, one column per iteration, coloured by the share of checks met: green 80% or more, orange 50 to 79%, red under 50%. Select a cell to open that case.",
        guideGoto("progression", "heatmap", "Eval Heatmap")) +
      card(trend, "Trend: one point per iteration", "The share of checks met with the skill, iteration by iteration. The grey line is the answers without the skill, for comparison.",
        guideGoto("progression", "trend", "Pass Rate Trend")) +
    "</div>" +
    '<p class="g-note">Orange boxes are warnings. For example, a wide spread means some cases scored much lower than others: open them in Review.</p>';
}

function guideNumbersPart(p){
  var ex = [["Case A", 4, 5], ["Case B", 2, 2], ["Case C", 1, 4]];
  var example = '<div class="g-ex"><div class="g-ex-h">Example with three cases</div>' +
    ex.map(function(e){
      var share = guidePct(e[1] / e[2]);
      return '<div class="g-ex-row"><span class="g-ex-name">' + e[0] + '</span><span class="g-ex-checks">' + e[1] + " of " + e[2] + " checks met</span>" +
        '<span class="g-ex-bar" aria-hidden="true"><i style="width:' + share + '%"></i></span><b>' + share + "%</b></div>";
    }).join("") +
    '<div class="g-ex-avg"><span>The report’s number: the average of the three shares</span><b>68%</b></div>' +
    '<p class="g-ex-note">Counting all the checks together would give 7 of 11, or 64%. The report averages the shares instead, so a case with many checks does not weigh more.</p></div>';
  var scorecard = guideGoto("benchmark", "per-eval", "Per-Eval Scorecard");
  var real;
  if(p){
    var w = guidePct(p.meanWith), wo = guidePct(p.meanWithout);
    real = '<p class="g-sum">In this report, ' + esc(guideRoundLabel(p.round, p.version)) + ": <b>" + w + "%</b> with the skill, <b>" + wo + "%</b> without. " +
      "The gap between two shares is given in points: here <b>" + guidePoints(w - wo) + "</b>. Every case is in the " + scorecard + ".</p>";
  } else {
    real = '<p class="g-sum">The gap between two shares is given in points: from 71% to 95% is +24 points. Every case is in the ' + scorecard + ".</p>";
  }
  var limits = '<ul class="g-limits">' +
    "<li>" + guideIcon("model") + "<div><b>A model grades the answers.</b> It can be wrong. Open a few cases in Review before trusting a number; several trials show how much results move.</div></li>" +
    "<li>" + guideIcon("scope") + "<div><b>These cases, this assistant.</b> The results describe the skill on these requests with this assistant, not everywhere.</div></li>" +
    "<li>" + guideIcon("cost") + "<div><b>Tokens and time are the cost of the run.</b> They are not energy or carbon figures.</div></li>" +
    "</ul>";
  return '<div class="g-numbers"><div><p class="g-lede">Each case gets the share of its checks that were met. The report’s number is the average of those shares.</p>' +
    example + real + '<p class="g-note">' + GUIDE_ONE_RUN + "</p></div><div><h3>Before you trust a number</h3>" + limits + "</div></div>";
}

var GUIDE_ONE_RUN = "These are this report’s own numbers. When an evaluation is repeated (trials), each repeat has its own report, " +
  "and published results may be the average of several reports, so they can differ slightly.";

/* [term, meaning, also called (industry names and this report's own labels) or null] */
var GUIDE_GLOSSARY = [
  ["AI assistant", "The AI tool that answers the request. It is called an agent when it can act on its own, such as reading files or running commands.", "agent"],
  ["Skill", "Instructions, reference notes and scripts that an assistant can load for one kind of task.", null],
  ["Eval", "A test for an AI assistant: give it a request, then grade the answer.", "evaluation"],
  ["Case", "One request with its checks.", "test case, task; “eval” in this report’s tabs"],
  ["Suite", "All the cases of an evaluation together.", "eval suite, dataset"],
  ["Check", "One thing a good answer must do or say.", "assertion or expectation (the word this report uses)"],
  ["With the skill, without the skill", "The two answers to each request. Without the skill is the baseline.", "“Current” and “Baseline” in the charts"],
  ["Previous version", "The last version of the skill, compared with when a skill is improved.", "“Previous” in the charts"],
  ["Executor", "The assistant answering the requests during the evaluation.", null],
  ["Grader", "The model that marks each check as met or not.", "scorer, evaluator"],
  ["Comparator", "The judge that compares two answers without knowing which is which.", "LLM-as-a-judge, pairwise comparison"],
  ["Analyzer", "The model that sums up patterns across cases.", null],
  ["Harness", "The tool that runs the assistant (for example GitHub Copilot CLI) or the evaluation itself (skill-eval).", "agent harness, evaluation harness"],
  ["Iteration", "One pass of answers, grading and report for one version of the skill. The Iterations bar at the top switches between them.", "experiment, in some tools"],
  ["Trial", "An independent repeat of the same evaluation, to see how much results vary.", "repetition, epoch"],
  ["Pass rate", "The share of checks met, averaged over the cases.", null],
  ["Baseline mode, regression mode", "Comparing with no skill, or with the previous version to catch anything that got worse. Being in regression mode does not mean that anything got worse.", null],
  ["Skill regression", "A case where the judge preferred the other answer to the skill’s.", null],
  ["Contradiction", "The grader and the comparator disagree about the same case.", null],
  ["Tokens", "The units of text a model reads and writes; a measure of the work done.", null]
];

function guideGlossaryPart(){
  return '<details class="g-gloss"><summary>' + GUIDE_GLOSSARY.length + " terms used in the report, with their other names</summary><dl>" +
    GUIDE_GLOSSARY.map(function(g){
      return "<div><dt>" + esc(g[0]) + "</dt><dd>" + esc(g[1]) +
        (g[2] ? '<span class="g-also">Also called: ' + esc(g[2]) + "</span>" : "") + "</dd></div>";
    }).join("") +
    "</dl></details>";
}

function bindGuideLinks(){
  if(!$main.querySelectorAll || typeof switchPage !== "function") return;
  $main.querySelectorAll("[data-goto-page]").forEach(function(b){
    b.addEventListener("click", function(){
      var sec = b.getAttribute("data-goto-sec");
      switchPage(b.getAttribute("data-goto-page"));
      /* Some tabs reset the scroll position just after rendering; scroll once they have. */
      if(sec) setTimeout(function(){
        var target = document.getElementById("sec-" + sec);
        if(target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 250);
    });
  });
}

function renderGuidePage(){
  var m = buildGuideModel(D);
  var html = '<div class="g">' +
    '<header class="g-hero"><div><h1>How to read this report</h1>' +
      "<p>New to evals? This guide explains the report with its own results, in about two minutes.</p></div></header>" +
    guideSection("guide-basics", 1, "The basics", guideBasicsPart(m.skillName)) +
    guideSection("guide-case", 2, "One real case, step by step", guideCasePart(m.example)) +
    guideSection("guide-how", 3, "How this report was made", guideHowPart(m)) +
    guideSection("guide-tabs", 4, "Find your way", guideTabsPart()) +
    guideSection("guide-charts", 5, "Reading the charts", guideChartsPart()) +
    guideSection("guide-numbers", 6, "Reading the numbers", guideNumbersPart(m.perCase)) +
    '<section class="g-sec" id="sec-guide-glossary" data-section="guide-glossary"><h2>Glossary</h2>' + guideGlossaryPart() + "</section>" +
    "</div>";
  $main.innerHTML = html;

  var nav = [["guide-basics", "The basics"], ["guide-case", "One real case"], ["guide-how", "How it was made"], ["guide-tabs", "Find your way"],
    ["guide-charts", "Reading the charts"], ["guide-numbers", "The numbers"], ["guide-glossary", "Glossary"]];
  $sidebar.innerHTML = '<ul class="sidebar-nav">' + nav.map(function(n, i){
    return '<li><a href="#sec-' + n[0] + '"' + (i === 0 ? ' class="active"' : "") + ">" + esc(n[1]) + "</a></li>";
  }).join("") + "</ul>";
  /* Same scroll behaviour as the other tabs: smooth, below the fixed chrome, closes the mobile sidebar. */
  bindSidebarLinks();
  bindGuideLinks();
}
