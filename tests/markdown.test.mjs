import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../native-app/frontend/src/markdown.js';

test('Markdown headings, paragraphs and inline emphasis render with safe tags',()=>{
  const html=renderMarkdown('# Heading\n\nA **bold** and *italic* word with ~~deleted~~ text.');
  assert.match(html,/<h1>Heading<\/h1>/);
  assert.match(html,/<strong>bold<\/strong>/);
  assert.match(html,/<em>italic<\/em>/);
  assert.match(html,/<del>deleted<\/del>/);
  assert.match(html,/<p>A /);
});

test('Markdown lists, blockquotes and horizontal rules render as semantic blocks',()=>{
  const html=renderMarkdown('- first\n- second\n\n> quoted line\n> second line\n\n---');
  assert.match(html,/<ul><li>first<\/li><li>second<\/li><\/ul>/);
  assert.match(html,/<blockquote>quoted line<br>second line<\/blockquote>/);
  assert.match(html,/<hr>/);
});

test('fenced code blocks preserve literal code and sanitize language labels',()=>{
  const html=renderMarkdown('```js\nconst tag = "<script>";\n```');
  assert.match(html,/<pre class="code-block language-js" data-language="JS"><code>/);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script>/);
});

test('Markdown tables render escaped cells and support alignment',()=>{
  const html=renderMarkdown('| Name | Count |\n| :--- | ---: |\n| Titan | 3 |');
  assert.match(html,/<div class="markdown-table-wrap"><table>/);
  assert.match(html,/<th style="text-align:left">Name<\/th>/);
  assert.match(html,/<td style="text-align:right">3<\/td>/);
});

test('only safe HTTP and HTTPS Markdown links become clickable',()=>{
  const html=renderMarkdown('[safe](https://example.com/?a=1&b=2) [bad](javascript:alert(1)) [file](file:///etc/passwd)');
  assert.match(html,/<a href="https:\/\/example\.com\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">safe<\/a>/);
  assert.doesNotMatch(html,/<a[^>]+javascript:/i);
  assert.doesNotMatch(html,/<a[^>]+file:/i);
  assert.match(html,/bad/);
  assert.match(html,/file/);
});

test('raw HTML and event-handler markup are always escaped',()=>{
  const html=renderMarkdown('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>');
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<(?:img|script)[\s>]/i);
});
