import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "@marp-team/marp-cli";
import Shiki from "@shikijs/markdown-it";
import {
  transformerMetaHighlight,
  transformerMetaWordHighlight,
  transformerNotationFocus,
} from "@shikijs/transformers";
import MarkdownItFootnote from "markdown-it-footnote";
import MarkdownItGitHubAlerts from "markdown-it-github-alerts";
import MarkdownItTaskLists from "markdown-it-task-lists";
import { render } from "pele";
import markdownItFootnotePerSlide from "./plugins/markdown-it-footnote-per-slide.mjs";

const contentTypes = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function contentType(ext) {
  return contentTypes[ext.toLowerCase()];
}

// 図の拡大率。pele の自然サイズは図中の文字が 16px で、本文 (29px) に対して
// 小さい。CSS の zoom で全図を同じ比率で拡大する (Chromium で効く)。
const peleZoom = 1.5;

// 拡大後の図の高さの上限 (px)。スライド 720px から上下 padding と h1 の占有を
// 引いた値で、「見出し 1 つ + 図 1 つ」のスライドを前提にする。超える図は
// 縦横比を保って縮める。
const maxDiagramHeight = 440;

// pele の配色・フォントは `--pele-*` の CSS 変数で決まる。図を包む <div> の
// inline style で Nord の役割トークン (section 上で定義) へ写像する。役割トークン
// は継承で解決されるので、`section.light` にも追従する。
const peleStyle = [
  "--pele-bg: var(--bg)",
  "--pele-fg: var(--text)",
  "--pele-muted: var(--text-muted)",
  "--pele-surface: var(--surface)",
  "--pele-surface-alt: var(--surface-active)",
  "--pele-border: var(--line)",
  "--pele-line: var(--text-faint)",
  "--pele-accent: var(--accent)",
  "--pele-critical: var(--alert-caution)",
  "--pele-error: var(--alert-caution)",
  "--pele-font: var(--font-default)",
  "--pele-font-mono: var(--font-code)",
].join("; ");

export default defineConfig({
  theme: "../dist/nord.css",
  html: true,
  // 第 1 引数は Marpit constructor options に加えて `marp` getter を持つ
  // 拡張オブジェクト。`marp` は Marp CLI が defineConfig (html: true 等) を
  // 反映済みで構築した Marp Core インスタンスを返すため、こちらで new せず
  // pre-configured 版にそのまま乗る。
  engine: async ({ marp }) => {
    return marp
      .use(
        await Shiki({
          theme: "nord",
          // @shikijs/transformers の組み込み transformer:
          //   - transformerMetaHighlight: ```ts {1,3-4} で行ハイライト
          //   - transformerMetaWordHighlight: ```ts /word/ で語ハイライト
          //   - transformerNotationFocus: // [!code focus] で行フォーカス
          // 装飾 (.highlighted / .highlighted-word / .focused / .has-focused)
          // は nord.css 側に閉じる。
          transformers: [
            transformerMetaHighlight(),
            transformerMetaWordHighlight(),
            transformerNotationFocus(),
          ],
        }),
      )
      .use((md) => {
        const defaultRender = md.renderer.rules.fence;

        md.renderer.rules.fence = (tokens, idx, options, env, renderer) => {
          const token = tokens[idx];
          const lang = token.info.trim();

          // mermaid はビルド時に pele で SVG に描画して埋め込む。構文エラーは
          // PeleError として throw され、ビルドが失敗する。<pre> ではなく <div>
          // なのは、Marp テーマの pre 装飾 (背景色 / padding / 枠) が乗らない
          // ようにするため。idPrefix は 1 つの HTML 内で SVG の ID が衝突しない
          // ようにする (idx は文書内で一意)。
          if (lang === "mermaid") {
            const { svg, width, height } = render(token.content, {
              idPrefix: `pele-${idx}-`,
            });
            // 拡大後の高さが上限を超える図は、縦横比を保って縮める。max-width は
            // zoom の内側の座標 (拡大前の px) で指定する。
            const fit = Math.min(1, maxDiagramHeight / (height * peleZoom));
            const maxWidth = Math.round(width * fit);
            return `<div class="pele-diagram" style="${peleStyle}; zoom: ${peleZoom}; max-width: ${maxWidth}px; margin-inline: auto">${svg}</div>\n`;
          }

          // デフォルトの処理。
          return defaultRender(tokens, idx, options, env, renderer);
        };
      })
      .use((md) => {
        const defaultRender = md.renderer.rules.image;

        md.renderer.rules.image = (tokens, idx, options, env, renderer) => {
          const token = tokens[idx];
          const srcIndex = token.attrIndex("src");
          const src = token.attrs[srcIndex][1];

          // src は markdown 内に書かれた相対パス。cwd 基準で解決する
          // (絶対パスならそのまま使われる)。これで本 config を外部から
          // import しても、画像は呼び出し元プロジェクトの slides.md 配下
          // から自然に拾える。
          const content = readFileSync(path.resolve(src)).toString("base64");
          const dataUri = `data:${contentType(
            path.extname(src),
          )};base64,${content}`;

          token.attrs[srcIndex][1] = dataUri;

          return defaultRender(tokens, idx, options, env, renderer);
        };
      })
      .use(MarkdownItGitHubAlerts)
      .use(MarkdownItTaskLists)
      .use(MarkdownItFootnote)
      .use(markdownItFootnotePerSlide);
  },
});
