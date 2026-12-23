// Formats browser-test results as a Markdown table, for the console, the
// README and the CI job summary.
//
//   node scripts/browser-tests/report.js <results dir>...
// merges the browsers.json in each directory (one per CI job) into one table.
const fs = require('fs');
const path = require('path');

function markdownTable(reports, missing) {
  const icon = { passed: '✅', failed: '❌', skipped: '–' };
  const checkNames = reports[0]?.checks.map(c => c.name) || [];
  const lines = [
    `| Browser | Version | Result | ${checkNames.join(' | ')} |`,
    `|---|---|---|${checkNames.map(() => '---').join('|')}|`,
    ...reports.map(report => `| ${report.name} | ${report.version || '?'} | ${report.status === 'passed' ? '✅ works' : '❌ fails'} | ${
      report.checks.map(c => icon[c.status]).join(' | ')} |`),
  ];
  if (missing.length > 0) lines.push('', `Not installed, so not tested: ${missing.map(b => b.name).join(', ')}.`);
  const failures = reports.flatMap(report => report.checks.filter(c => c.status === 'failed').map(c => `- **${report.name}**, ${c.name}: ${c.error}`));
  if (failures.length > 0) lines.push('', 'Failures:', '', ...failures);
  return lines.join('\n') + '\n';
}

if (require.main === module) {
  const runs = process.argv.slice(2).map(dir => JSON.parse(fs.readFileSync(path.join(dir, 'browsers.json'), 'utf-8')));
  const reports = runs.flatMap(run => run.reports).sort((a, b) => a.name.localeCompare(b.name));
  const tested = new Set(reports.map(report => report.id));
  const missing = [...new Set(runs.flatMap(run => run.notInstalled))].filter(id => !tested.has(id)).map(id => ({ name: id }));
  process.stdout.write(markdownTable(reports, missing));
}

module.exports = { markdownTable };
