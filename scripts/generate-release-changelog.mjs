import { readFileSync, writeFileSync } from 'node:fs';

const inputPath = process.argv[2] ?? 'changelog.txt';
const outputPath = process.argv[3] ?? 'changelog.md';
const lines = readFileSync(inputPath, 'utf8').replaceAll('\r\n', '\n').trimEnd().split('\n');
const releasePattern = /^\d{4}-\d{2}-\d{2}\s+v\S+/;
const legendIndex = lines.indexOf('Legend');
const releaseIndex = lines.findIndex((line) => releasePattern.test(line));

if (legendIndex < 0 || releaseIndex < 0 || releaseIndex <= legendIndex + 1) {
  throw new Error(`Could not find the legend and latest release in ${inputPath}.`);
}

const legendEntries = lines
  .slice(legendIndex + 2, releaseIndex)
  .filter((line) => line.trim() !== '');
const nextReleaseIndex = lines.findIndex(
  (line, index) => index > releaseIndex && releasePattern.test(line),
);
const releaseEnd = nextReleaseIndex < 0 ? lines.length : nextReleaseIndex;
const releaseHeading = lines.slice(releaseIndex, releaseIndex + 2);
const releaseEntries = lines
  .slice(releaseIndex + 2, releaseEnd)
  .filter((line) => line.trim() !== '');

if (legendEntries.length === 0 || releaseHeading.length < 2 || releaseEntries.length === 0) {
  throw new Error(`The legend or latest release block in ${inputPath} is incomplete.`);
}

const markdown = [
  ...lines.slice(0, legendIndex + 2),
  '```',
  ...legendEntries,
  '```',
  '',
  ...releaseHeading,
  '```',
  ...releaseEntries,
  '```',
  '',
].join('\n');

writeFileSync(outputPath, markdown);
console.log(`Generated ${outputPath} from the latest release in ${inputPath}.`);
